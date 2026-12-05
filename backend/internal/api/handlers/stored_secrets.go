package handlers

import (
	"fmt"

	"github.com/rs/zerolog/log"

	"github.com/jnanadarshan/homevault/backend/internal/secrets"
)

// The NAS password and the S3 secret key are encrypted in the database; see
// package secrets. In memory they are in clear text.

const (
	nfsPasswordName = "backup_settings.nfs_password"
	s3SecretName    = "s3_settings.secret_key"
)

// storedSecrets lists where they are kept.
var storedSecrets = []struct{ table, column, name string }{
	{"backup_settings", "nfs_password", nfsPasswordName},
	{"s3_settings", "secret_key", s3SecretName},
}

// openSecret decrypts a value read from the database. One that cannot be read
// counts as not set; unreadable keeps the stored form, so that saving other
// settings does not destroy it while the right key may still be put back.
func (h *BackupHandler) openSecret(name, stored string) (value, unreadable string) {
	value, err := h.secrets.Decrypt(name, stored)
	if err != nil {
		log.Error().Err(err).Str("secret", name).Msg("Stored secret is unreadable; enter it again in the backup settings")
		return "", stored
	}
	return value, ""
}

// sealSecret returns what to store for a new value. keep is an unreadable
// stored value to leave in place when no new value replaces it.
func (h *BackupHandler) sealSecret(name, value, keep string) (string, error) {
	if value == "" {
		return keep, nil
	}
	return h.secrets.Encrypt(name, value)
}

// encryptStoredSecrets converts values saved by older versions, then rewrites
// the database so that no readable copy stays behind in free pages or the log.
func (h *BackupHandler) encryptStoredSecrets() error {
	changed := false
	for _, s := range storedSecrets {
		var stored string
		// Table and column names come from the fixed list above.
		if err := h.db.Get(&stored, `SELECT `+s.column+` FROM `+s.table+` WHERE id = 1`); err != nil {
			return fmt.Errorf("read %s: %w", s.name, err)
		}
		if stored == "" || secrets.IsEncrypted(stored) {
			continue
		}
		sealed, err := h.secrets.Encrypt(s.name, stored)
		if err != nil {
			return fmt.Errorf("encrypt %s: %w", s.name, err)
		}
		if _, err := h.db.Exec(`UPDATE `+s.table+` SET `+s.column+` = ? WHERE id = 1`, sealed); err != nil {
			return fmt.Errorf("store %s: %w", s.name, err)
		}
		changed = true
	}
	if !changed {
		return nil
	}
	for _, statement := range []string{`VACUUM`, `PRAGMA wal_checkpoint(TRUNCATE)`} {
		if _, err := h.db.Exec(statement); err != nil {
			return fmt.Errorf("remove old copies of secrets: %w", err)
		}
	}
	log.Info().Msg("Encrypted the stored backup secrets")
	return nil
}
