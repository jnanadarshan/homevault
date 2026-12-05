package handlers

import (
	"encoding/json"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/models"
)

type ItemHandler struct {
	db *sqlx.DB
}

func NewItemHandler(db *sqlx.DB) *ItemHandler {
	return &ItemHandler{db: db}
}

func (h *ItemHandler) List(c echo.Context) error {
	page, _ := strconv.Atoi(c.QueryParam("page"))
	if page < 1 {
		page = 1
	}
	perPage, _ := strconv.Atoi(c.QueryParam("per_page"))
	if perPage < 1 || perPage > 100 {
		perPage = 20
	}
	offset := (page - 1) * perPage

	containerID := c.QueryParam("container_id")
	search := c.QueryParam("q")
	category := c.QueryParam("category")
	subCategory := c.QueryParam("sub_category")
	sortBy := c.QueryParam("sort")
	if sortBy == "" {
		sortBy = "created_at"
	}
	sortOrder := c.QueryParam("order")
	if sortOrder != "asc" {
		sortOrder = "desc"
	}

	// Build query
	query := `SELECT i.*, c.name as container_name FROM items i 
		LEFT JOIN containers c ON i.container_id = c.id WHERE i.archived = 0`
	countQuery := `SELECT COUNT(*) FROM items i LEFT JOIN containers c ON i.container_id = c.id WHERE i.archived = 0`
	args := []interface{}{}

	// Segment filtering
	includeAll := c.QueryParam("include_all") == "true"
	segmentIDStr := c.QueryParam("segment_id")
	if !includeAll {
		if segmentIDStr != "" {
			sid, _ := strconv.ParseInt(segmentIDStr, 10, 64)
			segFilter := ` AND COALESCE(c.segment_id, (
				WITH RECURSIVE ancestors(id, parent_id, segment_id) AS (
					SELECT id, parent_id, segment_id FROM containers WHERE id = c.id
					UNION ALL
					SELECT p.id, p.parent_id, p.segment_id FROM containers p JOIN ancestors a ON p.id = a.parent_id WHERE a.segment_id IS NULL
				) SELECT segment_id FROM ancestors WHERE segment_id IS NOT NULL LIMIT 1
			)) = ?`
			query += segFilter
			countQuery += segFilter
			args = append(args, sid)
		} else {
			segFilter := ` AND COALESCE(c.segment_id, (
				WITH RECURSIVE ancestors(id, parent_id, segment_id) AS (
					SELECT id, parent_id, segment_id FROM containers WHERE id = c.id
					UNION ALL
					SELECT p.id, p.parent_id, p.segment_id FROM containers p JOIN ancestors a ON p.id = a.parent_id WHERE a.segment_id IS NULL
				) SELECT segment_id FROM ancestors WHERE segment_id IS NOT NULL LIMIT 1
			)) IS NULL`
			query += segFilter
			countQuery += segFilter
		}
	}

	if containerID != "" {
		// Include items in the container subtree (recursive) so filters by room/shelf include items in child boxes
		cid, _ := strconv.ParseInt(containerID, 10, 64)
		subq := ` AND i.container_id IN (SELECT id FROM (WITH RECURSIVE descendants(id) AS (
			SELECT id FROM containers WHERE id = ?
			UNION ALL
			SELECT containers.id FROM containers JOIN descendants d ON containers.parent_id = d.id
		) SELECT id FROM descendants))`
		query += subq
		countQuery += subq
		args = append(args, cid)
	}

	if category != "" {
		query += " AND i.category = ?"
		countQuery += " AND i.category = ?"
		args = append(args, category)
	}

	if subCategory != "" {
		query += " AND i.sub_category = ?"
		countQuery += " AND i.sub_category = ?"
		args = append(args, subCategory)
	}

	if search != "" {
		query += " AND i.id IN (SELECT rowid FROM items_fts WHERE items_fts MATCH ?)"
		countQuery += " AND i.id IN (SELECT rowid FROM items_fts WHERE items_fts MATCH ?)"
		args = append(args, search+"*")
	}

	// Count total
	var total int
	if err := h.db.Get(&total, countQuery, args...); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	// Add sort and pagination
	sortColumns := map[string]string{
		"name": "i.name COLLATE NOCASE", "created_at": "i.created_at", "updated_at": "i.updated_at",
		"quantity": "i.quantity", "price": "i.price",
		"category": "i.category COLLATE NOCASE", "location": "c.name COLLATE NOCASE",
	}
	sortColumn, ok := sortColumns[sortBy]
	if !ok {
		sortColumn = "i.created_at"
	}
	// The id keeps pages stable when many rows share a value.
	query += " ORDER BY " + sortColumn + " " + sortOrder + ", i.id " + sortOrder + " LIMIT ? OFFSET ?"
	args = append(args, perPage, offset)

	var items []models.Item
	if err := h.db.Select(&items, query, args...); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	if len(items) > 0 {
		// Collect item IDs and container IDs for batch loading
		itemIDs := make([]int64, len(items))
		containerIDSet := map[int64]bool{}
		for i, item := range items {
			itemIDs[i] = item.ID
			if item.ContainerID != nil {
				containerIDSet[*item.ContainerID] = true
			}
		}

		// Batch-load tags for all items on this page
		tagQuery, tagArgs, _ := sqlx.In(
			`SELECT t.*, it.item_id FROM tags t JOIN item_tags it ON t.id = it.tag_id WHERE it.item_id IN (?)`,
			itemIDs,
		)
		tagQuery = h.db.Rebind(tagQuery)
		type tagRow struct {
			models.Tag
			ItemID int64 `db:"item_id"`
		}
		var tagRows []tagRow
		logQueryError(h.db.Select(&tagRows, tagQuery, tagArgs...))
		tagMap := map[int64][]models.Tag{}
		for _, tr := range tagRows {
			tagMap[tr.ItemID] = append(tagMap[tr.ItemID], tr.Tag)
		}

		// Batch-load primary images for all items on this page
		imgQuery, imgArgs, _ := sqlx.In(
			`SELECT * FROM images WHERE entity_type = 'item' AND entity_id IN (?) AND is_primary = 1`,
			itemIDs,
		)
		imgQuery = h.db.Rebind(imgQuery)
		var allImages []models.Image
		logQueryError(h.db.Select(&allImages, imgQuery, imgArgs...))
		imgMap := map[int64][]models.Image{}
		for _, img := range allImages {
			imgMap[img.EntityID] = append(imgMap[img.EntityID], img)
		}

		// Batch-load container hierarchy for breadcrumbs (single recursive CTE)
		breadcrumbMap := h.batchBuildBreadcrumbs(containerIDSet)

		// Assign batch results to items
		for i := range items {
			if tags, ok := tagMap[items[i].ID]; ok {
				items[i].Tags = tags
			} else {
				items[i].Tags = []models.Tag{}
			}
			if imgs, ok := imgMap[items[i].ID]; ok {
				items[i].Images = imgs
			}
			if items[i].ContainerID != nil {
				if bc, ok := breadcrumbMap[*items[i].ContainerID]; ok {
					items[i].ContainerBreadcrumb = bc
				}
			}
		}
	}

	if items == nil {
		items = []models.Item{}
	}

	return c.JSON(http.StatusOK, models.PaginatedResponse{
		Data:       items,
		Total:      total,
		Page:       page,
		PerPage:    perPage,
		TotalPages: int(math.Ceil(float64(total) / float64(perPage))),
	})
}

func (h *ItemHandler) Get(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	var item models.Item
	err = h.db.Get(&item, `SELECT i.*, c.name as container_name FROM items i 
		LEFT JOIN containers c ON i.container_id = c.id WHERE i.id = ?`, id)
	if err != nil {
		return echo.NewHTTPError(http.StatusNotFound, "item not found")
	}

	// Load tags
	tags, _ := h.getItemTags(id)
	item.Tags = tags

	// Load images
	var images []models.Image
	logQueryError(h.db.Select(&images, `SELECT * FROM images WHERE entity_type = 'item' AND entity_id = ?`, id))
	item.Images = images

	// Build container breadcrumb (location hierarchy)
	if item.ContainerID != nil {
		item.ContainerBreadcrumb = h.buildContainerBreadcrumb(*item.ContainerID)
	}

	return c.JSON(http.StatusOK, item)
}

func (h *ItemHandler) Create(c echo.Context) error {
	var item models.Item
	if err := c.Bind(&item); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	if item.Name == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "name is required")
	}
	if item.Quantity == 0 {
		item.Quantity = 1
	}
	if item.QuantityUnit == "" {
		item.QuantityUnit = "pcs"
	}
	if item.Currency == "" {
		item.Currency = "INR"
	}

	item.MissingSince = nil

	now := time.Now()
	result, err := h.db.Exec(`INSERT INTO items 
		(name, description, container_id, quantity, quantity_unit, quantity_min, 
		price, currency, purchase_date, expiry_date, warranty_expiry,
		product_url, barcode, sku, serial_number, category, sub_category, notes, icon, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		item.Name, item.Description, item.ContainerID, item.Quantity, item.QuantityUnit,
		item.QuantityMin, item.Price, item.Currency, item.PurchaseDate,
		item.ExpiryDate, item.WarrantyExpiry, item.ProductURL, item.Barcode, item.SKU,
		item.SerialNumber, item.Category, item.SubCategory, item.Notes, item.Icon, now, now)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	id, _ := result.LastInsertId()
	item.ID = id
	item.CreatedAt = now
	item.UpdatedAt = now

	// Handle tags if provided
	for _, tag := range item.Tags {
		h.attachTag(id, tag.Name, tag.Color)
	}

	return c.JSON(http.StatusCreated, item)
}

func (h *ItemHandler) Update(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	// Decode payload as a map to detect which fields were provided (partial updates)
	var payload map[string]interface{}
	if err := json.NewDecoder(c.Request().Body).Decode(&payload); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}

	// Load current item from DB
	var current models.Item
	if err := h.db.Get(&current, `SELECT * FROM items WHERE id = ?`, id); err != nil {
		return echo.NewHTTPError(http.StatusNotFound, "item not found")
	}

	// Helper to check presence in payload
	has := func(key string) bool {
		_, ok := payload[key]
		return ok
	}

	// Build merged item values: if payload provides the field, use it; otherwise preserve current
	merged := current
	if v, ok := payload["name"]; ok {
		if s, _ := v.(string); s != "" {
			merged.Name = s
		} else {
			merged.Name = ""
		}
	}
	if has("description") {
		if v, _ := payload["description"].(string); v != "" {
			merged.Description = &v
		} else {
			// allow clearing description via null or empty
			if payload["description"] == nil {
				merged.Description = nil
			} else {
				empty := ""
				merged.Description = &empty
			}
		}
	}
	if has("container_id") {
		if payload["container_id"] == nil {
			merged.ContainerID = nil
		} else if num, ok := payload["container_id"].(float64); ok {
			cid := int64(num)
			merged.ContainerID = &cid
		}
	}
	if has("quantity") {
		if num, ok := payload["quantity"].(float64); ok {
			merged.Quantity = num
		}
	}
	if has("quantity_unit") {
		if s, _ := payload["quantity_unit"].(string); s != "" {
			merged.QuantityUnit = s
		} else {
			merged.QuantityUnit = ""
		}
	}
	if has("quantity_min") {
		if payload["quantity_min"] == nil {
			merged.QuantityMin = nil
		} else if num, ok := payload["quantity_min"].(float64); ok {
			v := num
			merged.QuantityMin = &v
		}
	}
	if has("price") {
		if payload["price"] == nil {
			merged.Price = nil
		} else if num, ok := payload["price"].(float64); ok {
			v := num
			merged.Price = &v
		}
	}
	if has("currency") {
		if s, _ := payload["currency"].(string); s != "" {
			merged.Currency = s
		}
	}
	if has("purchase_date") {
		if v, _ := payload["purchase_date"].(string); v != "" {
			merged.PurchaseDate = &v
		} else {
			merged.PurchaseDate = nil
		}
	}
	if has("expiry_date") {
		if v, _ := payload["expiry_date"].(string); v != "" {
			merged.ExpiryDate = &v
		} else {
			merged.ExpiryDate = nil
		}
	}
	if has("warranty_expiry") {
		if v, _ := payload["warranty_expiry"].(string); v != "" {
			merged.WarrantyExpiry = &v
		} else {
			merged.WarrantyExpiry = nil
		}
	}
	if has("product_url") {
		if v, _ := payload["product_url"].(string); v != "" {
			merged.ProductURL = &v
		} else {
			merged.ProductURL = nil
		}
	}
	if has("barcode") {
		if v, _ := payload["barcode"].(string); v != "" {
			merged.Barcode = &v
		} else {
			merged.Barcode = nil
		}
	}
	if has("sku") {
		if v, _ := payload["sku"].(string); v != "" {
			merged.SKU = &v
		} else {
			merged.SKU = nil
		}
	}
	if has("serial_number") {
		if v, _ := payload["serial_number"].(string); v != "" {
			merged.SerialNumber = &v
		} else {
			merged.SerialNumber = nil
		}
	}
	if has("category") {
		if v, _ := payload["category"].(string); v != "" {
			merged.Category = &v
		} else {
			merged.Category = nil
		}
	}
	if has("sub_category") {
		if v, _ := payload["sub_category"].(string); v != "" {
			merged.SubCategory = &v
		} else {
			merged.SubCategory = nil
		}
	}
	if has("notes") {
		if v, _ := payload["notes"].(string); v != "" {
			merged.Notes = &v
		} else {
			merged.Notes = nil
		}
	}
	if has("icon") {
		if v, _ := payload["icon"].(string); v != "" {
			merged.Icon = &v
		} else {
			merged.Icon = nil
		}
	}

	now := time.Now()
	_, err = h.db.Exec(`UPDATE items SET 
		name = ?, description = ?, container_id = ?, quantity = ?, quantity_unit = ?,
		quantity_min = ?, price = ?, currency = ?, purchase_date = ?,
		expiry_date = ?, warranty_expiry = ?, product_url = ?, barcode = ?, sku = ?,
		serial_number = ?, category = ?, sub_category = ?, notes = ?, icon = ?, updated_at = ?
		WHERE id = ?`,
		merged.Name, merged.Description, merged.ContainerID, merged.Quantity, merged.QuantityUnit,
		merged.QuantityMin, merged.Price, merged.Currency, merged.PurchaseDate,
		merged.ExpiryDate, merged.WarrantyExpiry, merged.ProductURL, merged.Barcode, merged.SKU,
		merged.SerialNumber, merged.Category, merged.SubCategory, merged.Notes, merged.Icon, now, id)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	// Update tags only if provided in payload
	if _, ok := payload["tags"]; ok {
		// decode tags from payload
		if payload["tags"] == nil {
			logExecError(h.db.Exec(`DELETE FROM item_tags WHERE item_id = ?`, id))
		} else if tagsArr, ok := payload["tags"].([]interface{}); ok {
			// Only the difference is written, so the history shows what changed.
			keep := []string{""}
			for _, t := range tagsArr {
				if tagMap, ok := t.(map[string]interface{}); ok {
					name, _ := tagMap["name"].(string)
					color, _ := tagMap["color"].(string)
					h.attachTag(id, name, color)
					keep = append(keep, strings.TrimSpace(name))
				}
			}
			query, args, err := sqlx.In(`DELETE FROM item_tags WHERE item_id = ?
				AND tag_id NOT IN (SELECT id FROM tags WHERE name IN (?))`, id, keep)
			if err == nil {
				_, err = h.db.Exec(query, args...)
			}
			if err != nil {
				return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
			}
		}
	}

	// Return merged item
	if !sameID(current.ContainerID, merged.ContainerID) {
		merged.MissingSince = nil
	}
	merged.ID = id
	merged.UpdatedAt = now
	return c.JSON(http.StatusOK, merged)
}

func (h *ItemHandler) Delete(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	_, err = h.db.Exec(`UPDATE items SET archived = 1, updated_at = ? WHERE id = ?`, time.Now(), id)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	return c.NoContent(http.StatusNoContent)
}

func (h *ItemHandler) Move(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	var req models.MoveItemRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}

	// Get current container
	var currentContainerID *int64
	logQueryError(h.db.Get(&currentContainerID, `SELECT container_id FROM items WHERE id = ?`, id))

	// Record movement
	logExecError(h.db.Exec(`INSERT INTO item_movements (item_id, from_container_id, to_container_id, quantity_moved, notes)
		VALUES (?, ?, ?, ?, ?)`, id, currentContainerID, req.ToContainerID, req.Quantity, req.Notes))

	// Update item
	_, err = h.db.Exec(`UPDATE items SET container_id = ?, updated_at = ? WHERE id = ?`,
		req.ToContainerID, time.Now(), id)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	return c.JSON(http.StatusOK, map[string]string{"status": "moved"})
}

func (h *ItemHandler) History(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	var movements []models.ItemMovement
	err = h.db.Select(&movements, `SELECT m.*, 
		fc.name as from_container_name, tc.name as to_container_name
		FROM item_movements m
		LEFT JOIN containers fc ON m.from_container_id = fc.id
		LEFT JOIN containers tc ON m.to_container_id = tc.id
		WHERE m.item_id = ? ORDER BY m.moved_at DESC`, id)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	if movements == nil {
		movements = []models.ItemMovement{}
	}

	return c.JSON(http.StatusOK, movements)
}

func (h *ItemHandler) Categories(c echo.Context) error {
	var cats []string
	err := h.db.Select(&cats, `SELECT DISTINCT category FROM items WHERE category IS NOT NULL AND category != '' ORDER BY category`)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if cats == nil {
		cats = []string{}
	}
	return c.JSON(http.StatusOK, cats)
}

func (h *ItemHandler) SubCategories(c echo.Context) error {
	category := c.QueryParam("category")
	var subcats []string
	var err error
	if category != "" {
		err = h.db.Select(&subcats, `SELECT DISTINCT sub_category FROM items WHERE sub_category IS NOT NULL AND sub_category != '' AND category = ? ORDER BY sub_category`, category)
	} else {
		err = h.db.Select(&subcats, `SELECT DISTINCT sub_category FROM items WHERE sub_category IS NOT NULL AND sub_category != '' ORDER BY sub_category`)
	}
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if subcats == nil {
		subcats = []string{}
	}
	return c.JSON(http.StatusOK, subcats)
}

// attachTag links a tag to an item by name, creating the tag if needed.
func (h *ItemHandler) attachTag(itemID int64, name, color string) {
	name = strings.TrimSpace(name)
	if name == "" {
		return
	}
	if color == "" {
		color = "#6366f1"
	}
	logExecError(h.db.Exec(`INSERT OR IGNORE INTO tags (name, color) VALUES (?, ?)`, name, color))
	var tagID int64
	if err := h.db.Get(&tagID, `SELECT id FROM tags WHERE name = ?`, name); err != nil {
		return
	}
	logExecError(h.db.Exec(`INSERT OR IGNORE INTO item_tags (item_id, tag_id) VALUES (?, ?)`, itemID, tagID))
}

func (h *ItemHandler) getItemTags(itemID int64) ([]models.Tag, error) {
	var tags []models.Tag
	err := h.db.Select(&tags, `SELECT t.* FROM tags t 
		JOIN item_tags it ON t.id = it.tag_id WHERE it.item_id = ?`, itemID)
	if tags == nil {
		tags = []models.Tag{}
	}
	return tags, err
}

// buildContainerBreadcrumb walks up the container hierarchy to build a location path.
func (h *ItemHandler) buildContainerBreadcrumb(containerID int64) []models.BreadcrumbItem {
	var breadcrumb []models.BreadcrumbItem
	currentID := containerID

	for {
		var c struct {
			ID       int64  `db:"id"`
			Name     string `db:"name"`
			Type     string `db:"type"`
			ParentID *int64 `db:"parent_id"`
		}
		if err := h.db.Get(&c, `SELECT id, name, type, parent_id FROM containers WHERE id = ?`, currentID); err != nil {
			break
		}
		breadcrumb = append([]models.BreadcrumbItem{{
			ID:   c.ID,
			Name: c.Name,
			Type: c.Type,
		}}, breadcrumb...)

		if c.ParentID == nil {
			break
		}
		currentID = *c.ParentID
	}

	return breadcrumb
}

// batchBuildBreadcrumbs builds breadcrumbs for multiple container IDs in a single
// recursive CTE query, eliminating the N+1 problem when listing items.
func (h *ItemHandler) batchBuildBreadcrumbs(containerIDs map[int64]bool) map[int64][]models.BreadcrumbItem {
	result := make(map[int64][]models.BreadcrumbItem, len(containerIDs))
	if len(containerIDs) == 0 {
		return result
	}

	ids := make([]int64, 0, len(containerIDs))
	for id := range containerIDs {
		ids = append(ids, id)
	}

	// Load ALL containers into memory once (typically < 200 rows)
	type cRow struct {
		ID       int64  `db:"id"`
		Name     string `db:"name"`
		Type     string `db:"type"`
		ParentID *int64 `db:"parent_id"`
	}
	var containers []cRow
	logQueryError(h.db.Select(&containers, `SELECT id, name, type, parent_id FROM containers`))
	cMap := make(map[int64]cRow, len(containers))
	for _, c := range containers {
		cMap[c.ID] = c
	}

	// Walk up the hierarchy in memory for each unique container ID
	for _, cid := range ids {
		var breadcrumb []models.BreadcrumbItem
		cur := cid
		for depth := 0; depth < 20; depth++ { // Guard against cycles
			c, ok := cMap[cur]
			if !ok {
				break
			}
			breadcrumb = append([]models.BreadcrumbItem{{
				ID:   c.ID,
				Name: c.Name,
				Type: c.Type,
			}}, breadcrumb...)
			if c.ParentID == nil {
				break
			}
			cur = *c.ParentID
		}
		result[cid] = breadcrumb
	}

	return result
}
