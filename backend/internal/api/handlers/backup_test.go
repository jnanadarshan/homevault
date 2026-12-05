package handlers

import (
	"archive/zip"
	"bytes"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/db"
)

func TestBackupSplitAndChangeDetection(t *testing.T) {
	root := t.TempDir()
	dbPath := filepath.Join(root, "db", "homevault.db")
	imagesPath := filepath.Join(root, "images")
	backupPath := filepath.Join(root, "backups")
	os.MkdirAll(imagesPath, 0755)
	os.MkdirAll(backupPath, 0755)

	database, err := db.Open(dbPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	// WAL must actually be on now.
	var mode string
	if err := database.Get(&mode, "PRAGMA journal_mode"); err != nil || mode != "wal" {
		t.Fatalf("journal_mode = %q (err %v), want wal", mode, err)
	}
	var fk int
	database.Get(&fk, "PRAGMA foreign_keys")
	if fk != 1 {
		t.Fatalf("foreign_keys = %d, want 1", fk)
	}

	h := &BackupHandler{
		db: database, dbPath: dbPath, imagesPath: imagesPath,
		backupPath: backupPath, fallbackBackupPath: backupPath,
		stopChan: make(chan struct{}),
	}

	os.WriteFile(filepath.Join(imagesPath, "a.png"), []byte("image-a"), 0644)

	// ── Run 1: both artifacts written ───────────────────────────────────────
	r1, err := h.createBackup(false)
	if err != nil {
		t.Fatalf("backup 1: %v", err)
	}
	if r1.DataFile == "" || r1.ImagesFile == "" {
		t.Fatalf("run 1 should write both, got %+v", r1)
	}
	assertZipHas(t, filepath.Join(backupPath, r1.DataFile), "homevault.db", "data.json")
	assertZipHas(t, filepath.Join(backupPath, r1.ImagesFile), "images/a.png")

	// ── Run 2: nothing changed → nothing written ────────────────────────────
	time.Sleep(1100 * time.Millisecond) // distinct timestamp in filenames
	r2, err := h.createBackup(false)
	if err != nil {
		t.Fatalf("backup 2: %v", err)
	}
	if r2.DataFile != "" || r2.ImagesFile != "" {
		t.Fatalf("run 2 should write nothing, got %+v", r2)
	}

	// ── Run 3: DB changed, images did not → data only ───────────────────────
	if _, err := database.Exec(`INSERT INTO floors (name, level) VALUES ('Ground', 0)`); err != nil {
		t.Fatalf("insert: %v", err)
	}
	time.Sleep(1100 * time.Millisecond)
	r3, err := h.createBackup(false)
	if err != nil {
		t.Fatalf("backup 3: %v", err)
	}
	if r3.DataFile == "" {
		t.Fatal("run 3 should write the data artifact")
	}
	if r3.ImagesFile != "" {
		t.Fatalf("run 3 must NOT rewrite images, got %q", r3.ImagesFile)
	}

	// ── Run 4: image added → images written too ─────────────────────────────
	os.WriteFile(filepath.Join(imagesPath, "b.png"), []byte("image-b"), 0644)
	time.Sleep(1100 * time.Millisecond)
	r4, err := h.createBackup(false)
	if err != nil {
		t.Fatalf("backup 4: %v", err)
	}
	if r4.ImagesFile == "" {
		t.Fatal("run 4 should write the images artifact")
	}
	assertZipHas(t, filepath.Join(backupPath, r4.ImagesFile), "images/a.png", "images/b.png")

	// ── Retention is per-kind ───────────────────────────────────────────────
	h.enforceRetention(1)
	kinds := map[string]int{}
	entries, _ := os.ReadDir(backupPath)
	for _, e := range entries {
		if k := backupKind(e.Name()); k != "" {
			kinds[k]++
		}
	}
	if kinds[kindData] != 1 || kinds[kindImages] != 1 {
		t.Fatalf("retention should keep 1 of each kind, got %v", kinds)
	}
}

func assertZipHas(t *testing.T, path string, want ...string) {
	t.Helper()
	r, err := zip.OpenReader(path)
	if err != nil {
		t.Fatalf("open %s: %v", path, err)
	}
	defer r.Close()
	have := map[string]bool{}
	for _, f := range r.File {
		have[f.Name] = true
	}
	for _, w := range want {
		if !have[w] {
			t.Errorf("%s: missing entry %q (has %v)", filepath.Base(path), w, have)
		}
	}
}

func TestRestoreAcceptsSplitAndLegacyArchives(t *testing.T) {
	root := t.TempDir()
	dbPath := filepath.Join(root, "db", "homevault.db")
	imagesPath := filepath.Join(root, "images")
	backupPath := filepath.Join(root, "backups")
	os.MkdirAll(imagesPath, 0755)
	os.MkdirAll(backupPath, 0755)

	database, err := db.Open(dbPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	h := &BackupHandler{
		db: database, dbPath: dbPath, imagesPath: imagesPath,
		backupPath: backupPath, fallbackBackupPath: backupPath,
		stopChan: make(chan struct{}),
	}

	os.WriteFile(filepath.Join(imagesPath, "a.png"), []byte("image-a"), 0644)
	database.Exec(`INSERT INTO floors (name, level) VALUES ('Ground', 0)`)

	r, err := h.createBackup(true)
	if err != nil {
		t.Fatalf("backup: %v", err)
	}

	// A stale WAL must not survive a database restore, or SQLite replays it
	// over the restored file and silently undoes the restore.
	os.WriteFile(dbPath+"-wal", []byte("stale"), 0644)

	// Restore both archives at once, the way a full restore is performed.
	res := postRestore(t, h,
		filepath.Join(backupPath, r.DataFile),
		filepath.Join(backupPath, r.ImagesFile),
	)
	if res.Code != 200 {
		t.Fatalf("restore status %d: %s", res.Code, res.Body.String())
	}
	if _, err := os.Stat(dbPath + "-wal"); !os.IsNotExist(err) {
		t.Error("stale -wal file was not removed after database restore")
	}

	// Each archive must also restore on its own.
	if res := postRestore(t, h, filepath.Join(backupPath, r.DataFile)); res.Code != 200 {
		t.Errorf("data-only restore failed: %s", res.Body.String())
	}
	if res := postRestore(t, h, filepath.Join(backupPath, r.ImagesFile)); res.Code != 200 {
		t.Errorf("images-only restore failed: %s", res.Body.String())
	}

	// A legacy single-file backup (database + images together) still works.
	legacy := filepath.Join(backupPath, "homevault-backup-20200101-000000.zip")
	buildLegacyZip(t, legacy, dbPath)
	if res := postRestore(t, h, legacy); res.Code != 200 {
		t.Errorf("legacy restore failed: %s", res.Body.String())
	}

	// An archive containing neither is rejected rather than silently accepted.
	empty := filepath.Join(backupPath, "homevault-data-19990101-000000.zip")
	f, _ := os.Create(empty)
	zip.NewWriter(f).Close()
	f.Close()
	if res := postRestore(t, h, empty); res.Code != 400 {
		t.Errorf("empty archive should be rejected, got %d", res.Code)
	}
}

func postRestore(t *testing.T, h *BackupHandler, paths ...string) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	for _, p := range paths {
		fw, err := mw.CreateFormFile("backup", filepath.Base(p))
		if err != nil {
			t.Fatal(err)
		}
		src, err := os.Open(p)
		if err != nil {
			t.Fatal(err)
		}
		io.Copy(fw, src)
		src.Close()
	}
	mw.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/v1/backups/restore", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rec := httptest.NewRecorder()
	h.Restore(echo.New().NewContext(req, rec))
	return rec
}

func buildLegacyZip(t *testing.T, dest, dbPath string) {
	t.Helper()
	f, err := os.Create(dest)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	w := zip.NewWriter(f)
	defer w.Close()

	dbw, _ := w.Create("homevault.db")
	src, _ := os.Open(dbPath)
	io.Copy(dbw, src)
	src.Close()

	imgw, _ := w.Create("images/legacy.png")
	imgw.Write([]byte("legacy-image"))
}

// TestOnChangeSchedulerIsQuietWhenNothingChanges is the headline behaviour: on a
// day with no edits, the scheduler must not write anything to the SSD at all.
func TestOnChangeSchedulerIsQuietWhenNothingChanges(t *testing.T) {
	root := t.TempDir()
	dbPath := filepath.Join(root, "db", "homevault.db")
	imagesPath := filepath.Join(root, "images")
	backupPath := filepath.Join(root, "backups")
	os.MkdirAll(imagesPath, 0755)
	os.MkdirAll(backupPath, 0755)

	database, err := db.Open(dbPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	h := &BackupHandler{
		db: database, dbPath: dbPath, imagesPath: imagesPath,
		backupPath: backupPath, fallbackBackupPath: backupPath,
		stopChan: make(chan struct{}),
	}

	// Enable a daily schedule in on-change mode.
	if _, err := database.Exec(`UPDATE backup_settings SET schedule_enabled = 1,
		backup_mode = 'onchange', schedule_interval = 'daily' WHERE id = 1`); err != nil {
		t.Fatal(err)
	}

	countZips := func() int {
		entries, _ := os.ReadDir(backupPath)
		n := 0
		for _, e := range entries {
			if backupKind(e.Name()) != "" {
				n++
			}
		}
		return n
	}

	// First tick: no backup exists yet, so one is created.
	h.checkScheduledBackup()
	afterFirst := countZips()
	if afterFirst == 0 {
		t.Fatal("first tick should create the initial backup")
	}

	// Subsequent quiet ticks must not write anything. The schedule-due check
	// is forced by rewinding last_schedule_check_at directly, isolating
	// change detection itself.
	for i := 0; i < 5; i++ {
		past := time.Now().Add(-24 * time.Hour).Format(time.RFC3339)
		database.Exec(`UPDATE backup_settings SET last_schedule_check_at = ? WHERE id = 1`, past)
		h.checkScheduledBackup()
	}
	if got := countZips(); got != afterFirst {
		t.Errorf("quiet ticks wrote %d new archive(s); expected zero writes when nothing changed", got-afterFirst)
	}

	// A real edit must produce a data backup — but must not rewrite images.
	// The sleep pushes the backup filename (second-resolution timestamp) past
	// the initial backup's, so the new archive doesn't overwrite it in place.
	beforeEdit := countZips()
	time.Sleep(1100 * time.Millisecond)
	database.Exec(`INSERT INTO floors (name, level) VALUES ('Attic', 3)`)
	past := time.Now().Add(-24 * time.Hour).Format(time.RFC3339)
	database.Exec(`UPDATE backup_settings SET last_schedule_check_at = ? WHERE id = 1`, past)
	h.checkScheduledBackup()
	if countZips() != beforeEdit+1 {
		t.Errorf("an edit should produce exactly one new archive (data only), got %d new", countZips()-beforeEdit)
	}
}
