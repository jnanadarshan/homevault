package config

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/rs/zerolog/log"
)

type Config struct {
	// BindAddr is the address the API listens on. It defaults to loopback:
	// the web app in front of it is the only intended caller.
	BindAddr    string
	Port        string
	DBPath      string
	ImagesPath  string
	BackupPath  string
	DataPath    string
	ImageFormat string // "webp" (default), "avif", or "jpeg"
	// Requests per second allowed per client address; 0 disables the limit.
	RateLimit       float64
	UploadRateLimit float64
	// Days of change history and deleted records to keep; 0 keeps them.
	AuditRetentionDays int

	// Where backups may be copied; see handlers.NASOptions.
	MountSocket       string
	BackupTargetRoots []string
	MountWithoutLogin bool

	// SecretKeyFile holds the key for stored credentials; empty means one in
	// the data folder. See package secrets.
	SecretKeyFile string

	// UpdateCheckDisabled turns off the check for newer releases.
	UpdateCheckDisabled bool
}

func Load() *Config {
	cfg := &Config{
		BindAddr:    getEnv("BIND_ADDR", "127.0.0.1"),
		Port:        getEnv("BACKEND_PORT", "8080"),
		DBPath:      getEnv("DB_PATH", "./data/db/homevault.db"),
		ImagesPath:  getEnv("IMAGES_PATH", "./data/images"),
		BackupPath:  getEnv("BACKUP_PATH", "./data/backups"),
		DataPath:    getEnv("DATA_PATH", "./data"),
		ImageFormat: getEnv("IMAGE_FORMAT", "webp"),

		RateLimit:       getRate("RATE_LIMIT_RPS", 50),
		UploadRateLimit: getRate("UPLOAD_RATE_LIMIT_RPS", 2),

		AuditRetentionDays: int(getRate("AUDIT_RETENTION_DAYS", 365)),

		MountSocket:       os.Getenv("MOUNT_SOCKET"),
		BackupTargetRoots: filepath.SplitList(getEnv("BACKUP_TARGET_ROOTS", "/mnt:/media:/backups:/nas")),
		MountWithoutLogin: strings.EqualFold(os.Getenv("NAS_MOUNT_WITHOUT_LOGIN"), "true"),

		SecretKeyFile: os.Getenv("SECRET_KEY_FILE"),

		UpdateCheckDisabled: strings.EqualFold(os.Getenv("UPDATE_CHECK"), "false"),
	}
	return cfg
}

func getEnv(key, fallback string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return fallback
}

// getRate reads a non-negative number, falling back when unset or invalid.
func getRate(key string, fallback float64) float64 {
	val := os.Getenv(key)
	if val == "" {
		return fallback
	}
	n, err := strconv.ParseFloat(val, 64)
	if err != nil || !(n >= 0) {
		log.Warn().Str("variable", key).Str("value", val).Float64("using", fallback).Msg("Invalid number")
		return fallback
	}
	return n
}
