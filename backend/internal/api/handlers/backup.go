package handlers

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"
	"github.com/rs/zerolog/log"

	"github.com/jnanadarshan/homevault/backend/internal/nas"
	"github.com/jnanadarshan/homevault/backend/internal/secrets"
)

type BackupHandler struct {
	db                 *sqlx.DB
	dbPath             string
	imagesPath         string
	backupPath         string
	fallbackBackupPath string
	mu                 sync.Mutex
	stopChan           chan struct{}
	stopOnce           sync.Once
	scheduler          *time.Ticker

	// S3 uploads run on their own worker so they never hold up a request.
	s3Wake    chan struct{}
	s3Syncing atomic.Bool
	s3Cancel  context.CancelFunc
	s3Done    sync.WaitGroup

	// Destinations: mounts go through the helper, and local paths must be
	// inside one of targetRoots.
	mounter           *nas.Client
	targetRoots       []string
	mountWithoutLogin bool

	// secrets encrypts the credentials kept in the database.
	secrets *secrets.Box
}

type BackupInfo struct {
	Filename  string `json:"filename"`
	Size      int64  `json:"size"`
	CreatedAt string `json:"created_at"`
	// Kind is "data" (database + JSON export), "images" (the image tree), or
	// "full" for legacy single-file backups produced before the split.
	Kind string `json:"kind"`
}

// Backup artifact kinds and the filename prefixes that identify them on disk.
const (
	kindData   = "data"
	kindImages = "images"
	kindFull   = "full"

	prefixData   = "homevault-data-"
	prefixImages = "homevault-images-"
	prefixFull   = "homevault-backup-"

	// backup_mode values. Both run on the same schedule_interval/schedule_time
	// clock; the difference is whether a due run is skipped when nothing changed.
	backupModeScheduled = "scheduled" // always writes at the scheduled time
	backupModeOnChange  = "onchange"  // only writes if the data or images changed
)

// backupKind classifies a backup file by its name. Files that match nothing
// known return "" and are ignored by listing and retention.
func backupKind(name string) string {
	switch {
	case strings.HasPrefix(name, prefixData):
		return kindData
	case strings.HasPrefix(name, prefixImages):
		return kindImages
	case strings.HasPrefix(name, prefixFull):
		return kindFull
	default:
		return ""
	}
}

type BackupSettings struct {
	ScheduleEnabled bool `json:"schedule_enabled" db:"schedule_enabled"`
	// BackupMode is "scheduled" (always back up at the scheduled time) or
	// "onchange" (skip a due run if nothing changed since the last backup).
	BackupMode       string `json:"backup_mode" db:"backup_mode"`
	ScheduleInterval string `json:"schedule_interval" db:"schedule_interval"`
	ScheduleTime     string `json:"schedule_time" db:"schedule_time"`
	NetworkPath      string `json:"network_path" db:"network_path"`
	NfsUsername      string `json:"nfs_username" db:"nfs_username"`
	// NfsPassword is write-only: it is accepted by the API but never returned.
	NfsPassword    string `json:"nfs_password,omitempty" db:"nfs_password"`
	NfsPasswordSet bool   `json:"nfs_password_set" db:"-"`
	// unreadableNfsPassword is the stored form of a password the current key
	// cannot decrypt.
	unreadableNfsPassword string
	ExternalIP            string `json:"external_ip" db:"external_ip"`
	// MountType controls how the network path is accessed: "local", "nfs", or "smb"
	MountType  string `json:"mount_type" db:"mount_type"`
	MaxBackups int    `json:"max_backups" db:"max_backups"`
	// CopyToNasOnSchedule: when true, scheduled backups will also copy to the NAS
	CopyToNasOnSchedule bool    `json:"copy_to_nas_on_schedule" db:"copy_to_nas_on_schedule"`
	LastBackupAt        *string `json:"last_backup_at" db:"last_backup_at"`

	// ── Change detection ────────────────────────────────────────────────────
	// Fingerprints of the database and the image tree as of the last time each
	// artifact was written. An artifact whose fingerprint is unchanged is not
	// rewritten, which is what keeps image data off the SSD between edits.
	LastDataHash   string `json:"last_data_hash" db:"last_data_hash"`
	LastImagesHash string `json:"last_images_hash" db:"last_images_hash"`
	// LastImagesBackupAt tracks the image artifact separately from
	// LastBackupAt, which continues to track the data artifact.
	LastImagesBackupAt *string `json:"last_images_backup_at" db:"last_images_backup_at"`
	// LastScheduleCheckAt applies to backup_mode = "onchange": stamped every
	// time the scheduler evaluates a due window, whether or not it produced a
	// backup, so a skipped (no-change) window is not re-evaluated until the
	// next scheduled time comes around.
	LastScheduleCheckAt *string `json:"last_schedule_check_at" db:"last_schedule_check_at"`
}

func NewBackupHandler(db *sqlx.DB, dbPath, imagesPath, backupPath string, nasOptions NASOptions, box *secrets.Box) *BackupHandler {
	if err := os.MkdirAll(backupPath, 0755); err != nil {
		log.Warn().Err(err).Str("path", backupPath).Msg("cannot create the backup directory")
	}
	// Ensure a local fallback directory inside the container in case the configured
	// `backupPath` is on a network mount that is not writable. This directory is
	// created in the image at /data/backups.
	fallback := "/data/backups"
	if err := os.MkdirAll(fallback, 0750); err != nil {
		log.Debug().Err(err).Msg("no local fallback for backups") // normal outside the image
	}

	h := &BackupHandler{
		db:                 db,
		dbPath:             dbPath,
		imagesPath:         imagesPath,
		backupPath:         backupPath,
		fallbackBackupPath: fallback,
		stopChan:           make(chan struct{}),
		s3Wake:             make(chan struct{}, 1),

		mounter:           &nas.Client{Socket: nasOptions.MountSocket},
		targetRoots:       append(slices.Clone(nasOptions.TargetRoots), backupPath),
		mountWithoutLogin: nasOptions.MountWithoutLogin,
		secrets:           box,
	}
	// Before the workers start, so nothing reads or writes in between.
	if err := h.encryptStoredSecrets(); err != nil {
		log.Error().Err(err).Msg("Could not encrypt the stored backup secrets")
	}
	ctx, cancel := context.WithCancel(context.Background())
	h.s3Cancel = cancel
	h.s3Done.Add(1)
	go func() {
		defer h.s3Done.Done()
		h.s3Worker(ctx)
	}()
	// Start the scheduler in the background
	log.Info().Str("backupPath", backupPath).Msg("[backup-scheduler] initializing")
	go h.startScheduler()
	return h
}

// Stop gracefully shuts down the backup scheduler.
func (h *BackupHandler) Stop() {
	h.stopOnce.Do(func() {
		close(h.stopChan)
		h.s3Cancel()
		h.s3Done.Wait()
	})
}

// ─── Scheduler ──────────────────────────────────────────────────────────────

func (h *BackupHandler) startScheduler() {
	log.Info().Msg("[backup-scheduler] started")
	// Check every 60 seconds. Each tick reads backup_settings and fingerprints
	// the data files, so a tighter interval buys no scheduling accuracy while
	// keeping the disk from ever going idle.
	ticker := time.NewTicker(60 * time.Second)
	h.scheduler = ticker
	defer ticker.Stop()

	heartbeat := time.NewTicker(10 * time.Minute)
	defer heartbeat.Stop()

	for {
		select {
		case <-ticker.C:
			func() {
				defer func() {
					if r := recover(); r != nil {
						log.Error().Interface("panic", r).Msg("[backup-scheduler] recovered from panic in checkScheduledBackup")
					}
				}()
				h.checkScheduledBackup()
				h.retryS3Sync()
			}()
		case <-heartbeat.C:
			settings, err := h.getSettings()
			if err != nil {
				log.Warn().Err(err).Msg("[backup-scheduler] heartbeat — cannot read settings")
			} else if settings.ScheduleEnabled {
				log.Info().
					Str("interval", settings.ScheduleInterval).
					Str("mode", settings.BackupMode).
					Time("next_run", h.computeNextBackupTime(settings)).
					Msg("[backup-scheduler] heartbeat — active")
			} else {
				log.Debug().Msg("[backup-scheduler] heartbeat — scheduling disabled")
			}
		case <-h.stopChan:
			log.Info().Msg("[backup-scheduler] stopped")
			return
		}
	}
}

func (h *BackupHandler) checkScheduledBackup() {
	settings, err := h.getSettings()
	if err != nil {
		log.Error().Err(err).Msg("[backup-scheduler] failed to load settings")
		return
	}
	if !settings.ScheduleEnabled {
		return
	}

	now := time.Now()
	nextRun := h.computeNextBackupTime(settings)

	if now.Before(nextRun) {
		return
	}

	if settings.BackupMode == backupModeOnChange {
		h.checkChangeDrivenBackup(settings)
		return
	}

	log.Info().
		Time("scheduled_for", nextRun).
		Str("interval", settings.ScheduleInterval).
		Str("schedule_time", settings.ScheduleTime).
		Msg("[backup-scheduler] running scheduled backup")

	h.runAndDistribute(settings, true)
}

// checkChangeDrivenBackup implements backup_mode = "onchange": once a run is
// due per the normal schedule_interval/schedule_time clock, the database and
// image tree are fingerprinted exactly once for this window, and a backup is
// only written if either differs from what the last backup captured.
// last_schedule_check_at is stamped regardless of the outcome, so
// computeNextBackupTime advances to the next scheduled window and this check
// isn't repeated on every 60s tick until then — e.g. a 2:00 AM schedule is
// checked at 2:00 AM only, even if changes land at 7:00 AM the same day.
func (h *BackupHandler) checkChangeDrivenBackup(settings *BackupSettings) {
	now := time.Now()
	nowStr := now.Format(time.RFC3339)
	logExecError(h.db.Exec(`UPDATE backup_settings SET last_schedule_check_at = ?, updated_at = ? WHERE id = 1`, nowStr, nowStr))

	dataHash, err := h.dataFingerprint()
	if err != nil {
		log.Warn().Err(err).Msg("[backup-scheduler] cannot fingerprint database")
		return
	}
	imagesHash, err := h.imagesFingerprint()
	if err != nil {
		log.Warn().Err(err).Msg("[backup-scheduler] cannot fingerprint images")
		return
	}

	if dataHash == settings.LastDataHash && imagesHash == settings.LastImagesHash {
		return // Nothing changed — do not touch the disk.
	}

	log.Info().
		Bool("data_changed", dataHash != settings.LastDataHash).
		Bool("images_changed", imagesHash != settings.LastImagesHash).
		Msg("[backup-scheduler] change detected, running backup")

	h.runAndDistribute(settings, false)
}

// runAndDistribute performs a backup, then copies whatever it produced to the
// NAS (when configured) and applies retention.
func (h *BackupHandler) runAndDistribute(settings *BackupSettings, force bool) {
	result, err := h.createBackup(force)
	if err != nil {
		log.Error().Err(err).Msg("[backup-scheduler] backup creation failed")
		return
	}

	produced := result.files()
	if len(produced) == 0 {
		log.Info().Msg("[backup-scheduler] nothing changed, no backup written")
		return
	}
	log.Info().Strs("files", produced).Msg("[backup-scheduler] backup completed successfully")

	if settings.NetworkPath != "" && settings.CopyToNasOnSchedule {
		go func() {
			for _, f := range produced {
				if err := h.copyToNetwork(f, settings); err != nil {
					log.Error().Err(err).Str("filename", f).Msg("[backup-scheduler] NAS copy failed")
				} else {
					log.Info().Str("filename", f).Msg("[backup-scheduler] NAS copy completed")
				}
			}
		}()
	}

	h.enforceRetention(settings.MaxBackups)
	h.requestS3Sync()
}

// latestTime returns the most recent of the given RFC3339 timestamps, or the
// zero time if none parse.
func latestTime(stamps ...*string) time.Time {
	var newest time.Time
	for _, s := range stamps {
		if s == nil || *s == "" {
			continue
		}
		t, err := time.Parse(time.RFC3339, *s)
		if err != nil {
			continue
		}
		if t.After(newest) {
			newest = t
		}
	}
	return newest
}

// computeNextBackupTime determines when the next backup should run based on
// the schedule interval, target time, and an anchor timestamp. If no backup
// has ever been taken, it returns a time in the past so the backup triggers
// immediately on the next scheduler tick.
//
// For backup_mode = "scheduled" the anchor is last_backup_at, since every
// due run writes one. For "onchange" the anchor is last_schedule_check_at,
// which advances on every evaluated window regardless of whether it produced
// a backup — otherwise a skipped (no-change) window would look permanently
// due and get re-evaluated on every 60s tick instead of at the next
// scheduled time.
func (h *BackupHandler) computeNextBackupTime(settings *BackupSettings) time.Time {
	now := time.Now()
	targetHour, targetMin := h.parseScheduleTime(settings.ScheduleTime)

	anchorStr := settings.LastBackupAt
	if settings.BackupMode == backupModeOnChange {
		anchorStr = settings.LastScheduleCheckAt
	}

	// No previous anchor — the very first run is overdue
	if anchorStr == nil || *anchorStr == "" {
		candidate := time.Date(now.Year(), now.Month(), now.Day(), targetHour, targetMin, 0, 0, now.Location())
		if candidate.After(now) {
			candidate = candidate.Add(-24 * time.Hour)
		}
		return candidate
	}

	lastBackup, err := time.Parse(time.RFC3339, *anchorStr)
	if err != nil {
		// Unparseable timestamp — treat as never backed up
		return now.Add(-time.Minute)
	}

	switch settings.ScheduleInterval {
	case "hourly":
		next := lastBackup.Truncate(time.Hour).Add(time.Duration(targetMin) * time.Minute)
		if !next.After(lastBackup) {
			next = next.Add(time.Hour)
		}
		return next

	case "weekly":
		next := time.Date(lastBackup.Year(), lastBackup.Month(), lastBackup.Day(),
			targetHour, targetMin, 0, 0, now.Location())
		if !next.After(lastBackup) {
			next = next.AddDate(0, 0, 7)
		}
		return next

	case "monthly":
		next := time.Date(lastBackup.Year(), lastBackup.Month()+1, lastBackup.Day(),
			targetHour, targetMin, 0, 0, now.Location())
		return next

	default: // "daily"
		next := time.Date(lastBackup.Year(), lastBackup.Month(), lastBackup.Day(),
			targetHour, targetMin, 0, 0, now.Location())
		if !next.After(lastBackup) {
			next = next.AddDate(0, 0, 1)
		}
		return next
	}
}

// parseScheduleTime extracts hour and minute from an "HH:MM" string.
// Returns (2, 0) as a safe default on invalid input.
func (h *BackupHandler) parseScheduleTime(scheduleTime string) (hour, min int) {
	parts := strings.Split(scheduleTime, ":")
	if len(parts) != 2 {
		return 2, 0
	}
	// A part that is not a number stays 0.
	_, _ = fmt.Sscanf(parts[0], "%d", &hour)
	_, _ = fmt.Sscanf(parts[1], "%d", &min)
	if hour < 0 || hour > 23 {
		hour = 2
	}
	if min < 0 || min > 59 {
		min = 0
	}
	return
}

// ─── Core Backup Logic ─────────────────────────────────────────────────────

// backupResult reports which artifacts a backup run actually wrote. Either
// field may be empty when that artifact was unchanged and therefore skipped.
type backupResult struct {
	DataFile   string   `json:"data_file,omitempty"`
	ImagesFile string   `json:"images_file,omitempty"`
	Skipped    []string `json:"skipped,omitempty"`
}

func (r backupResult) files() []string {
	var out []string
	if r.DataFile != "" {
		out = append(out, r.DataFile)
	}
	if r.ImagesFile != "" {
		out = append(out, r.ImagesFile)
	}
	return out
}

// createBackup writes the backup artifacts that are out of date.
//
// The database and the image tree are stored as two separate ZIPs. The data
// artifact is kilobytes and is written whenever the database changed; the image
// artifact is potentially gigabytes and is only rewritten when a file was
// added, removed, or modified. Passing force=true writes both regardless, which
// is what a manual "Create Backup" does when no image artifact exists yet.
func (h *BackupHandler) createBackup(force bool) (backupResult, error) {
	h.mu.Lock()
	defer h.mu.Unlock()

	var result backupResult

	settings, err := h.getSettings()
	if err != nil {
		return result, fmt.Errorf("load backup settings: %w", err)
	}

	timestamp := time.Now().Format("20060102-150405")
	nowStr := time.Now().Format(time.RFC3339)

	// ── Data artifact (database + JSON export) ──────────────────────────────
	dataHash, err := h.dataFingerprint()
	if err != nil {
		return result, fmt.Errorf("fingerprint database: %w", err)
	}
	if force || dataHash != settings.LastDataHash || !h.hasBackupOfKind(kindData) {
		filename := prefixData + timestamp + ".zip"
		if err := h.writeDataArchive(filename); err != nil {
			return result, fmt.Errorf("backup database: %w", err)
		}
		result.DataFile = filename
		logExecError(h.db.Exec(`UPDATE backup_settings SET last_backup_at = ?, last_data_hash = ?, updated_at = ? WHERE id = 1`,
			nowStr, dataHash, nowStr))
	} else {
		result.Skipped = append(result.Skipped, kindData)
	}

	// ── Image artifact ──────────────────────────────────────────────────────
	imagesHash, err := h.imagesFingerprint()
	if err != nil {
		log.Warn().Err(err).Msg("cannot fingerprint images, skipping image backup")
		return result, nil
	}
	if force || imagesHash != settings.LastImagesHash || !h.hasBackupOfKind(kindImages) {
		filename := prefixImages + timestamp + ".zip"
		if err := h.writeImagesArchive(filename); err != nil {
			// A failed image archive must not invalidate a good data archive.
			log.Error().Err(err).Msg("image backup failed")
			return result, nil
		}
		result.ImagesFile = filename
		logExecError(h.db.Exec(`UPDATE backup_settings SET last_images_backup_at = ?, last_images_hash = ?, updated_at = ? WHERE id = 1`,
			nowStr, imagesHash, nowStr))
	} else {
		result.Skipped = append(result.Skipped, kindImages)
	}

	return result, nil
}

// createArchive opens a ZIP at filename under the configured backup directory,
// falling back to the container-local directory when that path is not writable,
// and hands the writer to fn.
func (h *BackupHandler) createArchive(filename string, fn func(w *zip.Writer) error) error {
	zipPath := filepath.Join(h.backupPath, filename)
	zipFile, err := os.Create(zipPath)
	if err != nil {
		fallbackPath := filepath.Join(h.fallbackBackupPath, filename)
		log.Warn().Err(err).Str("attempt", zipPath).Str("fallback", fallbackPath).
			Msg("failed to create backup in configured path, falling back to local backups directory")
		zipPath = fallbackPath
		zipFile, err = os.Create(zipPath)
		if err != nil {
			return fmt.Errorf("create backup file (fallback failed): %w", err)
		}
	}

	w := zip.NewWriter(zipFile)
	if err := fn(w); err != nil {
		w.Close()
		zipFile.Close()
		os.Remove(zipPath)
		return err
	}
	if err := w.Close(); err != nil {
		zipFile.Close()
		os.Remove(zipPath)
		return fmt.Errorf("finalize zip: %w", err)
	}
	if err := zipFile.Close(); err != nil {
		os.Remove(zipPath)
		return fmt.Errorf("close backup file: %w", err)
	}
	return nil
}

// writeDataArchive stores the database and a JSON export.
//
// The database is captured with VACUUM INTO rather than copied byte-for-byte:
// a plain copy of a live SQLite file can capture a torn page mid-transaction,
// and in WAL mode it would also miss everything sitting in the -wal file.
// VACUUM INTO produces a consistent, compacted snapshot.
func (h *BackupHandler) writeDataArchive(filename string) error {
	snapshotPath := filepath.Join(os.TempDir(), fmt.Sprintf("homevault-snapshot-%d.db", time.Now().UnixNano()))
	os.Remove(snapshotPath) // VACUUM INTO refuses to overwrite an existing file
	if _, err := h.db.Exec("VACUUM INTO ?", snapshotPath); err != nil {
		return fmt.Errorf("snapshot database: %w", err)
	}
	defer os.Remove(snapshotPath)

	// Backups can be downloaded and copied elsewhere; keep stored secrets out.
	if err := scrubSnapshot(snapshotPath); err != nil {
		return fmt.Errorf("remove secrets from snapshot: %w", err)
	}

	return h.createArchive(filename, func(w *zip.Writer) error {
		if err := h.addFileToZip(w, snapshotPath, "homevault.db"); err != nil {
			return err
		}
		jsonData, err := h.exportJSON()
		if err != nil {
			log.Warn().Err(err).Msg("JSON export failed, backup contains database only")
			return nil
		}
		jw, err := w.Create("data.json")
		if err != nil {
			return err
		}
		_, err = jw.Write(jsonData)
		return err
	})
}

// scrubSnapshot removes secrets from a database snapshot. The VACUUM rewrites
// the file so the old value does not survive in free pages.
func scrubSnapshot(path string) error {
	snapshot, err := sqlx.Open("sqlite", path)
	if err != nil {
		return err
	}
	defer snapshot.Close()
	snapshot.SetMaxOpenConns(1)
	for _, stmt := range []string{`UPDATE backup_settings SET nfs_password = ''`, `UPDATE s3_settings SET secret_key = ''`, `VACUUM`} {
		if _, err := snapshot.Exec(stmt); err != nil {
			return err
		}
	}
	return snapshot.Close()
}

// writeImagesArchive stores the image tree under an "images/" prefix, matching
// the layout legacy full backups used so restore can treat them identically.
func (h *BackupHandler) writeImagesArchive(filename string) error {
	if _, err := os.Stat(h.imagesPath); err != nil {
		return fmt.Errorf("images path unavailable: %w", err)
	}
	return h.createArchive(filename, func(w *zip.Writer) error {
		return filepath.Walk(h.imagesPath, func(path string, info os.FileInfo, err error) error {
			if err == nil && info.IsDir() && info.Name() == trashDir {
				return filepath.SkipDir
			}
			if err != nil || info.IsDir() {
				return nil
			}
			relPath, relErr := filepath.Rel(h.imagesPath, path)
			if relErr != nil {
				return nil
			}
			return h.addFileToZip(w, path, filepath.Join("images", relPath))
		})
	})
}

// ─── Change detection ───────────────────────────────────────────────────────

// dataFingerprint hashes the contents of every user table.
//
// It deliberately does NOT hash the database file itself. backup_settings lives
// in that same file, so recording the result of a backup would change the very
// bytes being fingerprinted — every run would look like a change and the
// scheduler would back up forever. Hashing table contents and excluding
// backup_settings breaks that loop.
//
// This is a pure read of a database that is a few hundred KB and already in the
// page cache, so it is cheap enough to run on every scheduler tick and costs
// the SSD nothing.
func (h *BackupHandler) dataFingerprint() (string, error) {
	tables, err := h.fingerprintTables()
	if err != nil {
		return "", err
	}

	sum := sha256.New()
	for _, table := range tables {
		fmt.Fprintf(sum, "\x01table:%s\n", table)

		// Table names come from sqlite_master, not from user input.
		rows, err := h.db.Queryx(fmt.Sprintf("SELECT * FROM %q ORDER BY rowid", table))
		if err != nil {
			// A table without a rowid (or otherwise unreadable) is not worth
			// failing the whole fingerprint over.
			log.Debug().Err(err).Str("table", table).Msg("skipping table in fingerprint")
			continue
		}
		for rows.Next() {
			vals, err := rows.SliceScan()
			if err != nil {
				rows.Close()
				return "", err
			}
			for _, v := range vals {
				fmt.Fprintf(sum, "%v\x00", v)
			}
			sum.Write([]byte("\n"))
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return "", err
		}
	}
	return hex.EncodeToString(sum.Sum(nil)), nil
}

// fingerprintTables lists the tables whose contents represent user data.
//
// Excluded: audit_log and audit_context (they only follow other changes), s3_settings (sync status), backup_settings (recording a backup would otherwise register as a
// change), api_key_usage (reading with an API key is not a change), schema_migrations (append-only bookkeeping), and the FTS5 virtual
// tables and their shadow tables, which are derived from items/containers and
// hold large blobs that would be expensive to re-read on every tick.
func (h *BackupHandler) fingerprintTables() ([]string, error) {
	var tables []string
	err := h.db.Select(&tables, `
		SELECT name FROM sqlite_master
		WHERE type = 'table'
		  AND name NOT LIKE 'sqlite_%'
		  AND name NOT LIKE '%_fts'
		  AND name NOT LIKE '%_fts_%'
		  AND name NOT IN ('backup_settings', 's3_settings', 'schema_migrations', 'api_key_usage', 'audit_log', 'audit_context')
		ORDER BY name`)
	if err != nil {
		return nil, fmt.Errorf("list tables: %w", err)
	}
	return tables, nil
}

// imagesFingerprint hashes the image tree's structure — relative path, size and
// modification time per file — without reading file contents. Detecting an edit
// that preserves both size and mtime is not worth reading gigabytes every tick.
func (h *BackupHandler) imagesFingerprint() (string, error) {
	if _, err := os.Stat(h.imagesPath); err != nil {
		if os.IsNotExist(err) {
			return "", nil
		}
		return "", err
	}

	var entries []string
	err := filepath.Walk(h.imagesPath, func(path string, info os.FileInfo, err error) error {
		if err == nil && info.IsDir() && info.Name() == trashDir {
			return filepath.SkipDir
		}
		if err != nil || info.IsDir() {
			return nil
		}
		relPath, relErr := filepath.Rel(h.imagesPath, path)
		if relErr != nil {
			return nil
		}
		entries = append(entries, fmt.Sprintf("%s\x00%d\x00%d", relPath, info.Size(), info.ModTime().UnixNano()))
		return nil
	})
	if err != nil {
		return "", err
	}

	sort.Strings(entries) // Walk order is stable, but do not depend on it
	sum := sha256.New()
	for _, e := range entries {
		sum.Write([]byte(e))
		sum.Write([]byte("\n"))
	}
	return hex.EncodeToString(sum.Sum(nil)), nil
}

// hasBackupOfKind reports whether at least one artifact of the given kind still
// exists on disk. Without this check, deleting every image backup would never
// produce a new one, because the fingerprint would still match.
func (h *BackupHandler) hasBackupOfKind(kind string) bool {
	for _, dir := range []string{h.backupPath, h.fallbackBackupPath} {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, entry := range entries {
			if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".zip") {
				continue
			}
			k := backupKind(entry.Name())
			if k == kind || k == kindFull {
				return true
			}
		}
	}
	return false
}

// ─── HTTP Handlers ──────────────────────────────────────────────────────────

// Run creates a backup on demand. The database artifact is always written; the
// image artifact is written only when the image tree changed since the last one
// (pass ?force=true to rewrite both regardless).
func (h *BackupHandler) Run(c echo.Context) error {
	force := strings.EqualFold(c.QueryParam("force"), "true")

	result, err := h.createBackup(force)
	if err != nil {
		return c.JSON(http.StatusInternalServerError, map[string]string{"message": err.Error()})
	}

	settings, _ := h.getSettings()
	if settings != nil && settings.NetworkPath != "" {
		go func(files []string) {
			for _, f := range files {
				if err := h.copyToNetwork(f, settings); err != nil {
					log.Error().Err(err).Str("filename", f).Msg("Manual copy to network failed")
				}
			}
		}(result.files())
	}

	if settings != nil {
		go func() {
			h.enforceRetention(settings.MaxBackups)
			h.requestS3Sync()
		}()
	}

	return c.JSON(http.StatusOK, result)
}

// List returns all available backup files
func (h *BackupHandler) List(c echo.Context) error {
	// Merge backups from configured backupPath and the internal fallback directory
	seen := map[string]bool{}
	backups := []BackupInfo{}

	scanDir := func(dir string) {
		entries, err := os.ReadDir(dir)
		if err != nil {
			return
		}
		for _, entry := range entries {
			if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".zip") {
				continue
			}
			kind := backupKind(entry.Name())
			if kind == "" {
				continue // not one of ours (e.g. a leftover restore temp file)
			}
			if seen[entry.Name()] {
				continue
			}
			info, err := entry.Info()
			if err != nil {
				continue
			}
			seen[entry.Name()] = true
			backups = append(backups, BackupInfo{
				Filename:  entry.Name(),
				Size:      info.Size(),
				CreatedAt: info.ModTime().Format(time.RFC3339),
				Kind:      kind,
			})
		}
	}

	scanDir(h.backupPath)
	scanDir(h.fallbackBackupPath)

	sort.Slice(backups, func(i, j int) bool {
		return backups[i].CreatedAt > backups[j].CreatedAt
	})

	return c.JSON(http.StatusOK, backups)
}

// Download serves a backup file for download
func (h *BackupHandler) Download(c echo.Context) error {
	filename := c.Param("filename")
	if !nas.ArchiveName.MatchString(filename) {
		return c.JSON(http.StatusBadRequest, map[string]string{"message": "Invalid filename"})
	}

	path, ok := h.locateBackup(filename)
	if !ok {
		return c.JSON(http.StatusNotFound, map[string]string{"message": "Backup not found"})
	}

	return c.File(path)
}

// Delete removes a backup file
func (h *BackupHandler) Delete(c echo.Context) error {
	filename := c.Param("filename")
	if !nas.ArchiveName.MatchString(filename) {
		return c.JSON(http.StatusBadRequest, map[string]string{"message": "Invalid filename"})
	}

	path, ok := h.locateBackup(filename)
	if !ok {
		return c.JSON(http.StatusNotFound, map[string]string{"message": "Backup not found"})
	}

	if err := os.Remove(path); err != nil {
		return c.JSON(http.StatusInternalServerError, map[string]string{"message": "Failed to delete backup"})
	}

	return c.JSON(http.StatusOK, map[string]string{"status": "deleted"})
}

// locateBackup resolves a backup filename against the configured backup
// directory and the container-local fallback, matching what List reports.
func (h *BackupHandler) locateBackup(filename string) (string, bool) {
	for _, dir := range []string{h.backupPath, h.fallbackBackupPath} {
		if dir == "" {
			continue
		}
		path := filepath.Join(dir, filename)
		if _, err := os.Stat(path); err == nil {
			return path, true
		}
	}
	return "", false
}

// CopyToNAS copies a local backup to the network drive
func (h *BackupHandler) CopyToNAS(c echo.Context) error {
	filename := c.Param("filename")
	if !nas.ArchiveName.MatchString(filename) {
		return c.JSON(http.StatusBadRequest, map[string]string{"message": "Invalid filename"})
	}

	// Accept the file from either the primary or fallback backup directory
	primaryPath := filepath.Join(h.backupPath, filename)
	fallbackPath := filepath.Join(h.fallbackBackupPath, filename)
	if _, err := os.Stat(primaryPath); os.IsNotExist(err) {
		if _, err2 := os.Stat(fallbackPath); os.IsNotExist(err2) {
			return c.JSON(http.StatusNotFound, map[string]string{"message": "Backup not found"})
		}
	}

	settings, err := h.getSettings()
	if err != nil {
		return c.JSON(http.StatusInternalServerError, map[string]string{"message": "Failed to get settings"})
	}

	if settings.NetworkPath == "" {
		return c.JSON(http.StatusBadRequest, map[string]string{"message": "Network path not configured"})
	}

	// Copy to NAS
	if err := h.copyToNetwork(filename, settings); err != nil {
		return c.JSON(http.StatusInternalServerError, map[string]string{"message": "Failed to copy to NAS: " + err.Error()})
	}

	return c.JSON(http.StatusOK, map[string]string{"status": "copied", "destination": settings.NetworkPath})
}

// Restore accepts one or more backup ZIP files and restores whatever each one
// contains. Since backups are split into a data artifact and an image artifact,
// a full restore means uploading both — but either can be restored on its own,
// and legacy single-file backups (which contain both) still work unchanged.
func (h *BackupHandler) Restore(c echo.Context) error {
	h.mu.Lock()
	defer h.mu.Unlock()

	form, err := c.MultipartForm()
	if err != nil {
		return c.JSON(http.StatusBadRequest, map[string]string{"message": "backup file required"})
	}
	files := form.File["backup"]
	if len(files) == 0 {
		return c.JSON(http.StatusBadRequest, map[string]string{"message": "backup file required"})
	}

	// The Next.js proxy in front of this endpoint buffers the whole upload in
	// memory before forwarding it, so this cap is bounded by host RAM rather
	// than by anything the backend needs. On a Raspberry Pi, restoring an image
	// archive larger than this is better done by unzipping it straight into the
	// mounted images directory on the host — see docs/SSD_OPTIMIZATION.md.
	const maxTotal = 512 << 20 // 512 MB across all uploaded archives
	var total int64
	for _, f := range files {
		total += f.Size
	}
	if total > maxTotal {
		return c.JSON(http.StatusBadRequest, map[string]string{
			"message": "backup files too large (max 512MB total) — restore large image archives by unzipping into the images directory on the host",
		})
	}

	var restoredDB, restoredImages int

	for _, fh := range files {
		n, m, err := h.restoreOne(fh)
		if err != nil {
			return c.JSON(http.StatusBadRequest, map[string]string{
				"message": fmt.Sprintf("%s: %s", fh.Filename, err.Error()),
			})
		}
		restoredDB += n
		restoredImages += m
	}

	if restoredDB == 0 && restoredImages == 0 {
		return c.JSON(http.StatusBadRequest, map[string]string{
			"message": "no database or images found in the uploaded archive(s)",
		})
	}

	return c.JSON(http.StatusOK, map[string]interface{}{
		"status":            "restored",
		"database_restored": restoredDB > 0,
		"images_restored":   restoredImages,
		"message":           "Backup restored. Please restart the server.",
	})
}

// GetSettings returns the current backup settings
func (h *BackupHandler) GetSettings(c echo.Context) error {
	settings, err := h.getSettings()
	if err != nil {
		return c.JSON(http.StatusInternalServerError, map[string]string{"message": err.Error()})
	}
	return c.JSON(http.StatusOK, settings.redacted())
}

// redacted returns a copy that is safe to send to clients.
func (s BackupSettings) redacted() BackupSettings {
	s.NfsPasswordSet = s.NfsPassword != ""
	s.NfsPassword = ""
	return s
}

// UpdateSettings updates the backup settings
func (h *BackupHandler) UpdateSettings(c echo.Context) error {
	body, err := io.ReadAll(c.Request().Body)
	if err != nil {
		return c.JSON(http.StatusBadRequest, map[string]string{"message": "invalid request body"})
	}

	var s BackupSettings
	if err := json.Unmarshal(body, &s); err != nil {
		return c.JSON(http.StatusBadRequest, map[string]string{"message": err.Error()})
	}

	var provided map[string]json.RawMessage
	if err := json.Unmarshal(body, &provided); err != nil {
		return c.JSON(http.StatusBadRequest, map[string]string{"message": "invalid JSON payload"})
	}

	current, _ := h.getSettings()
	if current != nil {
		if _, ok := provided["schedule_enabled"]; !ok {
			s.ScheduleEnabled = current.ScheduleEnabled
		}
		if _, ok := provided["backup_mode"]; !ok {
			s.BackupMode = current.BackupMode
		}
		if _, ok := provided["schedule_interval"]; !ok {
			s.ScheduleInterval = current.ScheduleInterval
		}
		if _, ok := provided["schedule_time"]; !ok {
			s.ScheduleTime = current.ScheduleTime
		}
		if _, ok := provided["network_path"]; !ok {
			s.NetworkPath = current.NetworkPath
		}
		if _, ok := provided["nfs_username"]; !ok {
			s.NfsUsername = current.NfsUsername
		}
		if _, ok := provided["external_ip"]; !ok {
			s.ExternalIP = current.ExternalIP
		}
		// An empty password means "unchanged", because clients never receive the
		// stored one. It is not carried over to a different host, which would
		// otherwise let anyone redirect the saved credential to their own server.
		if s.NfsPassword == "" && s.ExternalIP == current.ExternalIP {
			s.NfsPassword = current.NfsPassword
		}
		if _, ok := provided["mount_type"]; !ok {
			s.MountType = current.MountType
		}
		if _, ok := provided["max_backups"]; !ok {
			s.MaxBackups = current.MaxBackups
		}
		if _, ok := provided["copy_to_nas_on_schedule"]; !ok {
			s.CopyToNasOnSchedule = current.CopyToNasOnSchedule
		}
	}

	// Validate interval
	validIntervals := map[string]bool{
		"hourly": true, "daily": true, "weekly": true, "monthly": true,
	}
	if !validIntervals[s.ScheduleInterval] {
		s.ScheduleInterval = "daily"
	}

	// Validate backup mode
	if s.BackupMode != backupModeOnChange && s.BackupMode != backupModeScheduled {
		s.BackupMode = backupModeScheduled
	}

	// Validate mount type
	validMountTypes := map[string]bool{"local": true, "nfs": true, "smb": true}
	if !validMountTypes[s.MountType] {
		s.MountType = "local"
	}

	// Validate max backups
	if s.MaxBackups < 1 {
		s.MaxBackups = 5
	}
	if s.MaxBackups > 100 {
		s.MaxBackups = 100
	}

	// An unreadable stored password is left alone unless it is replaced,
	// cleared, or the host it belongs to changes.
	keepStored := ""
	if current != nil && s.ExternalIP == current.ExternalIP {
		keepStored = current.unreadableNfsPassword
	}

	var flags struct {
		ClearNfsPassword bool `json:"clear_nfs_password"`
	}
	if err := json.Unmarshal(body, &flags); err != nil {
		return c.JSON(http.StatusBadRequest, map[string]string{"message": err.Error()})
	}
	if flags.ClearNfsPassword {
		s.NfsPassword, keepStored = "", ""
	}

	if current == nil || s.destinationChanged(*current) {
		if err := h.checkDestination(c, s); err != nil {
			return c.JSON(destinationStatus(err), map[string]string{"message": err.Error()})
		}
	}

	storedPassword, err := h.sealSecret(nfsPasswordName, s.NfsPassword, keepStored)
	if err != nil {
		return c.JSON(http.StatusInternalServerError, map[string]string{"message": err.Error()})
	}

	now := time.Now().Format(time.RFC3339)
	_, err = h.db.Exec(`UPDATE backup_settings SET
		schedule_enabled = ?, backup_mode = ?, schedule_interval = ?, schedule_time = ?,
		network_path = ?, nfs_username = ?, nfs_password = ?,
		external_ip = ?, mount_type = ?, max_backups = ?, copy_to_nas_on_schedule = ?,
		updated_at = ?
		WHERE id = 1`,
		s.ScheduleEnabled, s.BackupMode, s.ScheduleInterval, s.ScheduleTime,
		s.NetworkPath, s.NfsUsername, storedPassword,
		s.ExternalIP, s.MountType, s.MaxBackups, s.CopyToNasOnSchedule,
		now)
	if err != nil {
		return c.JSON(http.StatusInternalServerError, map[string]string{"message": err.Error()})
	}

	return c.JSON(http.StatusOK, s.redacted())
}

// ─── Internal Helpers ──────────────────────────────────────────────────────

func (h *BackupHandler) getSettings() (*BackupSettings, error) {
	var s BackupSettings
	err := h.db.Get(&s, `SELECT schedule_enabled, COALESCE(backup_mode,'scheduled') as backup_mode,
		schedule_interval, schedule_time, network_path,
		nfs_username, nfs_password, external_ip, COALESCE(mount_type,'local') as mount_type,
		max_backups, COALESCE(copy_to_nas_on_schedule,0) as copy_to_nas_on_schedule, last_backup_at,
		COALESCE(last_data_hash,'') as last_data_hash,
		COALESCE(last_images_hash,'') as last_images_hash,
		last_images_backup_at,
		last_schedule_check_at
		FROM backup_settings WHERE id = 1`)
	if err != nil {
		return nil, fmt.Errorf("query backup_settings: %w", err)
	}
	s.NfsPassword, s.unreadableNfsPassword = h.openSecret(nfsPasswordName, s.NfsPassword)
	return &s, nil
}

// enforceRetention keeps at most maxBackups artifacts of EACH kind. Counting
// all ZIPs together would let a run of small data backups evict the single
// large image backup they depend on for a full restore.
func (h *BackupHandler) enforceRetention(maxBackups int) {
	if maxBackups <= 0 {
		maxBackups = 10
	}

	type backupFile struct {
		name     string
		modTime  time.Time
		fullPath string
	}
	byKind := map[string][]backupFile{}

	gather := func(dir string) {
		entries, err := os.ReadDir(dir)
		if err != nil {
			return
		}
		for _, entry := range entries {
			if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".zip") {
				continue
			}
			kind := backupKind(entry.Name())
			if kind == "" {
				continue
			}
			info, err := entry.Info()
			if err != nil {
				continue
			}
			byKind[kind] = append(byKind[kind], backupFile{
				name:     entry.Name(),
				modTime:  info.ModTime(),
				fullPath: filepath.Join(dir, entry.Name()),
			})
		}
	}

	gather(h.backupPath)
	if h.fallbackBackupPath != "" && h.fallbackBackupPath != h.backupPath {
		gather(h.fallbackBackupPath)
	}

	for kind, files := range byKind {
		// Sort oldest first
		sort.Slice(files, func(i, j int) bool {
			return files[i].modTime.Before(files[j].modTime)
		})
		for len(files) > maxBackups {
			f := files[0]
			if err := os.Remove(f.fullPath); err != nil {
				log.Error().Err(err).Str("file", f.fullPath).Msg("Failed to remove old backup")
			} else {
				log.Info().Str("file", f.fullPath).Str("kind", kind).Msg("Removed old backup (retention)")
			}
			files = files[1:]
		}
	}
}

func (h *BackupHandler) addFileToZip(w *zip.Writer, srcPath, zipPath string) error {
	src, err := os.Open(srcPath)
	if err != nil {
		return err
	}
	defer src.Close()

	info, err := src.Stat()
	if err != nil {
		return err
	}

	header, err := zip.FileInfoHeader(info)
	if err != nil {
		return err
	}
	header.Name = zipPath
	header.Method = zip.Deflate

	dst, err := w.CreateHeader(header)
	if err != nil {
		return err
	}

	_, err = io.Copy(dst, src)
	return err
}

func (h *BackupHandler) exportJSON() ([]byte, error) {
	data := make(map[string]interface{})

	// Export tables
	tables := []string{"items", "containers", "floors", "tags", "item_tags", "images", "attachments", "item_movements"}
	for _, table := range tables {
		rows, err := h.db.Queryx(fmt.Sprintf("SELECT * FROM %s", table))
		if err != nil {
			continue
		}
		var records []map[string]interface{}
		for rows.Next() {
			record := make(map[string]interface{})
			if err := rows.MapScan(record); err == nil {
				// Convert byte slices to strings
				for k, v := range record {
					if b, ok := v.([]byte); ok {
						record[k] = string(b)
					}
				}
				records = append(records, record)
			}
		}
		rows.Close()
		data[table] = records
	}

	return json.MarshalIndent(data, "", "  ")
}
