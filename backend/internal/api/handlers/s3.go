package handlers

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
	"github.com/minio/minio-go/v7/pkg/s3utils"
	"github.com/rs/zerolog/log"
)

const (
	defaultS3Endpoint = "https://s3.amazonaws.com"
	// s3PartSize and a single upload thread keep memory use low on a Pi.
	s3PartSize = 16 << 20
	// s3RetryAfter is how long a failed sync waits before it is tried again.
	s3RetryAfter  = time.Hour
	s3SyncTimeout = 6 * time.Hour
)

// archiveName matches the files HomeVault writes. Nothing else in a bucket is
// ever listed for retention or deleted.
var archiveName = regexp.MustCompile(`^(` + prefixData + `|` + prefixImages + `|` + prefixFull + `)\d{8}-\d{6}\.zip$`)

// S3Settings describes an S3-compatible destination (AWS S3, Backblaze B2,
// Cloudflare R2, MinIO, …) and how the last sync to it went.
type S3Settings struct {
	Enabled   bool   `json:"enabled" db:"enabled"`
	Endpoint  string `json:"endpoint" db:"endpoint"`
	Region    string `json:"region" db:"region"`
	Bucket    string `json:"bucket" db:"bucket"`
	Prefix    string `json:"prefix" db:"prefix"`
	AccessKey string `json:"access_key" db:"access_key"`
	// SecretKey is write-only: it is accepted by the API but never returned.
	SecretKey     string  `json:"secret_key,omitempty" db:"secret_key"`
	SecretKeySet  bool    `json:"secret_key_set" db:"-"`
	LastAttemptAt *string `json:"last_attempt_at" db:"last_attempt_at"`
	LastSuccessAt *string `json:"last_success_at" db:"last_success_at"`
	LastError     string  `json:"last_error" db:"last_error"`
	Syncing       bool    `json:"syncing" db:"-"`
	// unreadableSecretKey is the stored form of a key that cannot be decrypted.
	unreadableSecretKey string
}

// normalize tidies user input and rejects values that cannot work.
func (s *S3Settings) normalize() error {
	s.Region = strings.TrimSpace(s.Region)
	s.Bucket = strings.TrimSpace(s.Bucket)
	s.AccessKey = strings.TrimSpace(s.AccessKey)
	if s.Prefix = strings.Trim(strings.TrimSpace(s.Prefix), "/"); s.Prefix != "" {
		s.Prefix += "/"
	}
	endpoint := strings.TrimSpace(s.Endpoint)
	if endpoint != "" {
		if !strings.Contains(endpoint, "://") {
			endpoint = "https://" + endpoint
		}
		u, err := url.Parse(endpoint)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" ||
			strings.Trim(u.Path, "/") != "" || u.User != nil || u.RawQuery != "" {
			return errors.New("endpoint must be a host such as s3.eu-central-1.amazonaws.com or http://nas:9000")
		}
		endpoint = u.Scheme + "://" + u.Host
	}
	s.Endpoint = endpoint
	if s.Bucket != "" {
		if err := s3utils.CheckValidBucketName(s.Bucket); err != nil {
			return fmt.Errorf("invalid bucket name: %w", err)
		}
	}
	return nil
}

func (s S3Settings) complete() error {
	if s.Bucket == "" || s.AccessKey == "" || s.SecretKey == "" {
		return errors.New("bucket, access key and secret key are required")
	}
	return nil
}

func (s S3Settings) client() (*minio.Client, error) {
	endpoint := s.Endpoint
	if endpoint == "" {
		endpoint = defaultS3Endpoint
	}
	u, err := url.Parse(endpoint)
	if err != nil {
		return nil, err
	}
	transport, err := minio.DefaultTransport(u.Scheme == "https")
	if err != nil {
		return nil, err
	}
	dialer := &net.Dialer{Timeout: 30 * time.Second, Control: refuseLinkLocal}
	transport.DialContext = dialer.DialContext
	return minio.New(u.Host, &minio.Options{
		Transport: transport,
		Creds:     credentials.NewStaticV4(s.AccessKey, s.SecretKey, ""),
		Secure:    u.Scheme == "https",
		Region:    s.Region,
	})
}

// refuseLinkLocal blocks cloud metadata services. Private addresses stay
// allowed, since the destination is often a NAS.
func refuseLinkLocal(_, address string, _ syscall.RawConn) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return err
	}
	if ip := net.ParseIP(host); ip == nil || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() {
		return errBlockedHost
	}
	return nil
}

func (h *BackupHandler) getS3Settings() (S3Settings, error) {
	var s S3Settings
	err := h.db.Get(&s, `SELECT enabled, endpoint, region, bucket, prefix, access_key, secret_key,
		last_attempt_at, last_success_at, last_error FROM s3_settings WHERE id = 1`)
	if err == nil {
		s.SecretKey, s.unreadableSecretKey = h.openSecret(s3SecretName, s.SecretKey)
	}
	return s, err
}

func (h *BackupHandler) redactedS3(s S3Settings) S3Settings {
	s.SecretKeySet = s.SecretKey != ""
	s.SecretKey = ""
	s.Syncing = h.s3Syncing.Load()
	return s
}

// requestedS3Settings reads settings from a request. An empty secret keeps the
// saved one, but only for the same endpoint: otherwise the saved credential
// could be pointed at somebody else's server.
func (h *BackupHandler) requestedS3Settings(c echo.Context) (S3Settings, error) {
	var req struct {
		S3Settings
		ClearSecretKey bool `json:"clear_secret_key"`
	}
	if err := c.Bind(&req); err != nil {
		return S3Settings{}, echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}
	s := req.S3Settings
	if err := s.normalize(); err != nil {
		return s, echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	current, err := h.getS3Settings()
	if err != nil {
		return s, echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if s.SecretKey == "" && s.Endpoint == current.Endpoint && !req.ClearSecretKey {
		s.SecretKey, s.unreadableSecretKey = current.SecretKey, current.unreadableSecretKey
	}
	return s, nil
}

// GetS3 returns the S3 settings and sync status. GET /backups/s3
func (h *BackupHandler) GetS3(c echo.Context) error {
	s, err := h.getS3Settings()
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, h.redactedS3(s))
}

// UpdateS3 saves the S3 settings and, when enabled, starts a sync.
// PUT /backups/s3
func (h *BackupHandler) UpdateS3(c echo.Context) error {
	s, err := h.requestedS3Settings(c)
	if err != nil {
		return err
	}
	if s.Enabled {
		if err := s.complete(); err != nil {
			return echo.NewHTTPError(http.StatusBadRequest, err.Error())
		}
	}
	storedKey, err := h.sealSecret(s3SecretName, s.SecretKey, s.unreadableSecretKey)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	// The recorded status belongs to the old settings, so it is cleared.
	if _, err := h.db.Exec(`UPDATE s3_settings SET enabled = ?, endpoint = ?, region = ?, bucket = ?, prefix = ?,
		access_key = ?, secret_key = ?, last_attempt_at = NULL, last_success_at = NULL, last_error = '' WHERE id = 1`,
		s.Enabled, s.Endpoint, s.Region, s.Bucket, s.Prefix, s.AccessKey, storedKey); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if s.Enabled {
		h.requestS3Sync()
	}
	s.LastAttemptAt, s.LastSuccessAt, s.LastError = nil, nil, ""
	return c.JSON(http.StatusOK, h.redactedS3(s))
}

// TestS3 checks that the given settings can list, write and delete.
// POST /backups/s3/test
func (h *BackupHandler) TestS3(c echo.Context) error {
	s, err := h.requestedS3Settings(c)
	if err != nil {
		return err
	}
	if err := s.complete(); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	ctx, cancel := context.WithTimeout(c.Request().Context(), 30*time.Second)
	defer cancel()
	if err := testS3(ctx, s); err != nil {
		return echo.NewHTTPError(http.StatusBadGateway, err.Error())
	}
	return c.JSON(http.StatusOK, map[string]string{"status": "ok"})
}

func testS3(ctx context.Context, s S3Settings) error {
	client, err := s.client()
	if err != nil {
		return err
	}
	if _, err := listArchives(ctx, client, s); err != nil {
		return fmt.Errorf("cannot list the bucket: %w", err)
	}
	key := fmt.Sprintf("%s.homevault-test-%d", s.Prefix, time.Now().UnixNano())
	body := []byte("homevault connection test")
	if _, err := client.PutObject(ctx, s.Bucket, key, bytes.NewReader(body), int64(len(body)), minio.PutObjectOptions{}); err != nil {
		return fmt.Errorf("cannot write to the bucket: %w", err)
	}
	if err := client.RemoveObject(ctx, s.Bucket, key, minio.RemoveObjectOptions{}); err != nil {
		return fmt.Errorf("cannot delete from the bucket: %w", err)
	}
	return nil
}

// SyncS3 starts a sync in the background; its outcome shows in the status.
// POST /backups/s3/sync
func (h *BackupHandler) SyncS3(c echo.Context) error {
	s, err := h.getS3Settings()
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if !s.Enabled {
		return echo.NewHTTPError(http.StatusBadRequest, "S3 backup is not enabled")
	}
	h.requestS3Sync()
	return c.JSON(http.StatusAccepted, map[string]string{"status": "started"})
}

// requestS3Sync wakes the worker. Requests made during a sync collapse into one
// further run.
func (h *BackupHandler) requestS3Sync() {
	h.s3Syncing.Store(true)
	select {
	case h.s3Wake <- struct{}{}:
	default:
	}
}

func (h *BackupHandler) s3Worker(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-h.s3Wake:
			h.s3Syncing.Store(true)
			h.runS3Sync(ctx)
			h.s3Syncing.Store(len(h.s3Wake) > 0)
		}
	}
}

// retryS3Sync repeats a failed sync, since an unchanged inventory produces no
// new backup that would otherwise trigger one.
func (h *BackupHandler) retryS3Sync() {
	s, err := h.getS3Settings()
	if err == nil && s.Enabled && s.LastError != "" && time.Since(latestTime(s.LastAttemptAt)) >= s3RetryAfter {
		h.requestS3Sync()
	}
}

// runS3Sync syncs if S3 is enabled and records the outcome.
func (h *BackupHandler) runS3Sync(ctx context.Context) {
	s, err := h.getS3Settings()
	if err != nil || !s.Enabled {
		return
	}
	backups, err := h.getSettings()
	if err != nil {
		log.Error().Err(err).Msg("S3 sync: cannot read backup settings")
		return
	}
	ctx, cancel := context.WithTimeout(ctx, s3SyncTimeout)
	defer cancel()
	err = h.syncS3(ctx, s, backups.MaxBackups)
	now := time.Now().Format(time.RFC3339)
	// Matching the destination avoids recording a result against settings that
	// were changed while the sync ran.
	const where = ` WHERE id = 1 AND endpoint = ? AND bucket = ? AND prefix = ?`
	if err != nil {
		log.Error().Err(err).Msg("S3 sync failed")
		logExecError(h.db.Exec(`UPDATE s3_settings SET last_attempt_at = ?, last_error = ?`+where, now, err.Error(), s.Endpoint, s.Bucket, s.Prefix))
		return
	}
	logExecError(h.db.Exec(`UPDATE s3_settings SET last_attempt_at = ?, last_success_at = ?, last_error = ''`+where, now, now, s.Endpoint, s.Bucket, s.Prefix))
}

// syncS3 makes the bucket hold the newest "keep" archives of each kind, taken
// from the local backups and what is already there. Old objects are removed
// only after every upload has succeeded. Losing the local files never empties
// the bucket.
func (h *BackupHandler) syncS3(ctx context.Context, s S3Settings, keep int) error {
	if keep <= 0 {
		keep = 10
	}
	client, err := s.client()
	if err != nil {
		return err
	}
	remote, err := listArchives(ctx, client, s)
	if err != nil {
		return fmt.Errorf("list bucket: %w", err)
	}
	local := h.localArchives()

	byKind := map[string][]string{}
	for name := range local {
		byKind[backupKind(name)] = append(byKind[backupKind(name)], name)
	}
	for name := range remote {
		if _, both := local[name]; !both {
			byKind[backupKind(name)] = append(byKind[backupKind(name)], name)
		}
	}

	var upload, remove []string
	for _, names := range byKind {
		// Names carry their timestamp, so this is newest first.
		slices.Sort(names)
		slices.Reverse(names)
		for i, name := range names {
			file, isLocal := local[name]
			size, isRemote := remote[name]
			switch {
			case i >= keep:
				if isRemote {
					remove = append(remove, name)
				}
			case isLocal && (!isRemote || size != file.size):
				upload = append(upload, name)
			}
		}
	}
	slices.Sort(upload)

	for _, name := range upload {
		_, err := client.FPutObject(ctx, s.Bucket, s.Prefix+name, local[name].path, minio.PutObjectOptions{
			ContentType: "application/zip",
			PartSize:    s3PartSize,
			NumThreads:  1,
		})
		if errors.Is(err, fs.ErrNotExist) {
			continue // removed by local retention in the meantime
		}
		if err != nil {
			return fmt.Errorf("upload %s: %w", name, err)
		}
		log.Info().Str("file", name).Msg("Uploaded backup to S3")
	}
	for _, name := range remove {
		if err := client.RemoveObject(ctx, s.Bucket, s.Prefix+name, minio.RemoveObjectOptions{}); err != nil {
			return fmt.Errorf("remove old %s: %w", name, err)
		}
		log.Info().Str("file", name).Msg("Removed old backup from S3 (retention)")
	}
	return nil
}

// listArchives returns the size of each HomeVault archive directly under the prefix.
func listArchives(ctx context.Context, client *minio.Client, s S3Settings) (map[string]int64, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	found := map[string]int64{}
	for object := range client.ListObjects(ctx, s.Bucket, minio.ListObjectsOptions{Prefix: s.Prefix}) {
		if object.Err != nil {
			return nil, object.Err
		}
		if name := strings.TrimPrefix(object.Key, s.Prefix); archiveName.MatchString(name) {
			found[name] = object.Size
		}
	}
	return found, ctx.Err()
}

type localArchive struct {
	path string
	size int64
}

// localArchives lists finished backups. Taking the lock waits out an archive
// that is still being written.
func (h *BackupHandler) localArchives() map[string]localArchive {
	h.mu.Lock()
	defer h.mu.Unlock()
	found := map[string]localArchive{}
	for _, dir := range []string{h.fallbackBackupPath, h.backupPath} {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, entry := range entries {
			if entry.IsDir() || !archiveName.MatchString(entry.Name()) {
				continue
			}
			if info, err := entry.Info(); err == nil {
				found[entry.Name()] = localArchive{filepath.Join(dir, entry.Name()), info.Size()}
			}
		}
	}
	return found
}
