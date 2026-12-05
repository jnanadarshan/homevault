package handlers

import (
	"context"
	"net/http"
	"runtime"
	"syscall"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/rs/zerolog/log"
)

// lowDiskBytes is the free space below which the service reports itself degraded.
const lowDiskBytes = 200 << 20

// Health reports whether the database answers, how much space is left on the
// data volume and how much memory the backend holds. Only a failing database
// makes it respond 503, so a nearly full disk does not restart the container.
// GET /health
func (h *StatsHandler) Health(c echo.Context) error {
	ctx, cancel := context.WithTimeout(c.Request().Context(), 3*time.Second)
	defer cancel()

	status, code := "ok", http.StatusOK

	database := map[string]any{"status": "ok"}
	var one int
	if err := h.db.GetContext(ctx, &one, `SELECT 1`); err != nil {
		log.Error().Err(err).Msg("health check: database unavailable")
		database["status"] = "error"
		status, code = "error", http.StatusServiceUnavailable
	}

	disk := map[string]any{"status": "unknown"}
	var fs syscall.Statfs_t
	if err := syscall.Statfs(h.dataPath, &fs); err == nil {
		free := fs.Bavail * uint64(fs.Bsize)
		disk = map[string]any{"status": "ok", "free_bytes": free, "total_bytes": fs.Blocks * uint64(fs.Bsize)}
		if free < lowDiskBytes {
			disk["status"] = "low"
			if status == "ok" {
				status = "degraded"
			}
		}
	}

	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)

	return c.JSON(code, map[string]any{
		"status":   status,
		"service":  "homevault",
		"database": database,
		"disk":     disk,
		"memory":   map[string]uint64{"heap_bytes": mem.HeapAlloc, "reserved_bytes": mem.Sys},
	})
}
