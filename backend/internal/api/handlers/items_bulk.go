package handlers

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/models"
)

// maxBulkItems bounds one request so it cannot hold the single database
// connection for long.
const maxBulkItems = 500

type bulkRequest struct {
	IDs    []int64 `json:"ids"`
	Action string  `json:"action"` // move | delete | restore | add_tags | remove_tags | set_category
	// move: the destination, or null to leave the items without a location.
	ContainerID *int64 `json:"container_id"`
	// add_tags, remove_tags: tag names.
	Tags []string `json:"tags"`
	// set_category: an empty category clears both fields.
	Category    string `json:"category"`
	SubCategory string `json:"sub_category"`
}

// Bulk applies one action to many items in a single transaction: either every
// listed item is changed or none is. POST /items/bulk
func (h *ItemHandler) Bulk(c echo.Context) error {
	var req bulkRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	slices.Sort(req.IDs)
	req.IDs = slices.Compact(req.IDs)
	if len(req.IDs) == 0 || len(req.IDs) > maxBulkItems {
		return echo.NewHTTPError(http.StatusBadRequest, fmt.Sprintf("ids must list between 1 and %d items", maxBulkItems))
	}

	var tags []string
	for _, name := range req.Tags {
		if name = strings.TrimSpace(name); name != "" {
			tags = append(tags, name)
		}
	}
	switch req.Action {
	case "move", "delete", "restore", "set_category":
	case "add_tags", "remove_tags":
		if len(tags) == 0 {
			return echo.NewHTTPError(http.StatusBadRequest, "tags are required")
		}
	default:
		return echo.NewHTTPError(http.StatusBadRequest, "unknown action")
	}

	ctx := c.Request().Context()
	tx, err := h.db.BeginTxx(ctx, nil)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	defer tx.Rollback() //nolint:errcheck // no-op after a commit

	var found int
	if err := getIn(tx, &found, `SELECT COUNT(*) FROM items WHERE id IN (?)`, req.IDs); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if found != len(req.IDs) {
		return echo.NewHTTPError(http.StatusNotFound, "some items no longer exist")
	}
	if req.Action == "move" && req.ContainerID != nil {
		var n int
		if err := tx.Get(&n, `SELECT COUNT(*) FROM containers WHERE id = ?`, *req.ContainerID); err != nil || n == 0 {
			return echo.NewHTTPError(http.StatusBadRequest, "destination container not found")
		}
	}

	now := time.Now()
	switch req.Action {
	case "move":
		err = execIn(tx, `INSERT INTO item_movements (item_id, from_container_id, to_container_id, notes)
			SELECT id, container_id, ?, 'bulk move' FROM items WHERE id IN (?) AND container_id IS NOT ?`,
			req.ContainerID, req.IDs, req.ContainerID)
		if err == nil {
			err = execIn(tx, `UPDATE items SET container_id = ?, updated_at = ? WHERE id IN (?)`, req.ContainerID, now, req.IDs)
		}
	case "delete", "restore":
		err = execIn(tx, `UPDATE items SET archived = ?, updated_at = ? WHERE id IN (?)`, req.Action == "delete", now, req.IDs)
	case "set_category":
		category, sub := nullable(req.Category), nullable(req.SubCategory)
		if category == nil {
			sub = nil
		}
		err = execIn(tx, `UPDATE items SET category = ?, sub_category = ?, updated_at = ? WHERE id IN (?)`, category, sub, now, req.IDs)
	case "add_tags":
		for _, name := range tags {
			if _, err = tx.Exec(`INSERT OR IGNORE INTO tags (name, color) VALUES (?, '#6366f1')`, name); err != nil {
				break
			}
			if err = execIn(tx, `INSERT OR IGNORE INTO item_tags (item_id, tag_id)
				SELECT i.id, t.id FROM items i, tags t WHERE t.name = ? AND i.id IN (?)`, name, req.IDs); err != nil {
				break
			}
		}
		if err == nil {
			err = execIn(tx, `UPDATE items SET updated_at = ? WHERE id IN (?)`, now, req.IDs)
		}
	case "remove_tags":
		err = execIn(tx, `DELETE FROM item_tags WHERE item_id IN (?) AND tag_id IN (SELECT id FROM tags WHERE name IN (?))`, req.IDs, tags)
		if err == nil {
			err = execIn(tx, `UPDATE items SET updated_at = ? WHERE id IN (?)`, now, req.IDs)
		}
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	return c.JSON(http.StatusOK, map[string]int{"updated": len(req.IDs)})
}

// Trash lists deleted items, most recently deleted first. They can be brought
// back with the bulk "restore" action. GET /items/trash
func (h *ItemHandler) Trash(c echo.Context) error {
	items := []models.Item{}
	if err := h.db.SelectContext(c.Request().Context(), &items, `SELECT i.*, c.name as container_name FROM items i
		LEFT JOIN containers c ON i.container_id = c.id
		WHERE i.archived = 1 ORDER BY i.updated_at DESC, i.id DESC LIMIT ?`, maxBulkItems); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, items)
}

// execIn runs a statement whose slice arguments expand into IN lists.
func execIn(tx *sqlx.Tx, query string, args ...any) error {
	q, a, err := sqlx.In(query, args...)
	if err != nil {
		return err
	}
	_, err = tx.Exec(q, a...)
	return err
}

func getIn(tx *sqlx.Tx, dest any, query string, args ...any) error {
	q, a, err := sqlx.In(query, args...)
	if err != nil {
		return err
	}
	return tx.Get(dest, q, a...)
}

// nullable maps a blank string to NULL.
func nullable(s string) *string {
	if s = strings.TrimSpace(s); s == "" {
		return nil
	}
	return &s
}
