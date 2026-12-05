package handlers

import (
	"archive/zip"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/jmoiron/sqlx"
	"github.com/rs/zerolog/log"
)

// An uploaded archive is untrusted input: its names, sizes and database are all
// checked before anything replaces the live data.

const (
	maxRestoreEntries  = 200_000
	maxRestoreDatabase = 1 << 30
	maxRestoreFile     = 64 << 20
	maxRestoreTotal    = 20 << 30
)

// photoExtensions are the files served from the images directory.
var photoExtensions = []string{".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".heic", ".heif"}

func isPhotoName(name string) bool {
	return slices.Contains(photoExtensions, strings.ToLower(filepath.Ext(name)))
}

// restorableImage reports whether an entry below images/ may be written. Other
// files, such as web pages, would be served from HomeVault's own origin.
func restorableImage(rel string) bool {
	if !filepath.IsLocal(rel) {
		return false
	}
	clean := filepath.ToSlash(filepath.Clean(rel))
	if strings.HasPrefix(clean, attachmentsDir+"/") && strings.EqualFold(filepath.Ext(clean), ".pdf") {
		return true
	}
	return isPhotoName(clean)
}

// extractZipFile writes an entry to destPath through a temporary file, never
// writing more than limit bytes whatever the archive claims.
func extractZipFile(f *zip.File, destPath string, limit int64) (int64, error) {
	if err := os.MkdirAll(filepath.Dir(destPath), 0o750); err != nil {
		return 0, err
	}
	rc, err := f.Open()
	if err != nil {
		return 0, err
	}
	defer rc.Close()

	out, err := os.CreateTemp(filepath.Dir(destPath), ".restore-*.part")
	if err != nil {
		return 0, err
	}
	defer os.Remove(out.Name()) // no-op once renamed
	n, err := io.Copy(out, io.LimitReader(rc, limit+1))
	if err == nil && n > limit {
		err = errors.New("the entry is too large")
	}
	if err == nil {
		err = out.Chmod(0o640)
	}
	if closeErr := out.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return n, err
	}
	return n, os.Rename(out.Name(), destPath)
}

func tableColumns(db *sqlx.DB, table string) (columns []string, err error) {
	err = db.Select(&columns, `SELECT name FROM pragma_table_info(?)`, table)
	return columns, err
}

// destinationColumns say where this server sends its backups.
var destinationColumns = map[string][]string{
	"backup_settings": {"network_path", "external_ip", "mount_type", "nfs_username", "nfs_password", "copy_to_nas_on_schedule"},
	"s3_settings":     {"enabled", "endpoint", "region", "bucket", "prefix", "access_key", "secret_key"},
}

// prepareDatabase checks an uploaded database and adjusts it before it replaces
// the live one. The backup destinations stay as they are on this server, so
// that a restored file cannot redirect future backups.
func (h *BackupHandler) prepareDatabase(path string) error {
	staged, err := sqlx.Open("sqlite", path+"?_pragma=trusted_schema(OFF)")
	if err != nil {
		return err
	}
	defer staged.Close()
	staged.SetMaxOpenConns(1)

	var check string
	if err := staged.Get(&check, `PRAGMA quick_check`); err != nil || check != "ok" {
		return errors.New("the database in the archive is damaged")
	}
	var tables int
	if err := staged.Get(&tables, `SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('items', 'containers', 'schema_migrations')`); err != nil || tables != 3 {
		return errors.New("the database in the archive is not a HomeVault database")
	}

	// Triggers and views are code the server would run: only its own are allowed.
	const objects = `SELECT name FROM sqlite_master WHERE type IN ('trigger', 'view')`
	var known, found []string
	if err := h.db.Select(&known, objects); err != nil {
		return err
	}
	if err := staged.Select(&found, objects); err != nil {
		return err
	}
	for _, name := range found {
		if !slices.Contains(known, name) {
			return fmt.Errorf("the database in the archive contains an unknown trigger or view %q", name)
		}
	}

	for table, wanted := range destinationColumns {
		columns, err := tableColumns(staged, table)
		if err != nil {
			return err
		}
		for _, column := range wanted {
			if !slices.Contains(columns, column) {
				continue // an older backup; migrations add it with its default
			}
			var value any
			// Table and column names come from the fixed list above.
			if err := h.db.Get(&value, `SELECT `+column+` FROM `+table+` WHERE id = 1`); err != nil {
				return err
			}
			if _, err := staged.Exec(`UPDATE `+table+` SET `+column+` = ? WHERE id = 1`, value); err != nil {
				return err
			}
		}
	}
	// The restored data has not been backed up from here yet.
	if columns, err := tableColumns(staged, "backup_settings"); err == nil && slices.Contains(columns, "last_data_hash") {
		if _, err := staged.Exec(`UPDATE backup_settings SET last_data_hash = '', last_images_hash = ''`); err != nil {
			return err
		}
	}
	return staged.Close()
}

func (h *BackupHandler) restoreDatabase(f *zip.File) error {
	staged := h.dbPath + ".restore"
	defer func() {
		for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
			os.Remove(staged + suffix)
		}
	}()
	if _, err := extractZipFile(f, staged, maxRestoreDatabase); err != nil {
		return fmt.Errorf("failed to restore database: %w", err)
	}
	if err := h.prepareDatabase(staged); err != nil {
		return err
	}
	// The running database is in WAL mode. A stale -wal/-shm pair left beside
	// the new file would be replayed over it on the next open, silently
	// reverting the restore.
	for _, suffix := range []string{"-wal", "-shm"} {
		if err := os.Remove(h.dbPath + suffix); err != nil && !os.IsNotExist(err) {
			return fmt.Errorf("failed to restore database: %w", err)
		}
	}
	if err := os.Rename(staged, h.dbPath); err != nil {
		return fmt.Errorf("failed to restore database: %w", err)
	}
	return nil
}

// restoreOne extracts a single uploaded archive, returning how many databases
// (0 or 1) and images it restored.
func (h *BackupHandler) restoreOne(fh *multipart.FileHeader) (dbCount, imageCount int, err error) {
	src, err := fh.Open()
	if err != nil {
		return 0, 0, errors.New("failed to open upload")
	}
	defer src.Close()

	reader, err := zip.NewReader(src, fh.Size)
	if err != nil {
		return 0, 0, errors.New("invalid zip file")
	}
	if len(reader.File) > maxRestoreEntries {
		return 0, 0, errors.New("the archive has too many entries")
	}

	var total int64
	for _, f := range reader.File {
		switch {
		case f.Name == "homevault.db":
			if dbCount > 0 {
				return dbCount, imageCount, errors.New("the archive holds more than one database")
			}
			if err := h.restoreDatabase(f); err != nil {
				return dbCount, imageCount, err
			}
			dbCount++

		case strings.HasPrefix(f.Name, "images/") && f.Mode().IsRegular():
			rel := strings.TrimPrefix(f.Name, "images/")
			if !restorableImage(rel) {
				log.Warn().Str("entry", f.Name).Msg("Skipping zip entry that is not a photo or document")
				continue
			}
			n, err := extractZipFile(f, filepath.Join(h.imagesPath, filepath.FromSlash(rel)), min(maxRestoreFile, maxRestoreTotal-total))
			total += n
			if total >= maxRestoreTotal {
				return dbCount, imageCount, errors.New("the archive unpacks to too much data")
			}
			if err != nil {
				log.Error().Err(err).Str("file", f.Name).Msg("Failed to extract image")
				continue
			}
			imageCount++
		}
	}

	if imageCount > 0 && dbCount == 0 {
		logExecError(h.db.Exec(`UPDATE backup_settings SET last_data_hash = '', last_images_hash = '' WHERE id = 1`))
	}
	return dbCount, imageCount, nil
}
