package handlers

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/rs/zerolog/log"

	"github.com/jnanadarshan/homevault/backend/internal/nas"
)

// Where backups are copied to. A copy goes either to a directory that already
// exists in the container (a bind mount or a volume), or to a share that the
// separate mount helper mounts for the duration of the copy.

// NASOptions limit where backups can be copied.
type NASOptions struct {
	// MountSocket is the mount helper's socket; empty when there is none.
	MountSocket string
	// TargetRoots are the directories a "local" destination may be inside,
	// in addition to the backup directory.
	TargetRoots []string
	// MountWithoutLogin allows setting up mounts while login is off.
	MountWithoutLogin bool
}

var errMountNeedsLogin = errors.New("turn on login (Settings → Security) before setting up SMB or NFS mounts, " +
	"or set NAS_MOUNT_WITHOUT_LOGIN=true")

// remote reports whether copies go to a share that has to be mounted. Without a
// host, the nfs and smb types mean a share that is already mounted at the path.
func (s BackupSettings) remote() bool {
	return (s.MountType == nas.TypeSMB || s.MountType == nas.TypeNFS) && s.ExternalIP != ""
}

func (s BackupSettings) target() nas.Target {
	return nas.Target{Type: s.MountType, Host: s.ExternalIP, Share: s.NetworkPath, Username: s.NfsUsername, Password: s.NfsPassword}
}

func (s BackupSettings) destinationChanged(old BackupSettings) bool {
	return s.MountType != old.MountType || s.ExternalIP != old.ExternalIP || s.NetworkPath != old.NetworkPath ||
		s.NfsUsername != old.NfsUsername || s.NfsPassword != old.NfsPassword
}

// resolveExisting follows the symbolic links of the part of path that exists.
func resolveExisting(path string) (string, error) {
	rest := ""
	for {
		resolved, err := filepath.EvalSymlinks(path)
		if err == nil {
			return filepath.Join(resolved, rest), nil
		}
		parent := filepath.Dir(path)
		if !os.IsNotExist(err) || parent == path {
			return "", err
		}
		rest = filepath.Join(filepath.Base(path), rest)
		path = parent
	}
}

func within(path, root string) bool {
	rel, err := filepath.Rel(root, path)
	return err == nil && (rel == "." || filepath.IsLocal(rel))
}

// localTarget confines a local destination to the allowed directories, so that
// the setting cannot be used to write elsewhere, such as over the database.
func (h *BackupHandler) localTarget(path string) (string, error) {
	refused := fmt.Errorf("the destination must be an absolute path inside one of: %s (set BACKUP_TARGET_ROOTS to allow others)",
		strings.Join(h.targetRoots, ", "))
	if !filepath.IsAbs(path) {
		return "", refused
	}
	resolved, err := resolveExisting(filepath.Clean(path))
	if err != nil {
		return "", fmt.Errorf("cannot access the destination: %w", err)
	}
	for _, root := range h.targetRoots {
		abs, err := filepath.Abs(root)
		if err != nil {
			continue
		}
		if abs, err = resolveExisting(abs); err == nil && abs != string(filepath.Separator) && within(resolved, abs) {
			return resolved, nil
		}
	}
	return "", refused
}

// checkMountAllowed gates the use of the mount helper by a request.
func (h *BackupHandler) checkMountAllowed(c echo.Context) error {
	if !h.mounter.Available() {
		return nas.ErrUnavailable
	}
	if _, signedIn := c.Get(RoleKey).(string); !signedIn && !h.mountWithoutLogin {
		return errMountNeedsLogin
	}
	return nil
}

// checkDestination validates a destination before it is saved.
func (h *BackupHandler) checkDestination(c echo.Context, s BackupSettings) error {
	if s.NetworkPath == "" {
		return nil
	}
	if s.remote() {
		if err := s.target().Validate(); err != nil {
			return err
		}
		return h.checkMountAllowed(c)
	}
	_, err := h.localTarget(s.NetworkPath)
	return err
}

func destinationStatus(err error) int {
	if errors.Is(err, errMountNeedsLogin) {
		return http.StatusForbidden
	}
	return http.StatusBadRequest
}

// hostReachable tries the file sharing port. It replaces a ping, which would
// need raw sockets.
func hostReachable(ctx context.Context, host, mountType string) error {
	ip, err := nas.Resolve(ctx, host)
	if err != nil {
		return err
	}
	port := "445"
	if mountType == nas.TypeNFS {
		port = "2049"
	}
	d := net.Dialer{Timeout: 4 * time.Second}
	conn, err := d.DialContext(ctx, "tcp", net.JoinHostPort(ip.String(), port))
	if err != nil {
		return fmt.Errorf("cannot connect to %s on port %s", host, port)
	}
	return conn.Close()
}

// TestConnection checks a destination step by step: whether the host answers,
// whether the share or path is available, and whether a file can be written.
func (h *BackupHandler) TestConnection(c echo.Context) error {
	var req struct {
		ExternalIP  string `json:"external_ip"`
		NetworkPath string `json:"network_path"`
		MountType   string `json:"mount_type"`
		NfsUsername string `json:"nfs_username"`
		NfsPassword string `json:"nfs_password"`
	}
	if err := c.Bind(&req); err != nil {
		return c.JSON(http.StatusBadRequest, map[string]string{"message": err.Error()})
	}
	if req.MountType == "" {
		req.MountType = "local"
	}
	s := BackupSettings{MountType: req.MountType, ExternalIP: req.ExternalIP, NetworkPath: req.NetworkPath,
		NfsUsername: req.NfsUsername, NfsPassword: req.NfsPassword}

	// Use the saved password when testing the saved host and user, since the
	// client cannot send back a password it never received.
	if s.NfsPassword == "" {
		if saved, err := h.getSettings(); err == nil && saved.ExternalIP == s.ExternalIP && saved.NfsUsername == s.NfsUsername {
			s.NfsPassword = saved.NfsPassword
		}
	}

	results := map[string]string{"ip_status": "none", "ip_message": "No external IP/hostname provided."}
	finish := func(pathStatus, pathMessage, transferStatus, transferMessage string) error {
		results["path_status"], results["path_message"] = pathStatus, pathMessage
		results["transfer_status"], results["transfer_message"] = transferStatus, transferMessage
		return c.JSON(http.StatusOK, results)
	}

	if s.remote() {
		if err := s.target().Validate(); s.NetworkPath != "" && err != nil {
			return finish("error", err.Error(), "error", "Transfer skipped.")
		}
		if err := h.checkMountAllowed(c); err != nil {
			return finish("error", err.Error(), "error", "Transfer skipped.")
		}
	}
	if s.ExternalIP != "" {
		if err := hostReachable(c.Request().Context(), s.ExternalIP, s.MountType); err != nil {
			results["ip_status"], results["ip_message"] = "error", err.Error()
		} else {
			results["ip_status"], results["ip_message"] = "success", s.ExternalIP+" is reachable."
		}
	}
	if s.NetworkPath == "" {
		return finish("none", "No network path provided.", "none", "Skipped — no path configured.")
	}

	if s.remote() {
		ctx, cancel := context.WithTimeout(c.Request().Context(), time.Minute)
		defer cancel()
		if err := h.mounter.Test(ctx, s.target()); err != nil {
			return finish("error", err.Error(), "error", "Transfer skipped.")
		}
		return finish("success", "Share mounted successfully.", "success", "Write & read-back verified. Backups can be stored here.")
	}

	dir, err := h.localTarget(s.NetworkPath)
	if err == nil {
		err = os.MkdirAll(dir, 0o750)
	}
	if err != nil {
		return finish("error", err.Error(), "error", "Transfer skipped — path not accessible.")
	}
	if err := nas.CheckWritable(dir); err != nil {
		return finish("success", "Directory exists and is accessible.", "error", err.Error())
	}
	return finish("success", "Directory exists and is accessible.", "success", "Write & read-back verified. Backups can be stored here.")
}

func (h *BackupHandler) copyToNetwork(filename string, settings *BackupSettings) error {
	if settings == nil || settings.NetworkPath == "" {
		return errors.New("no network path configured")
	}
	if !nas.ArchiveName.MatchString(filename) {
		return errors.New("not a HomeVault backup file name")
	}

	if settings.remote() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Hour)
		defer cancel()
		if err := h.mounter.Copy(ctx, settings.target(), filename); err != nil {
			return err
		}
		log.Info().Str("file", filename).Msg("Backup copied to the NAS share")
		return nil
	}
	if settings.MountType == nas.TypeSMB || settings.MountType == nas.TypeNFS {
		return fmt.Errorf("%s mount requires an external IP / hostname", settings.MountType)
	}

	srcPath, ok := h.locateBackup(filename)
	if !ok {
		return fmt.Errorf("source backup not found: %s", filename)
	}
	dir, err := h.localTarget(settings.NetworkPath)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return fmt.Errorf("create destination directory %q: %w", dir, err)
	}
	// Copying a backup onto itself would be pointless.
	if filepath.Join(dir, filename) == srcPath {
		return nil
	}
	src, err := os.Open(srcPath)
	if err != nil {
		return fmt.Errorf("open source backup: %w", err)
	}
	defer src.Close()
	if err := nas.WriteFile(dir, filename, src); err != nil {
		return err
	}
	log.Info().Str("file", filename).Str("destination", dir).Msg("Backup copied")
	return nil
}
