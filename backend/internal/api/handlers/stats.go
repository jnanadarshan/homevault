package handlers

import (
	"net/http"
	"strconv"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/models"
)

type StatsHandler struct {
	db       *sqlx.DB
	dataPath string
}

func NewStatsHandler(db *sqlx.DB, dataPath string) *StatsHandler {
	return &StatsHandler{db: db, dataPath: dataPath}
}

func (h *StatsHandler) GetStats(c echo.Context) error {
	var stats models.Stats

	// Segment filtering for stats
	segJoin, segWhere, segArgs := h.segmentFilter(c)

	logQueryError(h.db.Get(&stats.TotalItems, `SELECT COUNT(*) FROM items i`+segJoin+` WHERE i.archived = 0`+segWhere, segArgs...))
	logQueryError(h.db.Get(&stats.TotalContainers, `SELECT COUNT(*) FROM containers c WHERE c.archived = 0`+segWhere, segArgs...))
	logQueryError(h.db.Get(&stats.TotalFloors, `SELECT COUNT(*) FROM floors`))
	logQueryError(h.db.Get(&stats.TotalImages, `SELECT COUNT(*) FROM images`))

	var totalValue *float64
	logQueryError(h.db.Get(&totalValue, `SELECT SUM(COALESCE(i.price, 0) * i.quantity) FROM items i`+segJoin+` WHERE i.archived = 0`+segWhere, segArgs...))
	if totalValue != nil {
		stats.TotalValue = *totalValue
	}

	logQueryError(h.db.Get(&stats.ExpiringSoon, `SELECT COUNT(*) FROM items i`+segJoin+`
		WHERE i.archived = 0 AND i.expiry_date IS NOT NULL 
		AND i.expiry_date != '' AND date(i.expiry_date) <= date('now', '+30 days')`+segWhere, segArgs...))

	logQueryError(h.db.Get(&stats.LowStock, `SELECT COUNT(*) FROM items i`+segJoin+`
		WHERE i.archived = 0 AND i.quantity_min IS NOT NULL AND i.quantity < i.quantity_min`+segWhere, segArgs...))

	return c.JSON(http.StatusOK, stats)
}

// segmentFilter builds join/where clauses for filtering items by segment.
// For items: joins containers, for containers: uses c.segment_id directly.
func (h *StatsHandler) segmentFilter(c echo.Context) (join string, where string, args []interface{}) {
	includeAll := c.QueryParam("include_all") == "true"
	segmentIDStr := c.QueryParam("segment_id")
	if includeAll {
		return " LEFT JOIN containers c ON i.container_id = c.id", "", nil
	}
	join = " LEFT JOIN containers c ON i.container_id = c.id"
	if segmentIDStr != "" {
		sid, _ := strconv.ParseInt(segmentIDStr, 10, 64)
		where = ` AND COALESCE(c.segment_id, (
			WITH RECURSIVE ancestors(cid, pid, sid) AS (
				SELECT id, parent_id, segment_id FROM containers WHERE id = c.id
				UNION ALL
				SELECT p.id, p.parent_id, p.segment_id FROM containers p JOIN ancestors a ON p.id = a.pid WHERE a.sid IS NULL
			) SELECT sid FROM ancestors WHERE sid IS NOT NULL LIMIT 1
		)) = ?`
		args = append(args, sid)
	} else {
		where = ` AND COALESCE(c.segment_id, (
			WITH RECURSIVE ancestors(cid, pid, sid) AS (
				SELECT id, parent_id, segment_id FROM containers WHERE id = c.id
				UNION ALL
				SELECT p.id, p.parent_id, p.segment_id FROM containers p JOIN ancestors a ON p.id = a.pid WHERE a.sid IS NULL
			) SELECT sid FROM ancestors WHERE sid IS NOT NULL LIMIT 1
		)) IS NULL`
	}
	return
}

type RecentItems struct {
	Items []models.Item `json:"items"`
}

func (h *StatsHandler) GetRecentItems(c echo.Context) error {
	var items []models.Item
	logQueryError(h.db.Select(&items, `SELECT i.*, c.name as container_name FROM items i 
		LEFT JOIN containers c ON i.container_id = c.id
		WHERE i.archived = 0 ORDER BY i.created_at DESC LIMIT 10`))
	if items == nil {
		items = []models.Item{}
	}
	return c.JSON(http.StatusOK, items)
}

func (h *StatsHandler) GetExpiringItems(c echo.Context) error {
	var items []models.Item
	logQueryError(h.db.Select(&items, `SELECT i.*, c.name as container_name FROM items i 
		LEFT JOIN containers c ON i.container_id = c.id
		WHERE i.archived = 0 AND i.expiry_date IS NOT NULL 
		AND i.expiry_date != '' AND date(i.expiry_date) <= date('now', '+30 days')
		ORDER BY i.expiry_date LIMIT 20`))
	if items == nil {
		items = []models.Item{}
	}
	return c.JSON(http.StatusOK, items)
}

func (h *StatsHandler) GetLowStockItems(c echo.Context) error {
	var items []models.Item
	logQueryError(h.db.Select(&items, `SELECT i.*, c.name as container_name FROM items i 
		LEFT JOIN containers c ON i.container_id = c.id
		WHERE i.archived = 0 AND i.quantity_min IS NOT NULL AND i.quantity < i.quantity_min
		ORDER BY i.name LIMIT 20`))
	if items == nil {
		items = []models.Item{}
	}
	return c.JSON(http.StatusOK, items)
}
