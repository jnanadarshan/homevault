package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/models"
)

// A stocktake is the app's "audit mode": walking a room or shelf and checking
// what is really there. It is unrelated to the change history in audit.go.

type StocktakeHandler struct {
	db *sqlx.DB
}

func NewStocktakeHandler(db *sqlx.DB) *StocktakeHandler {
	return &StocktakeHandler{db: db}
}

type stocktakeResult struct {
	Items      []models.Item      `json:"items"`
	Containers []models.Container `json:"containers"`
}

// Lookup returns the items whose barcode, SKU or serial number is exactly the
// scanned code. Container codes are matched by the client, which already holds
// every container. GET /stocktake/lookup?code=
func (h *StocktakeHandler) Lookup(c echo.Context) error {
	code := strings.TrimSpace(c.QueryParam("code"))
	if code == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "code is required")
	}
	items, err := h.items(`(i.barcode = ? COLLATE NOCASE OR i.sku = ? COLLATE NOCASE OR i.serial_number = ? COLLATE NOCASE)
		ORDER BY i.name LIMIT 50`, code, code, code)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, items)
}

// Missing lists everything marked missing, most recent first.
// GET /stocktake/missing
func (h *StocktakeHandler) Missing(c echo.Context) error {
	items, err := h.items(`i.missing_since IS NOT NULL ORDER BY i.missing_since DESC, i.name`)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	containers := []models.Container{}
	if err := h.db.Select(&containers, `SELECT c.*, p.name as parent_name FROM containers c
		LEFT JOIN containers p ON c.parent_id = p.id
		WHERE c.archived = 0 AND c.missing_since IS NOT NULL ORDER BY c.missing_since DESC, c.name`); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	paths := &ItemHandler{db: h.db}
	for i := range containers {
		containers[i].Breadcrumb = paths.buildContainerBreadcrumb(containers[i].ID)
	}
	return c.JSON(http.StatusOK, stocktakeResult{Items: items, Containers: containers})
}

// items loads live items matching a condition, with location and photo.
func (h *StocktakeHandler) items(where string, args ...any) ([]models.Item, error) {
	items := []models.Item{}
	if err := h.db.Select(&items, `SELECT i.*, c.name as container_name FROM items i
		LEFT JOIN containers c ON i.container_id = c.id
		WHERE i.archived = 0 AND `+where, args...); err != nil {
		return nil, err
	}
	ids := map[int64]bool{}
	for _, item := range items {
		if item.ContainerID != nil {
			ids[*item.ContainerID] = true
		}
	}
	paths := (&ItemHandler{db: h.db}).batchBuildBreadcrumbs(ids)
	for i := range items {
		if items[i].ContainerID != nil {
			items[i].ContainerBreadcrumb = paths[*items[i].ContainerID]
		}
	}
	return items, attachPrimaryImages(h.db, items)
}

type markRequest struct {
	Status       string  `json:"status"` // missing | found
	ItemIDs      []int64 `json:"item_ids"`
	ContainerIDs []int64 `json:"container_ids"`
	// With "found": where the records turned out to be. Omitted leaves them
	// at their recorded location.
	MoveTo *int64 `json:"move_to"`
}

// Mark records that items and containers are missing, or have been found,
// optionally in a new place. Either every record is changed or none is.
// POST /stocktake/mark
func (h *StocktakeHandler) Mark(c echo.Context) error {
	var req markRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	slices.Sort(req.ItemIDs)
	req.ItemIDs = slices.Compact(req.ItemIDs)
	slices.Sort(req.ContainerIDs)
	req.ContainerIDs = slices.Compact(req.ContainerIDs)
	total := len(req.ItemIDs) + len(req.ContainerIDs)
	if total == 0 || total > maxBulkItems {
		return echo.NewHTTPError(http.StatusBadRequest, fmt.Sprintf("list between 1 and %d items and containers", maxBulkItems))
	}
	if req.Status != "missing" && req.Status != "found" {
		return echo.NewHTTPError(http.StatusBadRequest, "status must be missing or found")
	}
	if req.Status == "missing" && req.MoveTo != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "missing records cannot be moved")
	}

	tx, err := h.db.BeginTxx(c.Request().Context(), nil)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	defer tx.Rollback() //nolint:errcheck // no-op after a commit

	for table, ids := range map[string][]int64{"items": req.ItemIDs, "containers": req.ContainerIDs} {
		if len(ids) == 0 {
			continue
		}
		var found int
		// The table name is one of the two literals above.
		if err := getIn(tx, &found, `SELECT COUNT(*) FROM `+table+` WHERE archived = 0 AND id IN (?)`, ids); err != nil {
			return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
		}
		if found != len(ids) {
			return echo.NewHTTPError(http.StatusNotFound, "some "+table+" no longer exist")
		}
	}
	if req.MoveTo != nil {
		if err := checkDestination(tx, *req.MoveTo, req.ContainerIDs); err != nil {
			return err
		}
	}

	if err := applyMark(tx, req, time.Now()); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if err := tx.Commit(); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, map[string]int{"updated": total})
}

// checkDestination rejects a missing destination, moving a room, and putting a
// container inside itself or one of its own contents.
func checkDestination(tx *sqlx.Tx, to int64, moving []int64) error {
	var n int
	if err := tx.Get(&n, `SELECT COUNT(*) FROM containers WHERE id = ? AND archived = 0`, to); err != nil || n == 0 {
		return echo.NewHTTPError(http.StatusBadRequest, "destination container not found")
	}
	if len(moving) == 0 {
		return nil
	}
	if err := getIn(tx, &n, `SELECT COUNT(*) FROM containers WHERE id IN (?) AND lower(trim(type)) = 'room'`, moving); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if n > 0 {
		return echo.NewHTTPError(http.StatusBadRequest, "rooms cannot be moved into another container")
	}
	// UNION, not UNION ALL, so a loop already in the data cannot run forever.
	if err := getIn(tx, &n, `WITH RECURSIVE up(id) AS (
			SELECT ?
			UNION
			SELECT c.parent_id FROM containers c JOIN up ON c.id = up.id WHERE c.parent_id IS NOT NULL
		) SELECT COUNT(*) FROM up WHERE id IN (?)`, to, moving); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if n > 0 {
		return echo.NewHTTPError(http.StatusBadRequest, "a container cannot be placed inside itself")
	}
	return nil
}

func applyMark(tx *sqlx.Tx, req markRequest, now time.Time) error {
	if req.Status == "missing" {
		since := now.UTC().Format(time.RFC3339)
		// COALESCE keeps the date it was first noticed.
		if len(req.ItemIDs) > 0 {
			if err := execIn(tx, `UPDATE items SET missing_since = COALESCE(missing_since, ?), updated_at = ? WHERE id IN (?)`, since, now, req.ItemIDs); err != nil {
				return err
			}
		}
		if len(req.ContainerIDs) > 0 {
			return execIn(tx, `UPDATE containers SET missing_since = COALESCE(missing_since, ?), updated_at = ? WHERE id IN (?)`, since, now, req.ContainerIDs)
		}
		return nil
	}

	if len(req.ItemIDs) > 0 {
		if req.MoveTo != nil {
			if err := execIn(tx, `INSERT INTO item_movements (item_id, from_container_id, to_container_id, notes)
				SELECT id, container_id, ?, 'moved during audit' FROM items WHERE id IN (?) AND container_id IS NOT ?`,
				*req.MoveTo, req.ItemIDs, *req.MoveTo); err != nil {
				return err
			}
			if err := execIn(tx, `UPDATE items SET container_id = ?, updated_at = ? WHERE id IN (?) AND container_id IS NOT ?`,
				*req.MoveTo, now, req.ItemIDs, *req.MoveTo); err != nil {
				return err
			}
		}
		if err := execIn(tx, `UPDATE items SET missing_since = NULL, updated_at = ? WHERE id IN (?) AND missing_since IS NOT NULL`, now, req.ItemIDs); err != nil {
			return err
		}
	}
	if len(req.ContainerIDs) > 0 {
		if req.MoveTo != nil {
			if err := execIn(tx, `UPDATE containers SET parent_id = ?, updated_at = ? WHERE id IN (?) AND parent_id IS NOT ?`,
				*req.MoveTo, now, req.ContainerIDs, *req.MoveTo); err != nil {
				return err
			}
		}
		return execIn(tx, `UPDATE containers SET missing_since = NULL, updated_at = ? WHERE id IN (?) AND missing_since IS NOT NULL`, now, req.ContainerIDs)
	}
	return nil
}

// attachPrimaryImages fills in each item's main photo.
func attachPrimaryImages(db *sqlx.DB, items []models.Item) error {
	if len(items) == 0 {
		return nil
	}
	ids := make([]int64, len(items))
	for i, item := range items {
		ids[i] = item.ID
	}
	// One JSON parameter, however many items there are.
	list, err := json.Marshal(ids)
	if err != nil {
		return err
	}
	var images []models.Image
	if err := db.Select(&images, `SELECT * FROM images WHERE entity_type = 'item' AND is_primary = 1
		AND entity_id IN (SELECT value FROM json_each(?))`, string(list)); err != nil {
		return err
	}
	byItem := map[int64][]models.Image{}
	for _, img := range images {
		byItem[img.EntityID] = append(byItem[img.EntityID], img)
	}
	for i := range items {
		items[i].Images = byItem[items[i].ID]
	}
	return nil
}

// sameID reports whether two optional ids point at the same record.
func sameID(a, b *int64) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}
