package nas

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/rs/zerolog/log"
)

const (
	mountTimeout = 30 * time.Second
	copyTimeout  = 2 * time.Hour
	maxRequest   = 8 << 10
)

type request struct {
	Target Target `json:"target"`
	File   string `json:"file,omitempty"`
}

type response struct {
	Error string `json:"error,omitempty"`
}

// HelperConfig is fixed when the helper starts; requests cannot change it.
type HelperConfig struct {
	Socket string
	// SocketGID is the group allowed to talk to the helper (the backend's).
	SocketGID int
	// BackupDirs are the only places a file is ever copied from.
	BackupDirs []string
	// WorkDir holds mount points and credential files; root only.
	WorkDir string
}

type helper struct {
	cfg HelperConfig
	mu  sync.Mutex // one mount at a time
}

// Serve runs the helper until ctx is done.
func Serve(ctx context.Context, cfg HelperConfig) error {
	if err := os.MkdirAll(cfg.WorkDir, 0o700); err != nil {
		return fmt.Errorf("create work directory: %w", err)
	}
	if err := os.Chmod(cfg.WorkDir, 0o700); err != nil {
		return err
	}
	if err := os.Remove(cfg.Socket); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("remove old socket: %w", err)
	}
	// No access for anyone else between creating the socket and setting its mode.
	old := syscall.Umask(0o177)
	listener, err := net.Listen("unix", cfg.Socket)
	syscall.Umask(old)
	if err != nil {
		return fmt.Errorf("listen on %s: %w", cfg.Socket, err)
	}
	if err := os.Chown(cfg.Socket, -1, cfg.SocketGID); err != nil {
		return fmt.Errorf("set socket group: %w", err)
	}
	if err := os.Chmod(cfg.Socket, 0o660); err != nil {
		return err
	}

	h := &helper{cfg: cfg}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /test", h.handle(func(ctx context.Context, r request) error { return h.test(ctx, r.Target) }))
	mux.HandleFunc("POST /copy", h.handle(func(ctx context.Context, r request) error { return h.copy(ctx, r.Target, r.File) }))
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		server.Shutdown(shutdown) //nolint:errcheck // exiting either way
	}()
	log.Info().Str("socket", cfg.Socket).Msg("NAS mount helper ready")
	if err := server.Serve(listener); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func (h *helper) handle(do func(context.Context, request) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req request
		var res response
		d := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxRequest))
		d.DisallowUnknownFields()
		err := d.Decode(&req)
		if err == nil {
			err = req.Target.Validate()
		}
		if err == nil {
			h.mu.Lock()
			defer h.mu.Unlock()
			ctx, cancel := context.WithTimeout(r.Context(), copyTimeout)
			defer cancel()
			err = do(ctx, req)
		}
		if err != nil {
			res.Error = err.Error()
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(res) //nolint:errcheck // the caller sees a short read
	}
}

// credentialsFile keeps the password out of the process list.
func (h *helper) credentialsFile(t Target) (string, error) {
	if t.Type != TypeSMB || t.Username == "" {
		return "", nil
	}
	f, err := os.CreateTemp(h.cfg.WorkDir, "cred-*") // mode 0600
	if err != nil {
		return "", err
	}
	_, err = fmt.Fprintf(f, "username=%s\npassword=%s\n", t.Username, t.Password)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		os.Remove(f.Name())
		return "", err
	}
	return f.Name(), nil
}

// withMount mounts the target, runs use on the mount point and unmounts.
func (h *helper) withMount(ctx context.Context, t Target, use func(dir string) error) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	ip, err := Resolve(ctx, t.Host)
	if err != nil {
		return err
	}
	credentials, err := h.credentialsFile(t)
	if err != nil {
		return fmt.Errorf("write credentials: %w", err)
	}
	if credentials != "" {
		defer os.Remove(credentials)
	}
	mountPoint, err := os.MkdirTemp(h.cfg.WorkDir, "mnt-*")
	if err != nil {
		return fmt.Errorf("create mount point: %w", err)
	}
	// Remove, never RemoveAll: if unmounting failed, the share's contents are
	// still below this directory.
	defer os.Remove(mountPoint)

	name, args, err := mountCommand(t, ip, mountPoint, credentials)
	if err != nil {
		return err
	}
	mountCtx, mountCancel := context.WithTimeout(ctx, mountTimeout)
	defer mountCancel()
	if out, err := exec.CommandContext(mountCtx, name, args...).CombinedOutput(); err != nil {
		return fmt.Errorf("mount failed (%v): %s", err, strings.TrimSpace(string(out)))
	}
	defer func() {
		if err := exec.Command("umount", mountPoint).Run(); err != nil {
			log.Warn().Err(err).Str("mountPoint", mountPoint).Msg("unmount failed, detaching")
			if err := exec.Command("umount", "-l", mountPoint).Run(); err != nil {
				log.Error().Err(err).Str("mountPoint", mountPoint).Msg("could not detach the share")
			}
		}
	}()
	return use(mountPoint)
}

func (h *helper) test(ctx context.Context, t Target) error {
	return h.withMount(ctx, t, CheckWritable)
}

// openArchive opens a finished backup from one of the configured directories.
func (h *helper) openArchive(name string) (*os.File, error) {
	if !ArchiveName.MatchString(name) {
		return nil, errors.New("not a HomeVault backup file name")
	}
	for _, dir := range h.cfg.BackupDirs {
		// The backend can write here, so a link must not be followed, and a
		// pipe must not stall the helper.
		f, err := os.OpenFile(filepath.Join(dir, name), os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, fmt.Errorf("open backup: %w", err)
		}
		info, err := f.Stat()
		if err != nil || !info.Mode().IsRegular() {
			f.Close()
			return nil, errors.New("backup is not a regular file")
		}
		return f, nil
	}
	return nil, errors.New("backup not found")
}

func (h *helper) copy(ctx context.Context, t Target, name string) error {
	src, err := h.openArchive(name)
	if err != nil {
		return err
	}
	defer src.Close()
	return h.withMount(ctx, t, func(dir string) error {
		return WriteFile(dir, name, &contextReader{ctx, src})
	})
}

type contextReader struct {
	ctx context.Context
	r   io.Reader
}

func (c *contextReader) Read(p []byte) (int, error) {
	if err := c.ctx.Err(); err != nil {
		return 0, err
	}
	return c.r.Read(p)
}

// WriteFile creates dir/name from src. It writes a new temporary file and
// renames it, so that a symbolic link planted on a share is replaced rather
// than written through.
func WriteFile(dir, name string, src io.Reader) error {
	tmp, err := os.CreateTemp(dir, ".homevault-*.part") // O_EXCL
	if err != nil {
		return fmt.Errorf("create destination file: %w", err)
	}
	defer os.Remove(tmp.Name()) // no-op once renamed
	_, err = io.Copy(tmp, src)
	if err == nil {
		// Some shares do not support these; the copy itself has succeeded.
		_ = tmp.Chmod(0o640)
		if syncErr := tmp.Sync(); syncErr != nil {
			log.Warn().Err(syncErr).Msg("could not flush the destination file")
		}
	}
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return fmt.Errorf("copy backup data: %w", err)
	}
	if err := os.Rename(tmp.Name(), filepath.Join(dir, name)); err != nil {
		return fmt.Errorf("rename into place: %w", err)
	}
	return nil
}

// CheckWritable writes a new file in dir, reads it back and removes it.
func CheckWritable(dir string) error {
	f, err := os.CreateTemp(dir, "homevault-test-*.tmp")
	if err != nil {
		return fmt.Errorf("could not write a test file: %w", err)
	}
	defer os.Remove(f.Name())
	defer f.Close()
	content := []byte("HomeVault connection test @ " + time.Now().Format(time.RFC3339Nano))
	if _, err := f.Write(content); err != nil {
		return fmt.Errorf("could not write a test file: %w", err)
	}
	got := make([]byte, len(content))
	if _, err := f.ReadAt(got, 0); err != nil {
		return fmt.Errorf("test file could not be read back: %w", err)
	}
	if string(got) != string(content) {
		return errors.New("test file content mismatch, storage may be unreliable")
	}
	return nil
}

// ─── Client ─────────────────────────────────────────────────────────────────

// Client talks to the helper. The zero value and nil mean "no helper".
type Client struct{ Socket string }

// ErrUnavailable explains how to get mounting when there is no helper.
var ErrUnavailable = errors.New("mounting shares from inside the container is not enabled. " +
	"Either mount the share on the host and choose the Local type, or start HomeVault with docker-compose.nas.yml")

// Available reports whether the helper's socket exists.
func (c *Client) Available() bool {
	if c == nil || c.Socket == "" {
		return false
	}
	info, err := os.Stat(c.Socket)
	return err == nil && info.Mode()&fs.ModeSocket != 0
}

func (c *Client) call(ctx context.Context, path string, req request) error {
	if !c.Available() {
		return ErrUnavailable
	}
	body, err := json.Marshal(req)
	if err != nil {
		return err
	}
	client := &http.Client{Transport: &http.Transport{
		DisableKeepAlives: true,
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			var d net.Dialer
			return d.DialContext(ctx, "unix", c.Socket)
		},
	}}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://mount-helper"+path, strings.NewReader(string(body)))
	if err != nil {
		return err
	}
	httpRes, err := client.Do(httpReq)
	if err != nil {
		return fmt.Errorf("mount helper: %w", err)
	}
	defer httpRes.Body.Close()
	var res response
	if err := json.NewDecoder(io.LimitReader(httpRes.Body, 64<<10)).Decode(&res); err != nil {
		return fmt.Errorf("mount helper: %w", err)
	}
	if res.Error != "" {
		return errors.New(res.Error)
	}
	return nil
}

// Test mounts the share and checks that a file can be written to it.
func (c *Client) Test(ctx context.Context, t Target) error {
	return c.call(ctx, "/test", request{Target: t})
}

// Copy mounts the share and copies the named backup archive to it.
func (c *Client) Copy(ctx context.Context, t Target, file string) error {
	return c.call(ctx, "/copy", request{Target: t, File: file})
}
