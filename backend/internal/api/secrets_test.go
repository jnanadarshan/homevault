package api

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jnanadarshan/homevault/backend/internal/db"
	"github.com/jnanadarshan/homevault/backend/internal/secrets"
)

// decrypt reads a stored secret with the server's key.
func (s *testServer) decrypt(name, value string) string {
	s.t.Helper()
	box, err := secrets.Open("", s.root)
	if err != nil {
		s.t.Fatal(err)
	}
	if value != "" && !secrets.IsEncrypted(value) {
		s.t.Fatalf("%s is stored in clear text", name)
	}
	plain, err := box.Decrypt(name, value)
	if err != nil {
		s.t.Fatal(err)
	}
	return plain
}

func stored(t *testing.T, s *testServer) (nfs, s3 string) {
	t.Helper()
	if err := s.db.Get(&nfs, `SELECT nfs_password FROM backup_settings WHERE id = 1`); err != nil {
		t.Fatal(err)
	}
	if err := s.db.Get(&s3, `SELECT secret_key FROM s3_settings WHERE id = 1`); err != nil {
		t.Fatal(err)
	}
	return nfs, s3
}

// onDisk returns the bytes of the database and its write-ahead log.
func onDisk(t *testing.T, root string) []byte {
	t.Helper()
	var all []byte
	for _, suffix := range []string{"", "-wal"} {
		data, err := os.ReadFile(filepath.Join(root, "db", "homevault.db"+suffix))
		if err != nil && !os.IsNotExist(err) {
			t.Fatal(err)
		}
		all = append(all, data...)
	}
	return all
}

func TestSecretsAreEncryptedAtRest(t *testing.T) {
	root := t.TempDir()
	s := newTestServerAt(t, root)
	const nas, s3 = "nas-pass-5f1c9e", "s3-secret-8ab03d"
	s.do("PUT", "/api/v1/backups/settings", `{"external_ip":"nas","nfs_username":"u","nfs_password":"`+nas+`"}`, "", 200)
	s.do("PUT", "/api/v1/backups/s3", `{"bucket":"bucket","access_key":"a","secret_key":"`+s3+`"}`, "", 200)

	a, b := stored(t, s)
	if !secrets.IsEncrypted(a) || !secrets.IsEncrypted(b) {
		t.Fatalf("stored in clear text: %q %q", a, b)
	}
	if data := onDisk(t, root); bytes.Contains(data, []byte(nas)) || bytes.Contains(data, []byte(s3)) {
		t.Fatal("a secret is readable in the database files")
	}
	// Saving other settings keeps them.
	s.do("PUT", "/api/v1/backups/settings", `{"max_backups":3}`, "", 200)
	s.do("PUT", "/api/v1/backups/s3", `{"bucket":"bucket","access_key":"b"}`, "", 200)
	a, b = stored(t, s)
	if got := s.decrypt("backup_settings.nfs_password", a); got != nas {
		t.Fatalf("NAS password = %q", got)
	}
	if got := s.decrypt("s3_settings.secret_key", b); got != s3 {
		t.Fatalf("S3 secret = %q", got)
	}
}

func TestPlaintextSecretsAreConverted(t *testing.T) {
	root := t.TempDir()
	const nas, s3 = "old-nas-pass-77d2", "old-s3-secret-19be"
	// A database as an earlier version left it.
	database, err := db.Open(filepath.Join(root, "db", "homevault.db"))
	if err != nil {
		t.Fatal(err)
	}
	database.MustExec(`UPDATE backup_settings SET nfs_password = ?`, nas)
	database.MustExec(`UPDATE s3_settings SET secret_key = ?`, s3)
	database.Close()

	s := newTestServerAt(t, root)
	a, b := stored(t, s)
	if !secrets.IsEncrypted(a) || !secrets.IsEncrypted(b) {
		t.Fatalf("not converted: %q %q", a, b)
	}
	if data := onDisk(t, root); bytes.Contains(data, []byte(nas)) || bytes.Contains(data, []byte(s3)) {
		t.Fatal("the old clear text is still in the database files")
	}
}

func TestLostKeyDoesNotDestroySecrets(t *testing.T) {
	root := t.TempDir()
	s := newTestServerAt(t, root)
	s.do("PUT", "/api/v1/backups/settings", `{"external_ip":"nas","nfs_password":"first"}`, "", 200)
	s.do("PUT", "/api/v1/backups/s3", `{"bucket":"bucket","access_key":"a","secret_key":"first"}`, "", 200)
	a, b := stored(t, s)

	if err := os.Remove(filepath.Join(root, "config", "secret.key")); err != nil {
		t.Fatal(err)
	}
	s = newTestServerAt(t, root) // creates another key
	for _, path := range []string{"/api/v1/backups/settings", "/api/v1/backups/s3"} {
		if body := string(s.do("GET", path, "", "", 200)); strings.Contains(body, "enc:v1:") || strings.Contains(body, `_set":true`) {
			t.Fatalf("%s: %s", path, body)
		}
	}
	// Saving other settings leaves the unreadable values for the old key.
	s.do("PUT", "/api/v1/backups/settings", `{"max_backups":3}`, "", 200)
	s.do("PUT", "/api/v1/backups/s3", `{"bucket":"bucket","access_key":"a"}`, "", 200)
	if x, y := stored(t, s); x != a || y != b {
		t.Fatal("an unreadable secret was overwritten")
	}
	// They go when the host they belong to changes, or when replaced.
	s.do("PUT", "/api/v1/backups/settings", `{"external_ip":"other"}`, "", 200)
	s.do("PUT", "/api/v1/backups/s3", `{"bucket":"bucket","access_key":"a","secret_key":"second"}`, "", 200)
	if x, y := stored(t, s); x != "" || y == b || !secrets.IsEncrypted(y) {
		t.Fatalf("after replacing: %q %q", x, y)
	}
}
