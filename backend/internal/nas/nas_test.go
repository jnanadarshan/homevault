package nas

import (
	"context"
	"net"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestTargetValidation(t *testing.T) {
	good := []Target{
		{Type: TypeSMB, Host: "192.168.1.20", Share: "backups/homevault"},
		{Type: TypeSMB, Host: "nas.local", Share: "/Home Backups$", Username: `WORKGROUP\me`, Password: "a,b=c d"},
		{Type: TypeNFS, Host: "my_nas", Share: "/volume1/backup"},
	}
	for _, target := range good {
		if err := target.Validate(); err != nil {
			t.Errorf("%+v refused: %v", target, err)
		}
	}
	base := good[0]
	bad := map[string]func(*Target){
		"option as host":    func(t *Target) { t.Host = "-f" },
		"host with option":  func(t *Target) { t.Host = "nas,exec" },
		"host with path":    func(t *Target) { t.Host = "nas/x" },
		"loopback":          func(t *Target) { t.Host = "127.0.0.1" },
		"localhost":         func(t *Target) { t.Host = "LocalHost" },
		"metadata":          func(t *Target) { t.Host = "169.254.169.254" },
		"extra option":      func(t *Target) { t.Share = "share,exec,suid" },
		"parent":            func(t *Target) { t.Share = "a/../b" },
		"empty share":       func(t *Target) { t.Share = "/" },
		"newline in share":  func(t *Target) { t.Share = "a\nb" },
		"credential inject": func(t *Target) { t.Password = "x\ndomain=y" },
		"unknown type":      func(t *Target) { t.Type = "overlay" },
	}
	for name, change := range bad {
		target := base
		change(&target)
		if target.Validate() == nil {
			t.Errorf("%s accepted: %+v", name, target)
		}
	}
	if _, err := Resolve(context.Background(), "127.1.2.3"); err == nil {
		t.Error("resolved a loopback address")
	}
}

func TestMountCommandIsHardened(t *testing.T) {
	for _, target := range []Target{
		{Type: TypeSMB, Host: "nas", Share: "backup", Username: "me", Password: "hunter2"},
		{Type: TypeNFS, Host: "nas", Share: "/export"},
	} {
		_, args, err := mountCommand(target, net.ParseIP("192.168.1.20"), "/mp", "/cred")
		if err != nil {
			t.Fatal(err)
		}
		line := strings.Join(args, " ")
		for _, want := range []string{"nosuid", "nodev", "noexec", "192.168.1.20", "/mp"} {
			if !strings.Contains(line, want) {
				t.Errorf("%s mount lacks %s: %s", target.Type, want, line)
			}
		}
		if strings.Contains(line, "hunter2") {
			t.Error("the password is on the command line")
		}
	}
}

func TestOpenArchive(t *testing.T) {
	dir := t.TempDir()
	h := &helper{cfg: HelperConfig{BackupDirs: []string{dir}}}
	const name = "homevault-data-20260101-000000.zip"
	secret := filepath.Join(t.TempDir(), "secret")
	os.WriteFile(secret, []byte("secret"), 0o600)

	for _, bad := range []string{"../etc/shadow", "/etc/shadow", "homevault-data-x.zip", name + "/.."} {
		if _, err := h.openArchive(bad); err == nil {
			t.Errorf("opened %q", bad)
		}
	}
	if err := os.Symlink(secret, filepath.Join(dir, name)); err != nil {
		t.Fatal(err)
	}
	if _, err := h.openArchive(name); err == nil {
		t.Error("followed a symbolic link")
	}
	os.Remove(filepath.Join(dir, name))
	if err := syscall.Mkfifo(filepath.Join(dir, name), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := h.openArchive(name); err == nil {
		t.Error("opened a pipe")
	}
}

func TestWriteFileReplacesLinks(t *testing.T) {
	share := t.TempDir()
	victim := filepath.Join(t.TempDir(), "victim")
	os.WriteFile(victim, []byte("original"), 0o600)
	if err := os.Symlink(victim, filepath.Join(share, "a.zip")); err != nil {
		t.Fatal(err)
	}
	if err := WriteFile(share, "a.zip", strings.NewReader("backup")); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(victim); string(got) != "original" {
		t.Fatalf("wrote through the link: %q", got)
	}
	if got, _ := os.ReadFile(filepath.Join(share, "a.zip")); string(got) != "backup" {
		t.Fatalf("copy = %q", got)
	}
}

func TestHelperProtocol(t *testing.T) {
	root := t.TempDir()
	socket := filepath.Join(root, "s")
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		done <- Serve(ctx, HelperConfig{Socket: socket, SocketGID: os.Getgid(), WorkDir: filepath.Join(root, "work")})
	}()
	client := &Client{Socket: socket}
	for i := 0; i < 200 && !client.Available(); i++ {
		time.Sleep(10 * time.Millisecond)
	}
	// Checked by the helper itself, whatever the caller did.
	err := client.Test(context.Background(), Target{Type: TypeSMB, Host: "nas", Share: "a,exec"})
	if err == nil || !strings.Contains(err.Error(), "share path") {
		t.Errorf("injected option: %v", err)
	}
	err = client.Copy(context.Background(), Target{Type: TypeSMB, Host: "192.168.1.20", Share: "a"}, "../../etc/shadow")
	if err == nil || !strings.Contains(err.Error(), "backup file name") {
		t.Errorf("arbitrary source: %v", err)
	}
	if info, err := os.Stat(socket); err != nil || info.Mode().Perm() != 0o660 {
		t.Errorf("socket mode: %v %v", info.Mode(), err)
	}
	cancel()
	if err := <-done; err != nil {
		t.Error(err)
	}
	if (*Client)(nil).Available() || (&Client{}).Available() {
		t.Error("a client without a socket reports a helper")
	}
}
