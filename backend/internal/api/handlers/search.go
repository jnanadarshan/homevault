package handlers

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/models"
)

type SearchHandler struct {
	db *sqlx.DB
}

func NewSearchHandler(db *sqlx.DB) *SearchHandler {
	return &SearchHandler{db: db}
}

func (h *SearchHandler) Search(c echo.Context) error {
	q := strings.TrimSpace(c.QueryParam("q"))
	if q == "" {
		return c.JSON(http.StatusOK, models.SearchResult{
			Items:      []models.Item{},
			Containers: []models.Container{},
		})
	}

	segmentFilter, segmentArgs := resolveSegmentFilter(c)

	like := "%" + q + "%"
	startLike := q + "%"
	ftsToken := buildFTSToken(q)

	// Items: FTS OR LIKE across name, description, barcode, sku, serial_number, notes, container name
	var items []models.Item
	itemQuery := fmt.Sprintf(`
		SELECT DISTINCT i.*, c.name as container_name
		FROM items i LEFT JOIN containers c ON i.container_id = c.id
		WHERE i.archived = 0%s AND (
		  i.id IN (SELECT rowid FROM items_fts WHERE items_fts MATCH ?)
		  OR i.name LIKE ? OR i.description LIKE ? OR i.barcode LIKE ?
		  OR i.sku LIKE ? OR i.serial_number LIKE ? OR i.notes LIKE ?
		  OR c.name LIKE ?
		)
		ORDER BY CASE WHEN lower(i.name)=lower(?) THEN 0 WHEN lower(i.name) LIKE lower(?) THEN 1 ELSE 2 END, i.name
		LIMIT 30`, segmentFilter)

	itemArgs := append(segmentArgs, ftsToken, like, like, like, like, like, like, like, q, startLike)
	logQueryError(h.db.Select(&items, itemQuery, itemArgs...))

	// Containers: FTS OR LIKE across name, description, code, notes, floor name, parent name
	var containers []models.Container
	containerQuery := fmt.Sprintf(`
		SELECT DISTINCT c.*, f.name as floor_name, p.name as parent_name,
		  (SELECT COUNT(*) FROM items WHERE container_id=c.id AND archived=0) as item_count,
		  (SELECT COUNT(*) FROM containers WHERE parent_id=c.id AND archived=0) as child_count
		FROM containers c
		LEFT JOIN floors f ON c.floor_id=f.id
		LEFT JOIN containers p ON c.parent_id=p.id
		WHERE c.archived = 0%s AND (
		  c.id IN (SELECT rowid FROM containers_fts WHERE containers_fts MATCH ?)
		  OR c.name LIKE ? OR c.description LIKE ? OR c.code LIKE ?
		  OR c.notes LIKE ? OR f.name LIKE ? OR p.name LIKE ?
		)
		ORDER BY CASE WHEN lower(c.name)=lower(?) THEN 0 WHEN lower(c.name) LIKE lower(?) THEN 1 ELSE 2 END, c.type, c.name
		LIMIT 30`, segmentFilter)

	containerArgs := append(segmentArgs, ftsToken, like, like, like, like, like, like, q, startLike)
	logQueryError(h.db.Select(&containers, containerQuery, containerArgs...))

	if items == nil {
		items = []models.Item{}
	}
	if containers == nil {
		containers = []models.Container{}
	}

	return c.JSON(http.StatusOK, models.SearchResult{
		Items:      items,
		Containers: containers,
	})
}

// resolveSegmentFilter builds the shared "which segment(s) to search" WHERE clause
// used by both full search and autosuggest. Default = General only (segment_id IS NULL);
// segment_id=N → only that segment; include_all=true → all segments + general.
func resolveSegmentFilter(c echo.Context) (string, []interface{}) {
	includeAll := c.QueryParam("include_all") == "true"
	segmentIDStr := c.QueryParam("segment_id")

	if includeAll {
		return "", []interface{}{}
	}

	if segmentIDStr != "" {
		sid, _ := strconv.ParseInt(segmentIDStr, 10, 64)
		// Resolve effective segment: container's own segment_id, or walk up to parent with segment_id
		filter := ` AND COALESCE(c.segment_id, (
			WITH RECURSIVE ancestors(id, parent_id, segment_id) AS (
				SELECT id, parent_id, segment_id FROM containers WHERE id = c.id
				UNION ALL
				SELECT p.id, p.parent_id, p.segment_id FROM containers p JOIN ancestors a ON p.id = a.parent_id WHERE a.segment_id IS NULL
			) SELECT segment_id FROM ancestors WHERE segment_id IS NOT NULL LIMIT 1
		)) = ?`
		return filter, []interface{}{sid}
	}

	// General only: exclude containers that belong to a segment (directly or via ancestors)
	filter := ` AND COALESCE(c.segment_id, (
		WITH RECURSIVE ancestors(id, parent_id, segment_id) AS (
			SELECT id, parent_id, segment_id FROM containers WHERE id = c.id
			UNION ALL
			SELECT p.id, p.parent_id, p.segment_id FROM containers p JOIN ancestors a ON p.id = a.parent_id WHERE a.segment_id IS NULL
		) SELECT segment_id FROM ancestors WHERE segment_id IS NOT NULL LIMIT 1
	)) IS NULL`
	return filter, []interface{}{}
}

// Suggest returns a small, fast list of typeahead matches as the user types.
// It intentionally skips the LIKE fallback that Search uses (FTS prefix match
// only) and selects just id/name/subtitle, so it stays cheap enough to run on
// every keystroke. Callers should still debounce on the client and require a
// minimum query length.
func (h *SearchHandler) Suggest(c echo.Context) error {
	q := strings.TrimSpace(c.QueryParam("q"))
	empty := models.SuggestResult{Items: []models.Suggestion{}, Containers: []models.Suggestion{}}
	if len([]rune(q)) < 2 {
		return c.JSON(http.StatusOK, empty)
	}

	segmentFilter, segmentArgs := resolveSegmentFilter(c)
	ftsToken := buildFTSToken(q)

	var items []models.Suggestion
	itemQuery := fmt.Sprintf(`
		SELECT i.id, i.name, c.name AS subtitle
		FROM items_fts fts
		JOIN items i ON i.id = fts.rowid
		LEFT JOIN containers c ON i.container_id = c.id
		WHERE items_fts MATCH ? AND i.archived = 0%s
		ORDER BY rank
		LIMIT 6`, segmentFilter)
	itemArgs := append([]interface{}{ftsToken}, segmentArgs...)
	logQueryError(h.db.Select(&items, itemQuery, itemArgs...))

	var containers []models.Suggestion
	containerQuery := fmt.Sprintf(`
		SELECT c.id, c.name, c.type AS subtitle
		FROM containers_fts fts
		JOIN containers c ON c.id = fts.rowid
		WHERE containers_fts MATCH ? AND c.archived = 0%s
		ORDER BY rank
		LIMIT 6`, segmentFilter)
	containerArgs := append([]interface{}{ftsToken}, segmentArgs...)
	logQueryError(h.db.Select(&containers, containerQuery, containerArgs...))

	if items == nil {
		items = []models.Suggestion{}
	}
	if containers == nil {
		containers = []models.Suggestion{}
	}

	return c.JSON(http.StatusOK, models.SuggestResult{Items: items, Containers: containers})
}

// buildFTSToken converts a query into a safe FTS5 MATCH expression with per-word prefix matching.
func buildFTSToken(q string) string {
	words := strings.Fields(q)
	parts := make([]string, 0, len(words))
	for _, w := range words {
		w = strings.ReplaceAll(w, `"`, `""`)
		w = strings.ReplaceAll(w, "*", "")
		w = strings.ReplaceAll(w, "^", "")
		if w == "" {
			continue
		}
		parts = append(parts, fmt.Sprintf(`"%s"*`, w))
	}
	if len(parts) == 0 {
		return `"` + q + `"`
	}
	return strings.Join(parts, " ")
}
