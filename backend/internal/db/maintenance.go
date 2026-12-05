package db

import (
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/rs/zerolog/log"
)

// vacuumFreeRatio is the share of unused pages that justifies rewriting the
// database file. Below it a VACUUM costs more SSD writes than it saves.
const vacuumFreeRatio = 0.25

// Maintain refreshes the query planner's statistics and, when enough of the
// file is unused, reclaims the space. It reports whether it vacuumed.
func Maintain(db *sqlx.DB) (bool, error) {
	if _, err := db.Exec(`PRAGMA optimize`); err != nil {
		return false, err
	}
	var pages, free int
	if err := db.Get(&pages, `PRAGMA page_count`); err != nil {
		return false, err
	}
	if err := db.Get(&free, `PRAGMA freelist_count`); err != nil {
		return false, err
	}
	if pages == 0 || float64(free)/float64(pages) < vacuumFreeRatio {
		return false, nil
	}
	if _, err := db.Exec(`VACUUM`); err != nil {
		return false, err
	}
	if _, err := db.Exec(`ANALYZE`); err != nil {
		return true, err
	}
	return true, nil
}

// StartMaintenance runs Maintain on every interval until the returned function
// is called, which waits for a run in progress to finish.
func StartMaintenance(db *sqlx.DB, interval time.Duration) func() {
	stop, done := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-stop:
				return
			case <-ticker.C:
				if vacuumed, err := Maintain(db); err != nil {
					log.Warn().Err(err).Msg("Database maintenance failed")
				} else {
					log.Info().Bool("vacuumed", vacuumed).Msg("Database maintenance done")
				}
			}
		}
	}()
	return func() { close(stop); <-done }
}
