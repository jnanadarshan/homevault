package handlers

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"
	"github.com/rs/zerolog/log"
)

// SyncHandler processes batched offline mutations from PWA clients.
type SyncHandler struct {
	db *sqlx.DB
}

func NewSyncHandler(db *sqlx.DB) *SyncHandler {
	return &SyncHandler{db: db}
}

// SyncRequest is the body the client POSTs.
type SyncRequest struct {
	ClientID   string          `json:"client_id"`
	Operations []SyncOperation `json:"operations"`
}

// SyncOperation describes a single create/update/delete from the client.
type SyncOperation struct {
	OpID            string          `json:"op_id"`
	EntityType      string          `json:"entity_type"`
	EntityID        int64           `json:"entity_id"` // 0 for CREATE
	Operation       string          `json:"operation"` // CREATE | UPDATE | DELETE
	Payload         json.RawMessage `json:"payload"`
	ClientUpdatedAt int64           `json:"client_updated_at"` // ms since epoch
}

// SyncResponse is returned to the client.
type SyncResponse struct {
	Applied       []string     `json:"applied"`
	Rejected      []RejectedOp `json:"rejected"`
	Created       []CreatedRef `json:"created"` // server-assigned IDs for CREATE ops
	ServerUpdates interface{}  `json:"server_updates"`
}

// RejectedOp explains why an operation was not applied.
type RejectedOp struct {
	OpID   string `json:"op_id"`
	Reason string `json:"reason"`
}

// CreatedRef maps a client op_id to the server-assigned entity ID.
type CreatedRef struct {
	OpID     string `json:"op_id"`
	EntityID int64  `json:"entity_id"`
}

// allowedEntityTypes is the set of entity types the sync handler accepts.
// This whitelist prevents processing of unknown/unexpected entity types.
var allowedEntityTypes = map[string]bool{
	"item": true, "container": true, "floor": true, "segment": true, "tag": true,
}

// Sync handles POST /api/v1/sync — batch LWW sync from PWA clients.
func (h *SyncHandler) Sync(c echo.Context) error {
	var req SyncRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
	}

	// Sanitize client_id: non-empty, max 64 chars, alphanumeric+hyphens only.
	req.ClientID = strings.TrimSpace(req.ClientID)
	if req.ClientID == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "client_id is required")
	}
	if len(req.ClientID) > 64 {
		return echo.NewHTTPError(http.StatusBadRequest, "client_id too long (max 64 chars)")
	}
	for _, ch := range req.ClientID {
		letterOrDigit := (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9')
		if !letterOrDigit && ch != '-' && ch != '_' {
			return echo.NewHTTPError(http.StatusBadRequest, "client_id contains invalid characters")
		}
	}

	if len(req.Operations) == 0 {
		return c.JSON(http.StatusOK, SyncResponse{
			Applied:  []string{},
			Rejected: []RejectedOp{},
			Created:  []CreatedRef{},
		})
	}

	// Cap batch size to prevent abuse.
	if len(req.Operations) > 500 {
		return echo.NewHTTPError(http.StatusBadRequest, "too many operations (max 500 per request)")
	}

	resp := SyncResponse{
		Applied:  make([]string, 0, len(req.Operations)),
		Rejected: make([]RejectedOp, 0),
		Created:  make([]CreatedRef, 0),
	}

	for _, op := range req.Operations {
		op.OpID = strings.TrimSpace(op.OpID)
		if op.OpID == "" || len(op.OpID) > 128 {
			resp.Rejected = append(resp.Rejected, RejectedOp{OpID: op.OpID, Reason: "invalid op_id"})
			continue
		}

		if !allowedEntityTypes[op.EntityType] {
			resp.Rejected = append(resp.Rejected, RejectedOp{OpID: op.OpID, Reason: "unknown entity_type"})
			continue
		}

		op.Operation = strings.ToUpper(op.Operation)
		if op.Operation != "CREATE" && op.Operation != "UPDATE" && op.Operation != "DELETE" {
			resp.Rejected = append(resp.Rejected, RejectedOp{OpID: op.OpID, Reason: "operation must be CREATE, UPDATE, or DELETE"})
			continue
		}

		// Skip already-applied operations (replay protection).
		var exists int
		_ = h.db.Get(&exists, `SELECT COUNT(*) FROM sync_log WHERE op_id = ?`, op.OpID)
		if exists > 0 {
			resp.Applied = append(resp.Applied, op.OpID) // idempotent acknowledgement
			continue
		}

		// Each operation is its own batch, so one delete is restored on its own.
		if _, err := h.db.Exec(`UPDATE audit_context SET actor = ?, batch = ? WHERE id = 1`,
			actorOf(c)+" (offline sync)", newBatch()); err != nil {
			resp.Rejected = append(resp.Rejected, RejectedOp{OpID: op.OpID, Reason: "cannot record the change"})
			continue
		}
		if restricted(c) {
			if err := h.authorize(op); err != nil {
				resp.Rejected = append(resp.Rejected, RejectedOp{OpID: op.OpID, Reason: "only an admin can add or delete floors and rooms"})
				continue
			}
		}
		serverID, err := h.applyOperation(op, req.ClientID)
		if err != nil {
			resp.Rejected = append(resp.Rejected, RejectedOp{OpID: op.OpID, Reason: err.Error()})
			continue
		}

		resp.Applied = append(resp.Applied, op.OpID)
		if op.Operation == "CREATE" && serverID > 0 {
			resp.Created = append(resp.Created, CreatedRef{OpID: op.OpID, EntityID: serverID})
		}

		// Record in audit log (best-effort; non-fatal if it fails).
		finalID := serverID
		if finalID == 0 {
			finalID = op.EntityID
		}
		if _, logErr := h.db.Exec(
			`INSERT OR IGNORE INTO sync_log (op_id, client_id, entity_type, entity_id, operation, client_updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
			op.OpID, req.ClientID, op.EntityType, finalID, op.Operation, op.ClientUpdatedAt,
		); logErr != nil {
			log.Warn().Err(logErr).Str("op_id", op.OpID).Msg("sync_log insert failed")
		}
	}

	return c.JSON(http.StatusOK, resp)
}

// Bootstrap handles GET /api/v1/sync/bootstrap — returns all entity data for
// the initial client sync. Clients store this in their local SQLite DB.
func (h *SyncHandler) Bootstrap(c echo.Context) error {
	type bootstrapResp struct {
		Items      []bootstrapItem      `json:"items"`
		Containers []bootstrapContainer `json:"containers"`
		Floors     []bootstrapFloor     `json:"floors"`
		Segments   []bootstrapSegment   `json:"segments"`
		Tags       []bootstrapTag       `json:"tags"`
		SyncedAt   int64                `json:"synced_at"`
	}

	var resp bootstrapResp
	resp.SyncedAt = time.Now().UnixMilli()

	if err := h.db.Select(&resp.Items, `SELECT id, name, description, container_id, quantity, quantity_unit, quantity_min, price, currency, purchase_date, expiry_date, warranty_expiry, product_url, barcode, sku, serial_number, category, sub_category, notes, icon, archived, created_at, updated_at, client_id, client_updated_at FROM items WHERE archived = 0`); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if resp.Items == nil {
		resp.Items = []bootstrapItem{}
	}

	if err := h.db.Select(&resp.Containers, `SELECT id, name, type, description, parent_id, floor_id, segment_id, code, color, notes, icon, archived, created_at, updated_at, client_id, client_updated_at FROM containers WHERE archived = 0`); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if resp.Containers == nil {
		resp.Containers = []bootstrapContainer{}
	}

	if err := h.db.Select(&resp.Floors, `SELECT id, name, level, created_at, client_id, client_updated_at FROM floors`); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if resp.Floors == nil {
		resp.Floors = []bootstrapFloor{}
	}

	if err := h.db.Select(&resp.Segments, `SELECT id, name, icon, color, description, created_at, client_id, client_updated_at FROM segments`); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if resp.Segments == nil {
		resp.Segments = []bootstrapSegment{}
	}

	if err := h.db.Select(&resp.Tags, `SELECT id, name, color, client_id, client_updated_at FROM tags`); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if resp.Tags == nil {
		resp.Tags = []bootstrapTag{}
	}

	return c.JSON(http.StatusOK, resp)
}

// authorize applies the floor and room rules to an operation from a non-admin.
func (h *SyncHandler) authorize(op SyncOperation) error {
	switch op.EntityType {
	case "floor":
		if op.Operation != "UPDATE" {
			return errFloorsAndRooms()
		}
	case "container":
		var p syncContainerPayload
		if op.Operation != "DELETE" {
			if err := json.Unmarshal(op.Payload, &p); err != nil {
				return err
			}
		}
		if op.Operation == "CREATE" {
			if p.Type == "" || isRoom(p.Type) { // the default type is room
				return errFloorsAndRooms()
			}
			return nil
		}
		var current struct {
			Type     string `db:"type"`
			Archived bool   `db:"archived"`
		}
		if err := h.db.Get(&current, `SELECT type, archived FROM containers WHERE id = ?`, op.EntityID); err != nil {
			return nil // nothing there to protect; the operation will conflict
		}
		wasRoom := isRoom(current.Type)
		if op.Operation == "DELETE" && wasRoom ||
			op.Operation == "UPDATE" && (isRoom(p.Type) != wasRoom || wasRoom && p.Archived != current.Archived) {
			return errFloorsAndRooms()
		}
	}
	return nil
}

// ── Operation dispatcher ─────────────────────────────────────────────────────

func (h *SyncHandler) applyOperation(op SyncOperation, clientID string) (int64, error) {
	switch op.EntityType {
	case "item":
		return h.syncItem(op, clientID)
	case "container":
		return h.syncContainer(op, clientID)
	case "floor":
		return h.syncFloor(op, clientID)
	case "segment":
		return h.syncSegment(op, clientID)
	case "tag":
		return h.syncTag(op, clientID)
	}
	return 0, echo.NewHTTPError(http.StatusBadRequest, "unknown entity_type")
}

// ── Item sync ────────────────────────────────────────────────────────────────

type syncItemPayload struct {
	Name           string   `json:"name"`
	Description    *string  `json:"description"`
	ContainerID    *int64   `json:"container_id"`
	Quantity       float64  `json:"quantity"`
	QuantityUnit   string   `json:"quantity_unit"`
	QuantityMin    *float64 `json:"quantity_min"`
	Price          *float64 `json:"price"`
	Currency       string   `json:"currency"`
	PurchaseDate   *string  `json:"purchase_date"`
	ExpiryDate     *string  `json:"expiry_date"`
	WarrantyExpiry *string  `json:"warranty_expiry"`
	ProductURL     *string  `json:"product_url"`
	Barcode        *string  `json:"barcode"`
	SKU            *string  `json:"sku"`
	SerialNumber   *string  `json:"serial_number"`
	Category       *string  `json:"category"`
	SubCategory    *string  `json:"sub_category"`
	Notes          *string  `json:"notes"`
	Icon           *string  `json:"icon"`
	Archived       bool     `json:"archived"`
}

func (h *SyncHandler) syncItem(op SyncOperation, clientID string) (int64, error) {
	now := time.Now()

	switch op.Operation {
	case "CREATE":
		var p syncItemPayload
		if err := json.Unmarshal(op.Payload, &p); err != nil {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "invalid item payload")
		}
		if strings.TrimSpace(p.Name) == "" {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "item name is required")
		}
		if p.Quantity == 0 {
			p.Quantity = 1
		}
		if p.QuantityUnit == "" {
			p.QuantityUnit = "pcs"
		}
		if p.Currency == "" {
			p.Currency = "INR"
		}
		result, err := h.db.Exec(
			`INSERT INTO items (name, description, container_id, quantity, quantity_unit, quantity_min, price, currency, purchase_date, expiry_date, warranty_expiry, product_url, barcode, sku, serial_number, category, sub_category, notes, icon, archived, created_at, updated_at, client_id, client_updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			p.Name, p.Description, p.ContainerID, p.Quantity, p.QuantityUnit, p.QuantityMin,
			p.Price, p.Currency, p.PurchaseDate, p.ExpiryDate, p.WarrantyExpiry,
			p.ProductURL, p.Barcode, p.SKU, p.SerialNumber, p.Category, p.SubCategory,
			p.Notes, p.Icon, p.Archived, now, now, clientID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to create item")
		}
		id, _ := result.LastInsertId()
		return id, nil

	case "UPDATE":
		if op.EntityID <= 0 {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "entity_id required for UPDATE")
		}
		var p syncItemPayload
		if err := json.Unmarshal(op.Payload, &p); err != nil {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "invalid item payload")
		}
		// LWW: only apply if incoming timestamp is strictly newer.
		result, err := h.db.Exec(
			`UPDATE items SET name=?, description=?, container_id=?, quantity=?, quantity_unit=?, quantity_min=?, price=?, currency=?, purchase_date=?, expiry_date=?, warranty_expiry=?, product_url=?, barcode=?, sku=?, serial_number=?, category=?, sub_category=?, notes=?, icon=?, archived=?, updated_at=?, client_id=?, client_updated_at=? WHERE id=? AND client_updated_at < ?`,
			p.Name, p.Description, p.ContainerID, p.Quantity, p.QuantityUnit, p.QuantityMin,
			p.Price, p.Currency, p.PurchaseDate, p.ExpiryDate, p.WarrantyExpiry,
			p.ProductURL, p.Barcode, p.SKU, p.SerialNumber, p.Category, p.SubCategory,
			p.Notes, p.Icon, p.Archived, now, clientID, op.ClientUpdatedAt,
			op.EntityID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to update item")
		}
		if rows, _ := result.RowsAffected(); rows == 0 {
			return 0, echo.NewHTTPError(http.StatusConflict, "conflict: server has a newer or equal version")
		}
		return op.EntityID, nil

	case "DELETE":
		if op.EntityID <= 0 {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "entity_id required for DELETE")
		}
		result, err := h.db.Exec(
			`UPDATE items SET archived=1, updated_at=?, client_id=?, client_updated_at=? WHERE id=? AND client_updated_at <= ?`,
			now, clientID, op.ClientUpdatedAt, op.EntityID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to delete item")
		}
		if rows, _ := result.RowsAffected(); rows == 0 {
			return 0, echo.NewHTTPError(http.StatusConflict, "conflict: server has a newer version; delete rejected")
		}
		return op.EntityID, nil
	}
	return 0, nil
}

// ── Container sync ───────────────────────────────────────────────────────────

type syncContainerPayload struct {
	Name        string  `json:"name"`
	Type        string  `json:"type"`
	Description *string `json:"description"`
	ParentID    *int64  `json:"parent_id"`
	FloorID     *int64  `json:"floor_id"`
	SegmentID   *int64  `json:"segment_id"`
	Code        *string `json:"code"`
	Color       string  `json:"color"`
	Notes       *string `json:"notes"`
	Icon        *string `json:"icon"`
	Archived    bool    `json:"archived"`
}

func (h *SyncHandler) syncContainer(op SyncOperation, clientID string) (int64, error) {
	now := time.Now()

	switch op.Operation {
	case "CREATE":
		var p syncContainerPayload
		if err := json.Unmarshal(op.Payload, &p); err != nil {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "invalid container payload")
		}
		if strings.TrimSpace(p.Name) == "" {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "container name is required")
		}
		if p.Type == "" {
			p.Type = "room"
		}
		if p.Color == "" {
			p.Color = "#6366f1"
		}
		result, err := h.db.Exec(
			`INSERT INTO containers (name, type, description, parent_id, floor_id, segment_id, code, color, notes, icon, archived, created_at, updated_at, client_id, client_updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			p.Name, p.Type, p.Description, p.ParentID, p.FloorID, p.SegmentID, p.Code, p.Color, p.Notes, p.Icon, p.Archived, now, now, clientID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to create container")
		}
		id, _ := result.LastInsertId()
		return id, nil

	case "UPDATE":
		if op.EntityID <= 0 {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "entity_id required for UPDATE")
		}
		var p syncContainerPayload
		if err := json.Unmarshal(op.Payload, &p); err != nil {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "invalid container payload")
		}
		result, err := h.db.Exec(
			`UPDATE containers SET name=?, type=?, description=?, parent_id=?, floor_id=?, segment_id=?, code=?, color=?, notes=?, icon=?, archived=?, updated_at=?, client_id=?, client_updated_at=? WHERE id=? AND client_updated_at < ?`,
			p.Name, p.Type, p.Description, p.ParentID, p.FloorID, p.SegmentID, p.Code, p.Color, p.Notes, p.Icon, p.Archived, now, clientID, op.ClientUpdatedAt,
			op.EntityID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to update container")
		}
		if rows, _ := result.RowsAffected(); rows == 0 {
			return 0, echo.NewHTTPError(http.StatusConflict, "conflict: server has a newer or equal version")
		}
		return op.EntityID, nil

	case "DELETE":
		if op.EntityID <= 0 {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "entity_id required for DELETE")
		}
		result, err := h.db.Exec(
			`UPDATE containers SET archived=1, updated_at=?, client_id=?, client_updated_at=? WHERE id=? AND client_updated_at <= ?`,
			now, clientID, op.ClientUpdatedAt, op.EntityID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to delete container")
		}
		if rows, _ := result.RowsAffected(); rows == 0 {
			return 0, echo.NewHTTPError(http.StatusConflict, "conflict: server has a newer version; delete rejected")
		}
		return op.EntityID, nil
	}
	return 0, nil
}

// ── Floor sync ───────────────────────────────────────────────────────────────

type syncFloorPayload struct {
	Name  string `json:"name"`
	Level int    `json:"level"`
}

func (h *SyncHandler) syncFloor(op SyncOperation, clientID string) (int64, error) {
	now := time.Now()

	switch op.Operation {
	case "CREATE":
		var p syncFloorPayload
		if err := json.Unmarshal(op.Payload, &p); err != nil {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "invalid floor payload")
		}
		if strings.TrimSpace(p.Name) == "" {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "floor name is required")
		}
		result, err := h.db.Exec(
			`INSERT INTO floors (name, level, created_at, client_id, client_updated_at) VALUES (?, ?, ?, ?, ?)`,
			p.Name, p.Level, now, clientID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to create floor")
		}
		id, _ := result.LastInsertId()
		return id, nil

	case "UPDATE":
		if op.EntityID <= 0 {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "entity_id required for UPDATE")
		}
		var p syncFloorPayload
		if err := json.Unmarshal(op.Payload, &p); err != nil {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "invalid floor payload")
		}
		result, err := h.db.Exec(
			`UPDATE floors SET name=?, level=?, client_id=?, client_updated_at=? WHERE id=? AND client_updated_at < ?`,
			p.Name, p.Level, clientID, op.ClientUpdatedAt, op.EntityID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to update floor")
		}
		if rows, _ := result.RowsAffected(); rows == 0 {
			return 0, echo.NewHTTPError(http.StatusConflict, "conflict: server has a newer or equal version")
		}
		return op.EntityID, nil

	case "DELETE":
		if op.EntityID <= 0 {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "entity_id required for DELETE")
		}
		result, err := h.db.Exec(
			`DELETE FROM floors WHERE id=? AND client_updated_at <= ?`,
			op.EntityID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to delete floor")
		}
		if rows, _ := result.RowsAffected(); rows == 0 {
			return 0, echo.NewHTTPError(http.StatusConflict, "conflict: server has a newer version; delete rejected")
		}
		return op.EntityID, nil
	}
	return 0, nil
}

// ── Segment sync ─────────────────────────────────────────────────────────────

type syncSegmentPayload struct {
	Name        string  `json:"name"`
	Icon        string  `json:"icon"`
	Color       string  `json:"color"`
	Description *string `json:"description"`
}

func (h *SyncHandler) syncSegment(op SyncOperation, clientID string) (int64, error) {
	now := time.Now()

	switch op.Operation {
	case "CREATE":
		var p syncSegmentPayload
		if err := json.Unmarshal(op.Payload, &p); err != nil {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "invalid segment payload")
		}
		if strings.TrimSpace(p.Name) == "" {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "segment name is required")
		}
		if p.Icon == "" {
			p.Icon = "Warehouse"
		}
		if p.Color == "" {
			p.Color = "#6366f1"
		}
		result, err := h.db.Exec(
			`INSERT INTO segments (name, icon, color, description, created_at, client_id, client_updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			p.Name, p.Icon, p.Color, p.Description, now, clientID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to create segment")
		}
		id, _ := result.LastInsertId()
		return id, nil

	case "UPDATE":
		if op.EntityID <= 0 {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "entity_id required for UPDATE")
		}
		var p syncSegmentPayload
		if err := json.Unmarshal(op.Payload, &p); err != nil {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "invalid segment payload")
		}
		result, err := h.db.Exec(
			`UPDATE segments SET name=?, icon=?, color=?, description=?, client_id=?, client_updated_at=? WHERE id=? AND client_updated_at < ?`,
			p.Name, p.Icon, p.Color, p.Description, clientID, op.ClientUpdatedAt, op.EntityID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to update segment")
		}
		if rows, _ := result.RowsAffected(); rows == 0 {
			return 0, echo.NewHTTPError(http.StatusConflict, "conflict: server has a newer or equal version")
		}
		return op.EntityID, nil

	case "DELETE":
		if op.EntityID <= 0 {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "entity_id required for DELETE")
		}
		result, err := h.db.Exec(
			`DELETE FROM segments WHERE id=? AND client_updated_at <= ?`,
			op.EntityID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to delete segment")
		}
		if rows, _ := result.RowsAffected(); rows == 0 {
			return 0, echo.NewHTTPError(http.StatusConflict, "conflict: server has a newer version; delete rejected")
		}
		return op.EntityID, nil
	}
	return 0, nil
}

// ── Tag sync ─────────────────────────────────────────────────────────────────

type syncTagPayload struct {
	Name  string `json:"name"`
	Color string `json:"color"`
}

func (h *SyncHandler) syncTag(op SyncOperation, clientID string) (int64, error) {
	switch op.Operation {
	case "CREATE":
		var p syncTagPayload
		if err := json.Unmarshal(op.Payload, &p); err != nil {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "invalid tag payload")
		}
		if strings.TrimSpace(p.Name) == "" {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "tag name is required")
		}
		if p.Color == "" {
			p.Color = "#6366f1"
		}
		result, err := h.db.Exec(
			`INSERT OR IGNORE INTO tags (name, color, client_id, client_updated_at) VALUES (?, ?, ?, ?)`,
			p.Name, p.Color, clientID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to create tag")
		}
		id, _ := result.LastInsertId()
		if id == 0 {
			// Tag already existed (IGNORE); fetch its ID.
			_ = h.db.Get(&id, `SELECT id FROM tags WHERE name = ?`, p.Name)
		}
		return id, nil

	case "UPDATE":
		if op.EntityID <= 0 {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "entity_id required for UPDATE")
		}
		var p syncTagPayload
		if err := json.Unmarshal(op.Payload, &p); err != nil {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "invalid tag payload")
		}
		result, err := h.db.Exec(
			`UPDATE tags SET name=?, color=?, client_id=?, client_updated_at=? WHERE id=? AND client_updated_at < ?`,
			p.Name, p.Color, clientID, op.ClientUpdatedAt, op.EntityID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to update tag")
		}
		if rows, _ := result.RowsAffected(); rows == 0 {
			return 0, echo.NewHTTPError(http.StatusConflict, "conflict: server has a newer or equal version")
		}
		return op.EntityID, nil

	case "DELETE":
		if op.EntityID <= 0 {
			return 0, echo.NewHTTPError(http.StatusBadRequest, "entity_id required for DELETE")
		}
		result, err := h.db.Exec(
			`DELETE FROM tags WHERE id=? AND client_updated_at <= ?`,
			op.EntityID, op.ClientUpdatedAt,
		)
		if err != nil {
			return 0, echo.NewHTTPError(http.StatusInternalServerError, "failed to delete tag")
		}
		if rows, _ := result.RowsAffected(); rows == 0 {
			return 0, echo.NewHTTPError(http.StatusConflict, "conflict: server has a newer version; delete rejected")
		}
		return op.EntityID, nil
	}
	return 0, nil
}

// ── Bootstrap response types ─────────────────────────────────────────────────
// Minimal projections — only sync-relevant columns (no computed join fields).

type bootstrapItem struct {
	ID              int64    `json:"id"               db:"id"`
	Name            string   `json:"name"             db:"name"`
	Description     *string  `json:"description"      db:"description"`
	ContainerID     *int64   `json:"container_id"     db:"container_id"`
	Quantity        float64  `json:"quantity"         db:"quantity"`
	QuantityUnit    string   `json:"quantity_unit"    db:"quantity_unit"`
	QuantityMin     *float64 `json:"quantity_min"     db:"quantity_min"`
	Price           *float64 `json:"price"            db:"price"`
	Currency        string   `json:"currency"         db:"currency"`
	PurchaseDate    *string  `json:"purchase_date"    db:"purchase_date"`
	ExpiryDate      *string  `json:"expiry_date"      db:"expiry_date"`
	WarrantyExpiry  *string  `json:"warranty_expiry"  db:"warranty_expiry"`
	ProductURL      *string  `json:"product_url"      db:"product_url"`
	Barcode         *string  `json:"barcode"          db:"barcode"`
	SKU             *string  `json:"sku"              db:"sku"`
	SerialNumber    *string  `json:"serial_number"    db:"serial_number"`
	Category        *string  `json:"category"         db:"category"`
	SubCategory     *string  `json:"sub_category"     db:"sub_category"`
	Notes           *string  `json:"notes"            db:"notes"`
	Icon            *string  `json:"icon"             db:"icon"`
	Archived        bool     `json:"archived"         db:"archived"`
	CreatedAt       string   `json:"created_at"       db:"created_at"`
	UpdatedAt       string   `json:"updated_at"       db:"updated_at"`
	ClientID        string   `json:"client_id"        db:"client_id"`
	ClientUpdatedAt int64    `json:"client_updated_at" db:"client_updated_at"`
}

type bootstrapContainer struct {
	ID              int64   `json:"id"               db:"id"`
	Name            string  `json:"name"             db:"name"`
	Type            string  `json:"type"             db:"type"`
	Description     *string `json:"description"      db:"description"`
	ParentID        *int64  `json:"parent_id"        db:"parent_id"`
	FloorID         *int64  `json:"floor_id"         db:"floor_id"`
	SegmentID       *int64  `json:"segment_id"       db:"segment_id"`
	Code            *string `json:"code"             db:"code"`
	Color           string  `json:"color"            db:"color"`
	Notes           *string `json:"notes"            db:"notes"`
	Icon            *string `json:"icon"             db:"icon"`
	Archived        bool    `json:"archived"         db:"archived"`
	CreatedAt       string  `json:"created_at"       db:"created_at"`
	UpdatedAt       string  `json:"updated_at"       db:"updated_at"`
	ClientID        string  `json:"client_id"        db:"client_id"`
	ClientUpdatedAt int64   `json:"client_updated_at" db:"client_updated_at"`
}

type bootstrapFloor struct {
	ID              int64  `json:"id"               db:"id"`
	Name            string `json:"name"             db:"name"`
	Level           int    `json:"level"            db:"level"`
	CreatedAt       string `json:"created_at"       db:"created_at"`
	ClientID        string `json:"client_id"        db:"client_id"`
	ClientUpdatedAt int64  `json:"client_updated_at" db:"client_updated_at"`
}

type bootstrapSegment struct {
	ID              int64   `json:"id"               db:"id"`
	Name            string  `json:"name"             db:"name"`
	Icon            string  `json:"icon"             db:"icon"`
	Color           string  `json:"color"            db:"color"`
	Description     *string `json:"description"      db:"description"`
	CreatedAt       string  `json:"created_at"       db:"created_at"`
	ClientID        string  `json:"client_id"        db:"client_id"`
	ClientUpdatedAt int64   `json:"client_updated_at" db:"client_updated_at"`
}

type bootstrapTag struct {
	ID              int64  `json:"id"               db:"id"`
	Name            string `json:"name"             db:"name"`
	Color           string `json:"color"            db:"color"`
	ClientID        string `json:"client_id"        db:"client_id"`
	ClientUpdatedAt int64  `json:"client_updated_at" db:"client_updated_at"`
}
