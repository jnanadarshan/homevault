package db

import (
	"embed"
	"fmt"
	"os"
	"path/filepath"
	"sort"

	"github.com/jmoiron/sqlx"
	"github.com/rs/zerolog/log"
	_ "modernc.org/sqlite"
	"strings"
)

//go:embed migrations/*.sql
var migrationsFS embed.FS

func Open(dbPath string) (*sqlx.DB, error) {
	// Ensure parent directory exists
	dir := filepath.Dir(dbPath)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return nil, fmt.Errorf("create db directory: %w", err)
	}

	// NOTE: the driver is modernc.org/sqlite, which only understands `_pragma=`
	// style parameters. The mattn/go-sqlite3 spelling (`_journal_mode=WAL`,
	// `_busy_timeout=...`, `_foreign_keys=ON`) is silently IGNORED by this
	// driver — using it left the database in rollback-journal mode with foreign
	// keys disabled. Every pragma that must be set per-connection belongs here.
	dsn := dbPath + "?" + strings.Join([]string{
		"_pragma=busy_timeout(5000)",
		"_pragma=journal_mode(WAL)",
		"_pragma=foreign_keys(ON)",
		"_pragma=synchronous(NORMAL)",
		// Performance settings for Raspberry Pi / low-resource environments.
		// The cache and mmap windows are deliberately modest: this database is
		// a few hundred KB, so large ones reserve memory for no gain.
		"_pragma=cache_size(-8000)",   // 8 MB page cache (negative = KB)
		"_pragma=mmap_size(67108864)", // 64 MB memory-mapped I/O
		"_pragma=temp_store(MEMORY)",  // keep temp tables off the SSD
	}, "&")

	db, err := sqlx.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}

	// One connection, kept open: SQLite has a single writer, and closing the
	// connection would only throw away its page cache.
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	db.SetConnMaxLifetime(0)
	db.SetConnMaxIdleTime(0)

	if err := db.Ping(); err != nil {
		return nil, fmt.Errorf("ping database: %w", err)
	}
	if _, err := db.Exec("PRAGMA optimize"); err != nil {
		log.Warn().Err(err).Msg("Failed to refresh query planner statistics")
	}

	// Verify the write-critical pragmas actually took effect. Rollback-journal
	// mode writes 3-4x the bytes of WAL per commit, which matters on the
	// USB-NVMe setups this runs on, so a silent fallback must be visible.
	var journalMode string
	if err := db.Get(&journalMode, "PRAGMA journal_mode"); err == nil && !strings.EqualFold(journalMode, "wal") {
		log.Warn().Str("journal_mode", journalMode).
			Msg("Database is NOT in WAL mode — expect significantly higher disk write amplification")
	}
	var foreignKeys int
	if err := db.Get(&foreignKeys, "PRAGMA foreign_keys"); err == nil && foreignKeys != 1 {
		log.Warn().Msg("Foreign key enforcement is OFF")
	}

	log.Info().Str("path", dbPath).Str("journal_mode", journalMode).Msg("Database connected")

	if err := runMigrations(db); err != nil {
		return nil, fmt.Errorf("run migrations: %w", err)
	}

	return db, nil
}

func runMigrations(db *sqlx.DB) error {
	// Create migrations table if not exists
	_, err := db.Exec(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP)`)
	if err != nil {
		return fmt.Errorf("create migrations table: %w", err)
	}

	entries, err := migrationsFS.ReadDir("migrations")
	if err != nil {
		return fmt.Errorf("read migrations dir: %w", err)
	}

	// Ensure deterministic ordering of migrations (apply by filename)
	sort.Slice(entries, func(i, j int) bool {
		return entries[i].Name() < entries[j].Name()
	})

	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}

		// Check if migration already applied
		var count int
		err = db.Get(&count, "SELECT COUNT(*) FROM schema_migrations WHERE name = ?", entry.Name())
		if err != nil {
			return fmt.Errorf("check migration %s: %w", entry.Name(), err)
		}
		if count > 0 {
			continue
		}

		data, err := migrationsFS.ReadFile("migrations/" + entry.Name())
		if err != nil {
			return fmt.Errorf("read migration %s: %w", entry.Name(), err)
		}

		log.Info().Str("file", entry.Name()).Msg("Running migration")
		if _, err := db.Exec(string(data)); err != nil {
			if strings.Contains(err.Error(), "duplicate column name") {
				log.Warn().Str("file", entry.Name()).Msg("Migration failed with duplicate column error, treating as applied")
			} else {
				return fmt.Errorf("execute migration %s: %w", entry.Name(), err)
			}
		}

		// Record migration as applied
		_, err = db.Exec("INSERT INTO schema_migrations (name) VALUES (?)", entry.Name())
		if err != nil {
			return fmt.Errorf("record migration %s: %w", entry.Name(), err)
		}
	}

	log.Info().Msg("All migrations completed")
	return nil
}
