package main

import (
	"context"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/labstack/echo/v4"
	echomiddleware "github.com/labstack/echo/v4/middleware"
	"github.com/rs/zerolog"
	"github.com/rs/zerolog/log"

	"github.com/jnanadarshan/homevault/backend/internal/api"
	"github.com/jnanadarshan/homevault/backend/internal/api/handlers"
	"github.com/jnanadarshan/homevault/backend/internal/config"
	"github.com/jnanadarshan/homevault/backend/internal/db"
	"github.com/jnanadarshan/homevault/backend/internal/nas"
	"github.com/jnanadarshan/homevault/backend/internal/secrets"
)

// version is the release this binary was built from, set by the image build.
var version string

// appVersion falls back to the environment for builds that did not set version.
func appVersion() string {
	if version != "" {
		return version
	}
	return os.Getenv("APP_VERSION")
}

// setupLogging configures zerolog from the environment.
//
//	LOG_LEVEL   trace|debug|info|warn|error  (default: info)
//	LOG_FORMAT  console|json                 (default: json)
//
// Production deployments should run at warn with the json format: the
// human-readable console writer is both larger per line and slower, and every
// byte written ends up in the container log on disk.
func setupLogging() {
	zerolog.TimeFieldFormat = time.RFC3339

	level, err := zerolog.ParseLevel(strings.ToLower(os.Getenv("LOG_LEVEL")))
	if err != nil || os.Getenv("LOG_LEVEL") == "" {
		level = zerolog.InfoLevel
	}
	zerolog.SetGlobalLevel(level)

	if strings.EqualFold(os.Getenv("LOG_FORMAT"), "console") {
		log.Logger = log.Output(zerolog.ConsoleWriter{Out: os.Stderr, TimeFormat: time.RFC3339})
	} else {
		log.Logger = zerolog.New(os.Stderr).With().Timestamp().Logger()
	}
}

// runMountHelper is the only part of HomeVault that runs as root, and only when
// in-container NAS mounting is enabled. See package nas.
func runMountHelper() {
	cfg := config.Load()
	gid, err := strconv.Atoi(os.Getenv("MOUNT_SOCKET_GID"))
	if err != nil || cfg.MountSocket == "" {
		log.Fatal().Msg("mount-helper needs MOUNT_SOCKET and MOUNT_SOCKET_GID")
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	if err := nas.Serve(ctx, nas.HelperConfig{
		Socket:     cfg.MountSocket,
		SocketGID:  gid,
		BackupDirs: []string{cfg.BackupPath, "/data/backups"},
		WorkDir:    filepath.Join(filepath.Dir(cfg.MountSocket), "work"),
	}); err != nil {
		log.Fatal().Err(err).Msg("NAS mount helper failed")
	}
}

func main() {
	setupLogging()

	if len(os.Args) > 1 {
		if os.Args[1] != "mount-helper" {
			log.Fatal().Str("argument", os.Args[1]).Msg("unknown argument")
		}
		runMountHelper()
		return
	}

	log.Info().Msg("Starting HomeVault server...")

	// Load config
	cfg := config.Load()

	// Ensure data directories exist
	for _, dir := range []string{cfg.DataPath, cfg.DataPath + "/db", cfg.DataPath + "/config", cfg.ImagesPath, cfg.BackupPath} {
		if err := os.MkdirAll(dir, 0750); err != nil {
			log.Warn().Err(err).Str("path", dir).Msg("Cannot create data directory")
		}
	}

	// Open database
	database, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatal().Err(err).Msg("Failed to open database")
	}
	defer database.Close()

	// The key for the credentials stored in the database. Failing here is
	// better than running with secrets that cannot be read or protected.
	secretBox, err := secrets.Open(cfg.SecretKeyFile, cfg.DataPath)
	if err != nil {
		log.Fatal().Err(err).Msg("Failed to load the secret key")
	}

	// Create Echo instance
	e := echo.New()
	e.HideBanner = true

	// Middleware
	e.Use(echomiddleware.Recover())
	e.Use(echomiddleware.RequestID())
	// No CORS headers: the web app is same-origin, and no other website may
	// read the API.
	e.Server.ReadHeaderTimeout = 10 * time.Second
	e.Server.IdleTimeout = 2 * time.Minute

	// Request logger. Successful requests log at Debug so the default level
	// keeps a steady stream of per-request lines out of the container log —
	// on a Pi that log lands on the SSD. Failures still surface.
	e.Use(func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			start := time.Now()
			err := next(c)
			status := c.Response().Status
			event := log.Debug()
			switch {
			case status >= 500:
				event = log.Error()
			case status >= 400:
				event = log.Warn()
			}
			event.
				Str("method", c.Request().Method).
				Str("path", c.Request().URL.Path).
				Int("status", status).
				Dur("latency", time.Since(start)).
				Msg("request")
			return err
		}
	})

	// Rate limiting. The client address comes from the Next.js proxy.
	e.IPExtractor = api.ClientIP
	e.Use(api.RateLimit(cfg.RateLimit, cfg.UploadRateLimit))

	// Periodic ANALYZE / VACUUM
	stopMaintenance := db.StartMaintenance(database, 24*time.Hour)

	// Register all routes
	options := api.Options{
		AuditRetentionDays: cfg.AuditRetentionDays,
		Secrets:            secretBox,
		NAS: handlers.NASOptions{
			MountSocket:       cfg.MountSocket,
			TargetRoots:       cfg.BackupTargetRoots,
			MountWithoutLogin: cfg.MountWithoutLogin,
		},
		Updates: handlers.UpdateOptions{Current: appVersion(), Disabled: cfg.UpdateCheckDisabled},
	}
	cleanup := api.RegisterRoutes(e, database, cfg.ImagesPath, cfg.DBPath, cfg.DataPath, cfg.BackupPath, cfg.ImageFormat, options)

	// Start server in goroutine; propagate fatal startup errors to main.
	startErr := make(chan error, 1)
	go func() {
		addr := net.JoinHostPort(cfg.BindAddr, cfg.Port)
		log.Info().Str("addr", addr).Msg("Server starting")
		if err := e.Start(addr); err != nil {
			startErr <- err
		}
	}()

	// Give the server a moment to bind; exit immediately on failure (e.g. port in use).
	select {
	case err := <-startErr:
		log.Fatal().Err(err).Str("port", cfg.Port).
			Msg("Failed to start server — is the port already in use?")
	case <-time.After(500 * time.Millisecond):
		// Server started successfully
	}

	// Graceful shutdown
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	log.Info().Msg("Shutting down server...")
	cleanup() // Stop background scheduler goroutines
	stopMaintenance()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := e.Shutdown(ctx); err != nil {
		log.Fatal().Err(err).Msg("Server forced shutdown")
	}
	log.Info().Msg("Server exited")
}
