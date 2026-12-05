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

type ContainerHandler struct {
	db *sqlx.DB
}

func NewContainerHandler(db *sqlx.DB) *ContainerHandler {
	return &ContainerHandler{db: db}
}

func (h *ContainerHandler) List(c echo.Context) error {
	flat := c.QueryParam("flat") == "true"
	parentID := c.QueryParam("parent_id")

	// Segment filtering
	includeAll := c.QueryParam("include_all") == "true"
	segmentIDStr := c.QueryParam("segment_id")

	segmentFilter := ""
	segmentArgs := []interface{}{}
	if !includeAll {
		if segmentIDStr != "" {
			sid, _ := strconv.ParseInt(segmentIDStr, 10, 64)
			segmentFilter = ` AND COALESCE(c.segment_id, (
				WITH RECURSIVE ancestors(cid, pid, sid) AS (
					SELECT id, parent_id, segment_id FROM containers WHERE id = c.id
					UNION ALL
					SELECT p.id, p.parent_id, p.segment_id FROM containers p JOIN ancestors a ON p.id = a.pid WHERE a.sid IS NULL
				) SELECT sid FROM ancestors WHERE sid IS NOT NULL LIMIT 1
			)) = ?`
			segmentArgs = append(segmentArgs, sid)
		} else {
			segmentFilter = ` AND COALESCE(c.segment_id, (
				WITH RECURSIVE ancestors(cid, pid, sid) AS (
					SELECT id, parent_id, segment_id FROM containers WHERE id = c.id
					UNION ALL
					SELECT p.id, p.parent_id, p.segment_id FROM containers p JOIN ancestors a ON p.id = a.pid WHERE a.sid IS NULL
				) SELECT sid FROM ancestors WHERE sid IS NOT NULL LIMIT 1
			)) IS NULL`
		}
	}

	if flat {
		var containers []models.Container
		query := `SELECT c.*, f.name as floor_name, p.name as parent_name, s.name as segment_name,
			(SELECT COUNT(*) FROM items WHERE container_id IN (
				WITH RECURSIVE descendants(id) AS (
					SELECT id FROM containers WHERE id = c.id
					UNION ALL
					SELECT containers.id FROM containers JOIN descendants d ON containers.parent_id = d.id
				)
				SELECT id FROM descendants
			) AND archived = 0) as item_count,
			(SELECT COUNT(*) FROM containers WHERE parent_id = c.id AND archived = 0) as child_count
			FROM containers c
			LEFT JOIN floors f ON c.floor_id = f.id
			LEFT JOIN containers p ON c.parent_id = p.id
			LEFT JOIN segments s ON c.segment_id = s.id
			WHERE c.archived = 0` + segmentFilter
		args := append([]interface{}{}, segmentArgs...)

		if parentID != "" {
			pid, _ := strconv.ParseInt(parentID, 10, 64)
			query += " AND c.parent_id = ?"
			args = append(args, pid)
		}

		query += " ORDER BY c.name"
		if err := h.db.Select(&containers, query, args...); err != nil {
			return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
		}
		if containers == nil {
			containers = []models.Container{}
		}
		return c.JSON(http.StatusOK, containers)
	}

	// Tree view – load all containers once and build tree in memory
	var all []models.Container
	err := h.db.Select(&all, `SELECT c.*, f.name as floor_name, s.name as segment_name,
		(SELECT COUNT(*) FROM items WHERE container_id = c.id AND archived = 0) as item_count,
		(SELECT COUNT(*) FROM containers WHERE parent_id = c.id AND archived = 0) as child_count
		FROM containers c
		LEFT JOIN floors f ON c.floor_id = f.id
		LEFT JOIN segments s ON c.segment_id = s.id
		WHERE c.archived = 0`+segmentFilter+` ORDER BY c.name`, segmentArgs...)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, buildTreeInMemory(all))
}

func buildTreeInMemory(all []models.Container) []models.Container {
	byParent := map[int64][]models.Container{}
	var roots []models.Container
	for _, c := range all {
		if c.ParentID == nil {
			roots = append(roots, c)
		} else {
			byParent[*c.ParentID] = append(byParent[*c.ParentID], c)
		}
	}
	var attach func(nodes []models.Container) []models.Container
	attach = func(nodes []models.Container) []models.Container {
		for i := range nodes {
			if children, ok := byParent[nodes[i].ID]; ok {
				nodes[i].Children = attach(children)
			} else {
				nodes[i].Children = []models.Container{}
			}
		}
		return nodes
	}
	if roots == nil {
		roots = []models.Container{}
	}
	return attach(roots)
}

func (h *ContainerHandler) Get(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	var container models.Container
	err = h.db.Get(&container, `SELECT c.*, f.name as floor_name, p.name as parent_name, s.name as segment_name,
		(SELECT COUNT(*) FROM items WHERE container_id IN (
			WITH RECURSIVE descendants(id) AS (
				SELECT id FROM containers WHERE id = c.id
				UNION ALL
				SELECT containers.id FROM containers JOIN descendants d ON containers.parent_id = d.id
			)
			SELECT id FROM descendants
		) AND archived = 0) as item_count,
		(SELECT COUNT(*) FROM containers WHERE parent_id = c.id AND archived = 0) as child_count
		FROM containers c
		LEFT JOIN floors f ON c.floor_id = f.id
		LEFT JOIN containers p ON c.parent_id = p.id
		LEFT JOIN segments s ON c.segment_id = s.id
		WHERE c.id = ?`, id)
	if err != nil {
		return echo.NewHTTPError(http.StatusNotFound, "container not found")
	}

	// Load children
	var children []models.Container
	logQueryError(h.db.Select(&children, `SELECT c.*, 
		(SELECT COUNT(*) FROM items WHERE container_id IN (
			WITH RECURSIVE descendants(id) AS (
				SELECT id FROM containers WHERE id = c.id
				UNION ALL
				SELECT containers.id FROM containers JOIN descendants d ON containers.parent_id = d.id
			)
			SELECT id FROM descendants
		) AND archived = 0) as item_count,
		(SELECT COUNT(*) FROM containers WHERE parent_id = c.id AND archived = 0) as child_count
		FROM containers c WHERE c.parent_id = ? AND c.archived = 0 ORDER BY c.name`, id))
	if children == nil {
		children = []models.Container{}
	}
	container.Children = children

	// Load items
	var items []models.Item
	logQueryError(h.db.Select(&items, `SELECT * FROM items WHERE container_id = ? AND archived = 0 ORDER BY name`, id))
	if items == nil {
		items = []models.Item{}
	}
	container.Items = items

	// Build breadcrumb
	container.Breadcrumb = h.buildBreadcrumb(id)

	return c.JSON(http.StatusOK, container)
}

func (h *ContainerHandler) buildBreadcrumb(containerID int64) []models.BreadcrumbItem {
	var breadcrumb []models.BreadcrumbItem
	currentID := containerID

	for {
		var container struct {
			ID       int64  `db:"id"`
			Name     string `db:"name"`
			Type     string `db:"type"`
			ParentID *int64 `db:"parent_id"`
		}
		err := h.db.Get(&container, `SELECT id, name, type, parent_id FROM containers WHERE id = ?`, currentID)
		if err != nil {
			break
		}
		breadcrumb = append([]models.BreadcrumbItem{{
			ID:   container.ID,
			Name: container.Name,
			Type: container.Type,
		}}, breadcrumb...)

		if container.ParentID == nil {
			break
		}
		currentID = *container.ParentID
	}

	return breadcrumb
}

func (h *ContainerHandler) Create(c echo.Context) error {
	var container models.Container
	if err := c.Bind(&container); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	// Type-based validation
	if container.Type == "" {
		container.Type = "room"
	}
	if isRoom(container.Type) && restricted(c) {
		return errFloorsAndRooms()
	}
	switch container.Type {
	case "box":
		// Box: code is required, name is optional (auto-set to code if blank)
		if container.Code == nil || *container.Code == "" {
			return echo.NewHTTPError(http.StatusBadRequest, "code is required for boxes")
		}
		if container.Name == "" {
			container.Name = *container.Code
		}
	case "shelf":
		// Shelf: either name or code required
		codeEmpty := container.Code == nil || *container.Code == ""
		if container.Name == "" && codeEmpty {
			return echo.NewHTTPError(http.StatusBadRequest, "name or code is required for shelves")
		}
		if container.Name == "" {
			container.Name = *container.Code
		}
	default:
		if container.Name == "" {
			return echo.NewHTTPError(http.StatusBadRequest, "name is required")
		}
	}
	if container.Color == "" {
		container.Color = "#6366f1"
	}
	container.SegmentID = zeroToNil(container.SegmentID)
	container.ParentID = zeroToNil(container.ParentID)
	container.FloorID = zeroToNil(container.FloorID)
	// An empty code must be stored as NULL, otherwise the UNIQUE constraint
	// allows only one container without a code.
	container.Code = emptyToNil(container.Code)

	container.MissingSince = nil

	now := time.Now()
	result, err := h.db.Exec(`INSERT INTO containers 
		(name, type, description, parent_id, floor_id, code,
		map_x, map_y, color, notes, icon, segment_id, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		container.Name, container.Type, container.Description, container.ParentID,
		container.FloorID, container.Code,
		container.MapX, container.MapY, container.Color, container.Notes, container.Icon, container.SegmentID, now, now)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	id, _ := result.LastInsertId()
	container.ID = id
	container.CreatedAt = now
	container.UpdatedAt = now

	return c.JSON(http.StatusCreated, container)
}

// Update applies a partial update. Keys that are absent keep their value; a key
// sent as null or "" (0 for IDs) clears the field.
func (h *ContainerHandler) Update(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	// Fetch existing container
	var existing models.Container
	err = h.db.Get(&existing, `SELECT * FROM containers WHERE id = ?`, id)
	if err != nil {
		return echo.NewHTTPError(http.StatusNotFound, "container not found")
	}

	var payload map[string]json.RawMessage
	if err := json.NewDecoder(c.Request().Body).Decode(&payload); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}

	wasRoom := isRoom(existing.Type)
	previousParent := existing.ParentID
	previousFloor := existing.FloorID

	// name, type and color are mandatory: empty values leave them unchanged.
	for key, dst := range map[string]*string{"name": &existing.Name, "type": &existing.Type, "color": &existing.Color} {
		var v *string
		if err := patchField(payload, key, &v); err != nil {
			return err
		}
		if v != nil && *v != "" {
			*dst = *v
		}
	}
	for key, dst := range map[string]**string{"description": &existing.Description, "code": &existing.Code, "notes": &existing.Notes, "icon": &existing.Icon} {
		if err := patchField(payload, key, dst); err != nil {
			return err
		}
		*dst = emptyToNil(*dst)
	}
	for key, dst := range map[string]**int64{"parent_id": &existing.ParentID, "floor_id": &existing.FloorID, "segment_id": &existing.SegmentID} {
		if err := patchField(payload, key, dst); err != nil {
			return err
		}
		*dst = zeroToNil(*dst)
	}
	for key, dst := range map[string]**float64{"map_x": &existing.MapX, "map_y": &existing.MapY} {
		if err := patchField(payload, key, dst); err != nil {
			return err
		}
	}

	// A pin belongs to one floor plan, so it does not follow a move to another
	// floor unless the same request places it there.
	if _, placed := payload["map_x"]; !placed && !sameID(previousFloor, existing.FloorID) {
		existing.MapX, existing.MapY = nil, nil
	}

	if _, sent := payload["parent_id"]; sent && !sameID(previousParent, existing.ParentID) {
		existing.MissingSince = nil
	}

	// Turning something into a room, or a room into something else, adds or
	// removes a room.
	if isRoom(existing.Type) != wasRoom && restricted(c) {
		return errFloorsAndRooms()
	}

	_, codeSent := payload["code"]
	if codeSent && existing.Type == "box" && existing.Code == nil {
		return echo.NewHTTPError(http.StatusBadRequest, "code is required for boxes")
	}
	if _, sent := payload["parent_id"]; sent && existing.ParentID != nil {
		if err := h.checkParent(id, *existing.ParentID); err != nil {
			return err
		}
	}

	now := time.Now()
	_, err = h.db.Exec(`UPDATE containers SET 
		name = ?, type = ?, description = ?, parent_id = ?, floor_id = ?,
		code = ?, map_x = ?, map_y = ?, color = ?, notes = ?, icon = ?, segment_id = ?, updated_at = ?
		WHERE id = ?`,
		existing.Name, existing.Type, existing.Description, existing.ParentID,
		existing.FloorID, existing.Code,
		existing.MapX, existing.MapY, existing.Color, existing.Notes, existing.Icon, existing.SegmentID, now, id)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	existing.ID = id
	existing.UpdatedAt = now
	return c.JSON(http.StatusOK, existing)
}

// patchField decodes payload[key] into dst when the key is present. JSON null
// sets *dst to nil.
func patchField[T any](payload map[string]json.RawMessage, key string, dst **T) error {
	raw, ok := payload[key]
	if !ok {
		return nil
	}
	var v *T
	if err := json.Unmarshal(raw, &v); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid value for "+key)
	}
	*dst = v
	return nil
}

func emptyToNil(s *string) *string {
	if s != nil && *s == "" {
		return nil
	}
	return s
}

func zeroToNil(n *int64) *int64 {
	if n != nil && *n == 0 {
		return nil
	}
	return n
}

// checkParent rejects a parent that is missing, the container itself, or one of
// its descendants (which would detach the whole subtree into a loop).
func (h *ContainerHandler) checkParent(id, parentID int64) error {
	seen := map[int64]bool{}
	for cur := &parentID; cur != nil && !seen[*cur]; {
		if *cur == id {
			return echo.NewHTTPError(http.StatusBadRequest, "a container cannot be placed inside itself")
		}
		seen[*cur] = true
		var next *int64
		if err := h.db.Get(&next, `SELECT parent_id FROM containers WHERE id = ?`, *cur); err != nil {
			return echo.NewHTTPError(http.StatusBadRequest, "parent container not found")
		}
		cur = next
	}
	return nil
}

func (h *ContainerHandler) Delete(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	if restricted(c) {
		var containerType string
		if err := h.db.Get(&containerType, `SELECT type FROM containers WHERE id = ?`, id); err == nil && isRoom(containerType) {
			return errFloorsAndRooms()
		}
	}

	// Check for children
	var childCount int
	if err := h.db.Get(&childCount, `SELECT COUNT(*) FROM containers WHERE parent_id = ? AND archived = 0`, id); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if childCount > 0 {
		return echo.NewHTTPError(http.StatusConflict, "container has children, move or delete them first")
	}

	_, err = h.db.Exec(`UPDATE containers SET archived = 1, updated_at = ? WHERE id = ?`, time.Now(), id)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	return c.NoContent(http.StatusNoContent)
}

func (h *ContainerHandler) GetItems(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	recursive := c.QueryParam("recursive") == "true"

	var items []models.Item
	if recursive {
		// Get all container IDs in subtree
		ids := h.getSubtreeIDs(id)
		if len(ids) == 0 {
			return c.JSON(http.StatusOK, []models.Item{})
		}
		query, args, _ := sqlx.In(`SELECT * FROM items WHERE container_id IN (?) AND archived = 0 ORDER BY name`, ids)
		query = h.db.Rebind(query)
		logQueryError(h.db.Select(&items, query, args...))
	} else {
		logQueryError(h.db.Select(&items, `SELECT * FROM items WHERE container_id = ? AND archived = 0 ORDER BY name`, id))
	}

	if items == nil {
		items = []models.Item{}
	}
	if err := attachPrimaryImages(h.db, items); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, items)
}

func (h *ContainerHandler) getSubtreeIDs(rootID int64) []int64 {
	ids := []int64{rootID}
	var childIDs []int64
	logQueryError(h.db.Select(&childIDs, `SELECT id FROM containers WHERE parent_id = ? AND archived = 0`, rootID))
	for _, cid := range childIDs {
		ids = append(ids, h.getSubtreeIDs(cid)...)
	}
	return ids
}
