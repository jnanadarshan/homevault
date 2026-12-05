package handlers

import (
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/models"
)

type SegmentHandler struct {
	db *sqlx.DB
}

func NewSegmentHandler(db *sqlx.DB) *SegmentHandler {
	return &SegmentHandler{db: db}
}

// segmentSelect counts containers and items by effective segment: a container
// without its own segment_id inherits the one of its nearest ancestor.
const segmentSelect = `
	WITH RECURSIVE effective(id, segment_id, archived) AS (
		SELECT id, segment_id, archived FROM containers WHERE segment_id IS NOT NULL
		UNION ALL
		SELECT c.id, e.segment_id, c.archived FROM containers c
			JOIN effective e ON c.parent_id = e.id
			WHERE c.segment_id IS NULL
	)
	SELECT s.*,
		(SELECT COUNT(*) FROM effective e WHERE e.segment_id = s.id AND e.archived = 0) as container_count,
		(SELECT COUNT(*) FROM items i
			JOIN effective e ON i.container_id = e.id
			WHERE i.archived = 0 AND e.archived = 0
			AND e.segment_id = s.id) as item_count
	FROM segments s`

func (h *SegmentHandler) List(c echo.Context) error {
	var segments []models.Segment
	err := h.db.Select(&segments, segmentSelect+` ORDER BY s.name`)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if segments == nil {
		segments = []models.Segment{}
	}
	return c.JSON(http.StatusOK, segments)
}

func (h *SegmentHandler) Get(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	var seg models.Segment
	err = h.db.Get(&seg, segmentSelect+` WHERE s.id = ?`, id)
	if err != nil {
		return echo.NewHTTPError(http.StatusNotFound, "segment not found")
	}
	return c.JSON(http.StatusOK, seg)
}

func (h *SegmentHandler) Create(c echo.Context) error {
	var seg models.Segment
	if err := c.Bind(&seg); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	if seg.Name == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "name is required")
	}
	if seg.Icon == "" {
		seg.Icon = "Warehouse"
	}
	if seg.Color == "" {
		seg.Color = "#6366f1"
	}

	result, err := h.db.Exec(`INSERT INTO segments (name, icon, color, description, created_at) VALUES (?, ?, ?, ?, ?)`,
		seg.Name, seg.Icon, seg.Color, seg.Description, time.Now())
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	id, _ := result.LastInsertId()
	seg.ID = id
	return c.JSON(http.StatusCreated, seg)
}

func (h *SegmentHandler) Update(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	var existing models.Segment
	if err := h.db.Get(&existing, "SELECT * FROM segments WHERE id = ?", id); err != nil {
		return echo.NewHTTPError(http.StatusNotFound, "segment not found")
	}

	var payload map[string]interface{}
	if err := json.NewDecoder(c.Request().Body).Decode(&payload); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}

	if v, ok := payload["name"].(string); ok && v != "" {
		existing.Name = v
	}
	if v, ok := payload["icon"].(string); ok {
		existing.Icon = v
	}
	if v, ok := payload["color"].(string); ok {
		existing.Color = v
	}
	if v, ok := payload["description"]; ok {
		if v == nil {
			existing.Description = nil
		} else if s, ok := v.(string); ok {
			existing.Description = &s
		}
	}

	_, err = h.db.Exec(`UPDATE segments SET name = ?, icon = ?, color = ?, description = ? WHERE id = ?`,
		existing.Name, existing.Icon, existing.Color, existing.Description, id)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	existing.ID = id
	return c.JSON(http.StatusOK, existing)
}

func (h *SegmentHandler) Delete(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	// Assigned containers move back to General.
	tx, err := h.db.Beginx()
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	defer tx.Rollback()

	if _, err := tx.Exec("UPDATE containers SET segment_id = NULL, updated_at = ? WHERE segment_id = ?", time.Now(), id); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if _, err := tx.Exec("DELETE FROM segments WHERE id = ?", id); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if err := tx.Commit(); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	return c.NoContent(http.StatusNoContent)
}
