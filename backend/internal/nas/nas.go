// Package nas mounts SMB and NFS shares for backup copies.
//
// Mounting needs root and CAP_SYS_ADMIN, which the web-facing processes must
// never have. It is therefore done by a separate helper process (the server
// binary run as "mount-helper") that listens on a unix socket and can do two
// things only: test a share, and copy a finished backup archive to it.
//
// The helper trusts nothing it is sent. A caller that has taken over the
// backend can choose a share and a backup file, and nothing else: no mount
// options, no mount point, no source or destination path.
package nas

import (
	"context"
	"errors"
	"fmt"
	"net"
	"regexp"
	"strings"
	"unicode"
)

const (
	TypeSMB = "smb"
	TypeNFS = "nfs"

	maxHostLen   = 253
	maxShareLen  = 1024
	maxSecretLen = 256
)

// ArchiveName matches the backup files HomeVault writes.
var ArchiveName = regexp.MustCompile(`^homevault-(data|images|backup)-\d{8}-\d{6}\.zip$`)

var hostName = regexp.MustCompile(`^[A-Za-z0-9_]([A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?(\.[A-Za-z0-9_]([A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?)*\.?$`)

// Target is a share to mount.
type Target struct {
	Type     string `json:"type"`
	Host     string `json:"host"`
	Share    string `json:"share"`
	Username string `json:"username,omitempty"`
	Password string `json:"password,omitempty"`
}

// allowedAddress rejects addresses that are never a NAS: this machine itself
// and link-local ranges, which include cloud metadata services.
func allowedAddress(ip net.IP) bool {
	return !ip.IsLoopback() && !ip.IsUnspecified() && !ip.IsMulticast() &&
		!ip.IsLinkLocalUnicast() && !ip.IsLinkLocalMulticast() && !ip.Equal(net.IPv4bcast)
}

// ValidateHost accepts an IP address or a host name.
func ValidateHost(host string) error {
	if host == "" || len(host) > maxHostLen {
		return errors.New("NAS host is required")
	}
	if ip := net.ParseIP(host); ip != nil {
		if !allowedAddress(ip) {
			return errors.New("that address cannot be used as a NAS")
		}
		return nil
	}
	if !hostName.MatchString(host) || strings.EqualFold(strings.TrimSuffix(host, "."), "localhost") {
		return errors.New("NAS host must be an IP address or a host name")
	}
	return nil
}

// sharePath checks a share or export path and returns it without surrounding
// slashes. Commas would add mount options, so they are refused.
func sharePath(share string) (string, error) {
	trimmed := strings.Trim(share, "/")
	if trimmed == "" || len(share) > maxShareLen {
		return "", errors.New("share path is required")
	}
	for _, part := range strings.Split(trimmed, "/") {
		if part == "" || part == "." || part == ".." {
			return "", errors.New("share path must not contain empty, \".\" or \"..\" parts")
		}
		for _, r := range part {
			if !unicode.IsLetter(r) && !unicode.IsDigit(r) && !unicode.IsMark(r) && !strings.ContainsRune(" ._-$()&'+@=[]{}~!#", r) {
				return "", fmt.Errorf("share path must not contain %q", r)
			}
		}
	}
	return trimmed, nil
}

func hasControl(s string) bool {
	return strings.IndexFunc(s, unicode.IsControl) >= 0
}

// Validate checks everything that can be checked without the network.
func (t Target) Validate() error {
	if t.Type != TypeSMB && t.Type != TypeNFS {
		return errors.New("mount type must be smb or nfs")
	}
	if err := ValidateHost(t.Host); err != nil {
		return err
	}
	if _, err := sharePath(t.Share); err != nil {
		return err
	}
	// A line break would add lines to the credentials file.
	if len(t.Username) > maxSecretLen || len(t.Password) > maxSecretLen || hasControl(t.Username) || hasControl(t.Password) {
		return errors.New("user name and password must be at most 256 characters without line breaks")
	}
	return nil
}

// Resolve looks the host up once and refuses it if any of its addresses is not
// allowed. The mount then uses the returned address, so that a second DNS
// answer cannot point somewhere else.
func Resolve(ctx context.Context, host string) (net.IP, error) {
	if err := ValidateHost(host); err != nil {
		return nil, err
	}
	ips, err := net.DefaultResolver.LookupIP(ctx, "ip", host)
	if err != nil {
		return nil, fmt.Errorf("cannot resolve %s: %w", host, err)
	}
	if len(ips) == 0 {
		return nil, fmt.Errorf("cannot resolve %s", host)
	}
	for _, ip := range ips {
		if !allowedAddress(ip) {
			return nil, fmt.Errorf("%s resolves to an address that cannot be used as a NAS", host)
		}
	}
	// IPv4 first: it is what home NAS shares are usually exported to.
	for _, ip := range ips {
		if ip.To4() != nil {
			return ip, nil
		}
	}
	return ips[0], nil
}

// hardening is applied to every mount: nothing on a share can gain privileges,
// be a device, or be executed.
const hardening = "nosuid,nodev,noexec"

// mountCommand builds the command for a validated target. credentials is the
// path of an SMB credentials file, or "" for guest access.
func mountCommand(t Target, ip net.IP, mountPoint, credentials string) (name string, args []string, err error) {
	share, err := sharePath(t.Share)
	if err != nil {
		return "", nil, err
	}
	switch t.Type {
	case TypeSMB:
		auth := "guest"
		if credentials != "" {
			auth = "credentials=" + credentials
		}
		return "mount.cifs", []string{
			"//" + t.Host + "/" + share, mountPoint,
			"-o", strings.Join([]string{auth, "uid=0", "gid=0", "ip=" + ip.String(), hardening}, ","),
		}, nil
	case TypeNFS:
		address := ip.String()
		if ip.To4() == nil {
			address = "[" + address + "]"
		}
		return "mount.nfs", []string{
			address + ":/" + share, mountPoint,
			"-o", "nolock,soft,timeo=100,retrans=2," + hardening,
		}, nil
	}
	return "", nil, errors.New("mount type must be smb or nfs")
}
