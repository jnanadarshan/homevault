package secrets

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestBox(t *testing.T) {
	root := t.TempDir()
	box, err := Open("", root)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, "config", "secret.key")
	if info, err := os.Stat(path); err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("key file: %v %v", info, err)
	}
	a, err := box.Encrypt("a", "hunter2")
	if err != nil || !IsEncrypted(a) || strings.Contains(a, "hunter2") {
		t.Fatalf("encrypt: %q %v", a, err)
	}
	if b, _ := box.Encrypt("a", "hunter2"); a == b {
		t.Error("the same value encrypts the same way twice")
	}
	// The key is kept, so a restart can read what it wrote.
	again, err := Open("", root)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := again.Decrypt("a", a); err != nil || got != "hunter2" {
		t.Fatalf("decrypt: %q %v", got, err)
	}
	other, _ := Open("", t.TempDir())
	for name, read := range map[string]func() (string, error){
		"another key":  func() (string, error) { return other.Decrypt("a", a) },
		"another name": func() (string, error) { return box.Decrypt("b", a) },
		"tampered":     func() (string, error) { return box.Decrypt("a", a[:len(a)-4]+"AAA=") },
		"no key":       func() (string, error) { return (*Box)(nil).Decrypt("a", a) },
	} {
		if got, err := read(); err == nil {
			t.Errorf("%s: read %q", name, got)
		}
	}
	if _, err := (*Box)(nil).Encrypt("a", "x"); err == nil {
		t.Error("encrypted without a key")
	}
}

func TestOpenRefusesBadKeys(t *testing.T) {
	root := t.TempDir()
	if _, err := Open(filepath.Join(root, "missing"), root); err == nil {
		t.Error("a named key file must exist")
	}
	short := filepath.Join(root, "short")
	os.WriteFile(short, []byte(base64.StdEncoding.EncodeToString([]byte("short"))), 0o600)
	if _, err := Open(short, root); err == nil {
		t.Error("accepted a short key")
	}
	// A damaged default key is reported, never silently replaced.
	os.MkdirAll(filepath.Join(root, "config"), 0o750)
	damaged := filepath.Join(root, "config", "secret.key")
	os.WriteFile(damaged, nil, 0o600)
	if _, err := Open("", root); err == nil {
		t.Error("accepted an empty key")
	}
	if data, _ := os.ReadFile(damaged); len(data) != 0 {
		t.Error("replaced the damaged key")
	}
}
