// Package secrets encrypts the credentials HomeVault has to keep in a usable
// form, such as the NAS password, before they are stored in the database.
//
// The key is a file outside the database, so that a copy of the database alone
// does not reveal them. By default it is created in the data folder; keeping it
// somewhere else (SECRET_KEY_FILE) also protects them in a copy of that folder.
// Neither protects against someone who controls the running server.
package secrets

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

const (
	// prefix marks an encrypted value and the format it is in.
	prefix  = "enc:v1:"
	keySize = 32
)

// ErrWrongKey means a stored value cannot be read with the current key.
var ErrWrongKey = errors.New("cannot decrypt: the secret key changed or the stored value is damaged")

// Box encrypts and decrypts values with one key.
type Box struct{ aead cipher.AEAD }

func newBox(key []byte) (*Box, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	return &Box{aead}, nil
}

func readKey(path string) (*Box, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read secret key: %w", err)
	}
	key, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(data)))
	if err != nil || len(key) != keySize {
		return nil, fmt.Errorf("secret key file %s must hold 32 random bytes in base64 (openssl rand -base64 32)", path)
	}
	return newBox(key)
}

// Open loads the key. With keyFile set, that file must exist. Otherwise the key
// is kept in <dataPath>/config/secret.key and created on first use.
func Open(keyFile, dataPath string) (*Box, error) {
	if keyFile != "" {
		return readKey(keyFile)
	}
	path := filepath.Join(dataPath, "config", "secret.key")
	if _, err := os.Stat(path); !errors.Is(err, fs.ErrNotExist) {
		return readKey(path)
	}
	if err := create(path); err != nil {
		return nil, fmt.Errorf("create secret key: %w", err)
	}
	return readKey(path)
}

// create writes a new key so that it is either complete on disk or absent:
// a half-written key would lose every secret encrypted with it.
func create(path string) error {
	key := make([]byte, keySize)
	if _, err := rand.Read(key); err != nil {
		return err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".secret-*") // mode 0600
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name()) // no-op once renamed
	_, err = tmp.WriteString(base64.StdEncoding.EncodeToString(key) + "\n")
	if err == nil {
		err = tmp.Sync()
	}
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if err := os.Rename(tmp.Name(), path); err != nil {
		return err
	}
	d, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer d.Close()
	return d.Sync()
}

// IsEncrypted reports whether a stored value was written by Encrypt.
func IsEncrypted(value string) bool { return strings.HasPrefix(value, prefix) }

// Encrypt returns the form of value to store. name says what the value is, and
// is needed again to decrypt it, so that one stored secret cannot be moved into
// another's place. An empty value stays empty.
func (b *Box) Encrypt(name, value string) (string, error) {
	if value == "" {
		return "", nil
	}
	if b == nil {
		return "", errors.New("no secret key is loaded")
	}
	sealed := b.aead.Seal(nil, nil, []byte(value), []byte(name))
	return prefix + base64.StdEncoding.EncodeToString(sealed), nil
}

// Decrypt reads a stored value. One that was stored before encryption was
// introduced is returned as it is.
func (b *Box) Decrypt(name, stored string) (string, error) {
	if !IsEncrypted(stored) {
		return stored, nil
	}
	if b == nil {
		return "", ErrWrongKey
	}
	sealed, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(stored, prefix))
	if err != nil {
		return "", ErrWrongKey
	}
	value, err := b.aead.Open(nil, nil, sealed, []byte(name))
	if err != nil {
		return "", ErrWrongKey
	}
	return string(value), nil
}
