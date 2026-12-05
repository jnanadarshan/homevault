package api

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"mime/multipart"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jmoiron/sqlx"
)

func TestCrossSiteChangesRefusedWithoutLogin(t *testing.T) {
	s := newTestServer(t)
	evil := map[string]string{"Sec-Fetch-Site": "cross-site"}
	for _, route := range []string{"/api/v1/backups/restore", "/api/v1/seed-data", "/api/v1/backups/run"} {
		if rec := s.send("POST", route, "", evil); rec.Code != 403 {
			t.Errorf("%s from another site = %d", route, rec.Code)
		}
	}
	if rec := s.send("POST", "/api/v1/items", `{"name":"a"}`, map[string]string{"Origin": "http://evil.example"}); rec.Code != 403 {
		t.Errorf("foreign origin = %d", rec.Code)
	}
	s.do("POST", "/api/v1/items", `{"name":"a"}`, "", 201) // scripts send neither header
}

func TestBodyLimit(t *testing.T) {
	s := newTestServer(t)
	s.do("POST", "/api/v1/items", `{"name":"`+strings.Repeat("a", maxJSONBody)+`"}`, "", 413)
}

func TestExternalCannotCopyToNAS(t *testing.T) {
	s := newTestServer(t)
	key, _ := s.newKey(`{"name":"k","scope":"write"}`)
	s.do("POST", "/api/external/v1/backups/homevault-data-20260101-000000.zip/copy-to-nas", "", key, 404)
}

func TestBackupDestinationLimits(t *testing.T) {
	s := newTestServer(t)
	put := func(body string, want int) {
		t.Helper()
		s.do("PUT", "/api/v1/backups/settings", body, "", want)
	}
	put(`{"mount_type":"local","network_path":"/etc"}`, 400)
	put(`{"mount_type":"local","network_path":"/mnt/../etc"}`, 400)
	put(`{"mount_type":"local","network_path":"relative"}`, 400)
	put(fmt.Sprintf(`{"mount_type":"local","network_path":%q}`, filepath.Join(s.root, "db")), 400)
	put(fmt.Sprintf(`{"mount_type":"local","network_path":%q}`, filepath.Join(s.root, "backups", "copies")), 200)
	// A link inside an allowed directory must not lead out of it.
	os.MkdirAll(filepath.Join(s.root, "backups"), 0o755)
	if err := os.Symlink(filepath.Join(s.root, "db"), filepath.Join(s.root, "backups", "link")); err != nil {
		t.Fatal(err)
	}
	put(fmt.Sprintf(`{"mount_type":"local","network_path":%q}`, filepath.Join(s.root, "backups", "link", "x")), 400)
	// No helper in tests: mounting is refused, as are injected options.
	put(`{"mount_type":"smb","external_ip":"192.168.1.20","network_path":"share"}`, 400)
	put(`{"mount_type":"smb","external_ip":"192.168.1.20","network_path":"share,exec"}`, 400)
}

// restore uploads a zip with the given entries.
func (s *testServer) restore(entries map[string][]byte) *httptest.ResponseRecorder {
	s.t.Helper()
	var archive bytes.Buffer
	w := zip.NewWriter(&archive)
	for name, data := range entries {
		f, err := w.Create(name)
		if err != nil {
			s.t.Fatal(err)
		}
		f.Write(data)
	}
	w.Close()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	part, _ := form.CreateFormFile("backup", "b.zip")
	part.Write(archive.Bytes())
	form.Close()
	return s.send("POST", "/api/v1/backups/restore", body.String(), map[string]string{"Content-Type": form.FormDataContentType()})
}

func snapshot(t *testing.T, s *testServer, change ...string) []byte {
	t.Helper()
	path := filepath.Join(t.TempDir(), "copy.db")
	if _, err := s.db.Exec(`VACUUM INTO ?`, path); err != nil {
		t.Fatal(err)
	}
	database, err := sqlx.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range change {
		if _, err := database.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	database.Close()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func TestRestoreTreatsArchiveAsUntrusted(t *testing.T) {
	s := newTestServer(t)
	images := filepath.Join(s.root, "images")

	rec := s.restore(map[string][]byte{
		"images/items/1/a.webp":      []byte("x"),
		"images/items/1/page.html":   []byte("<script>alert(1)</script>"),
		"images/items/1/draw.svg":    []byte("<svg/>"),
		"images/../../escape.webp":   []byte("x"),
		"images/attachments/1/a.pdf": []byte("%PDF-"),
	})
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"images_restored":2`) {
		t.Fatalf("restore: %d %s", rec.Code, rec.Body)
	}
	for _, gone := range []string{filepath.Join(images, "items/1/page.html"), filepath.Join(images, "items/1/draw.svg"), filepath.Join(s.root, "..", "escape.webp")} {
		if _, err := os.Stat(gone); !os.IsNotExist(err) {
			t.Errorf("%s was written", gone)
		}
	}
	// Even a file that got there some other way is not served.
	os.WriteFile(filepath.Join(images, "items/1/page.html"), []byte("<script>"), 0o644)
	if rec := s.send("GET", "/images/items/1/page.html", "", nil); rec.Code != 404 {
		t.Errorf("HTML served: %d", rec.Code)
	}
	if rec := s.send("GET", "/images/items/1/a.webp", "", nil); rec.Code != 200 || !strings.Contains(rec.Header().Get("Content-Security-Policy"), "sandbox") {
		t.Errorf("photo: %d %v", rec.Code, rec.Header())
	}

	if rec := s.restore(map[string][]byte{"homevault.db": []byte("not a database")}); rec.Code != 400 {
		t.Errorf("junk database: %d %s", rec.Code, rec.Body)
	}
	evil := snapshot(t, s, `CREATE TRIGGER planted AFTER INSERT ON tags BEGIN DELETE FROM items; END`)
	if rec := s.restore(map[string][]byte{"homevault.db": evil}); rec.Code != 400 || !strings.Contains(rec.Body.String(), "planted") {
		t.Errorf("planted trigger: %d %s", rec.Code, rec.Body)
	}

	redirected := snapshot(t, s,
		`UPDATE backup_settings SET mount_type = 'smb', external_ip = 'attacker.example', network_path = 'loot', copy_to_nas_on_schedule = 1`,
		`UPDATE s3_settings SET enabled = 1, endpoint = 'https://attacker.example', bucket = 'loot'`)
	if rec := s.restore(map[string][]byte{"homevault.db": redirected}); rec.Code != 200 {
		t.Fatalf("restore database: %d %s", rec.Code, rec.Body)
	}
	restored, err := sqlx.Open("sqlite", filepath.Join(s.root, "db", "homevault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer restored.Close()
	var host, endpoint string
	if err := restored.Get(&host, `SELECT external_ip FROM backup_settings`); err != nil {
		t.Fatal(err)
	}
	if err := restored.Get(&endpoint, `SELECT endpoint FROM s3_settings`); err != nil {
		t.Fatal(err)
	}
	if host != "" || endpoint != "" {
		t.Fatalf("a restored file redirected backups: %q %q", host, endpoint)
	}
}

func TestFilePathsAreServerOwned(t *testing.T) {
	root := t.TempDir()
	s := newTestServerAt(t, root)
	item := newItem(s, `{"name":"a"}`)
	if _, err := s.db.Exec(`INSERT INTO images (id, entity_type, entity_id, filename) VALUES (7, 'item', ?, '../db/homevault.db')`, item); err != nil {
		t.Fatal(err)
	}
	s.do("PUT", "/api/v1/db/tables/images/7", `{"filename":"x"}`, "", 403)
	s.do("PUT", "/api/v1/db/tables/images/7", `{"FileName":"x"}`, "", 403)
	s.do("DELETE", "/api/v1/images/7", "", "", 204)
	if _, err := os.Stat(filepath.Join(root, "db", "homevault.db")); err != nil {
		t.Fatalf("deleting a photo moved the database: %v", err)
	}
}

func TestPictureAttachments(t *testing.T) {
	s := newTestServer(t)
	item := newItem(s, `{"name":"a"}`)
	var picture bytes.Buffer
	png.Encode(&picture, image.NewNRGBA(image.Rect(0, 0, 2, 2)))
	rec := s.upload(fmt.Sprintf("/api/v1/items/%d/attachments", item), "file", "r.png", "", picture.Bytes(), nil)
	var a struct {
		Mime string `json:"mime_type"`
	}
	json.Unmarshal(rec.Body.Bytes(), &a)
	if rec.Code != 201 || a.Mime != "image/png" {
		t.Fatalf("picture attachment: %d %s", rec.Code, rec.Body)
	}
}
