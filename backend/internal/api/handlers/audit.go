package handlers

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"
	"github.com/rs/zerolog/log"
)

// Change history and recovery of deleted records. The rows themselves are
// written by database triggers (see migration 005); this file says who is
// writing, lists the history and brings deleted records back.

// maxTrackedBody bounds what is buffered before a change is let through. It
// covers the largest upload that goes through Track (a floor map).
const maxTrackedBody = 25 << 20

type AuditHandler struct {
	db         *sqlx.DB
	imagesPath string

	// mu is held while a changing request runs, so that the actor recorded in
	// audit_context is the one making the change.
	mu sync.Mutex

	stop chan struct{}
	done sync.WaitGroup
	once sync.Once
}

// NewAuditHandler also prunes history older than retentionDays, now and daily.
// Zero keeps everything.
func NewAuditHandler(db *sqlx.DB, imagesPath string, retentionDays int) *AuditHandler {
	h := &AuditHandler{db: db, imagesPath: imagesPath, stop: make(chan struct{})}
	// A crash mid-request must not leave its actor behind.
	h.setContext("", "")
	if retentionDays > 0 {
		h.done.Add(1)
		go func() {
			defer h.done.Done()
			ticker := time.NewTicker(24 * time.Hour)
			defer ticker.Stop()
			for {
				if err := h.Prune(time.Now().AddDate(0, 0, -retentionDays)); err != nil {
					log.Warn().Err(err).Msg("could not prune change history")
				}
				select {
				case <-h.stop:
					return
				case <-ticker.C:
				}
			}
		}()
	}
	return h
}

func (h *AuditHandler) Stop() {
	h.once.Do(func() { close(h.stop); h.done.Wait() })
}

// Prune drops history, and the files of deleted images, from before cutoff.
func (h *AuditHandler) Prune(cutoff time.Time) error {
	if _, err := h.db.Exec(`DELETE FROM audit_log WHERE at < ?`, cutoff.UTC().Format(time.RFC3339)); err != nil {
		return err
	}
	err := filepath.WalkDir(filepath.Join(h.imagesPath, trashDir), func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		if info, err := d.Info(); err == nil && info.ModTime().Before(cutoff) {
			return os.Remove(path)
		}
		return nil
	})
	return err
}

func (h *AuditHandler) setContext(actor, batch string) {
	if _, err := h.db.Exec(`UPDATE audit_context SET actor = ?, batch = ? WHERE id = 1`, actor, batch); err != nil {
		log.Warn().Err(err).Msg("could not set audit context")
	}
}

func newBatch() string {
	b := make([]byte, 12)
	rand.Read(b) //nolint:errcheck // never fails since Go 1.24
	return hex.EncodeToString(b)
}

func actorOf(c echo.Context) string {
	if actor, ok := c.Get(ActorKey).(string); ok && actor != "" {
		return actor
	}
	return "web"
}

// Record runs write with the request recorded as the author of its changes.
// Slow work such as decoding an upload belongs outside of write.
func (h *AuditHandler) Record(c echo.Context, write func() error) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.setContext(actorOf(c), newBatch())
	defer h.setContext("", "")
	return write()
}

// untracked lists changing routes that Track leaves alone: those that call
// Record themselves, and those that write nothing that is audited.
func untracked(route string) bool {
	return strings.Contains(route, "/images/:entity_type/:entity_id") ||
		strings.Contains(route, "/attachments") ||
		strings.Contains(route, "/backups") ||
		strings.Contains(route, "/auth/") ||
		strings.Contains(route, "/users")
}

// Track is middleware that attributes the changes of a request to its caller.
func (h *AuditHandler) Track(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		req := c.Request()
		if isReadMethod(req.Method) || untracked(c.Path()) {
			return next(c)
		}
		// Receive the whole body first: a slow sender must not hold up others.
		if req.Body != nil {
			body, err := io.ReadAll(io.LimitReader(req.Body, maxTrackedBody+1))
			if err != nil {
				return echo.NewHTTPError(http.StatusBadRequest, "could not read the request")
			}
			if len(body) > maxTrackedBody {
				return echo.NewHTTPError(http.StatusRequestEntityTooLarge, "request too large")
			}
			req.Body = io.NopCloser(bytes.NewReader(body))
			req.ContentLength = int64(len(body))
		}
		return h.Record(c, func() error { return next(c) })
	}
}

// ─── History ────────────────────────────────────────────────────────────────

type auditRow struct {
	ID        int64   `db:"id"`
	At        string  `db:"at"`
	Actor     string  `db:"actor"`
	Batch     string  `db:"batch"`
	TableName string  `db:"table_name"`
	RowID     string  `db:"row_id"`
	Action    string  `db:"action"`
	Before    *string `db:"before_row"`
	After     *string `db:"after_row"`
	Restored  *string `db:"restored_at"`
}

type fieldChange struct {
	Field string `json:"field"`
	From  any    `json:"from"`
	To    any    `json:"to"`
}

type auditEntry struct {
	ID      int64         `json:"id"`
	At      string        `json:"at"`
	Actor   string        `json:"actor"`
	Table   string        `json:"table"`
	RowID   string        `json:"row_id"`
	Action  string        `json:"action"` // insert | update | delete | archive | unarchive
	Name    string        `json:"name"`
	Changes []fieldChange `json:"changes"`
}

// decodeRow parses a snapshot, keeping integers exact.
func decodeRow(s *string) map[string]any {
	row := map[string]any{}
	if s == nil {
		return row
	}
	d := json.NewDecoder(strings.NewReader(*s))
	d.UseNumber()
	if err := d.Decode(&row); err != nil {
		return map[string]any{}
	}
	for k, v := range row {
		if n, ok := v.(json.Number); ok {
			if i, err := n.Int64(); err == nil {
				row[k] = i
			} else if f, err := n.Float64(); err == nil {
				row[k] = f
			}
		}
	}
	return row
}

var historyTables = map[string]bool{
	"items": true, "containers": true, "floors": true, "segments": true,
	"tags": true, "item_tags": true, "images": true, "attachments": true, "categories_meta": true, "api_keys": true, "users": true,
}

// RecordUser adds an account change to the history. Accounts are kept outside
// the database, so no trigger sees them.
func (h *AuditHandler) RecordUser(actor, action string, id int64, before, after map[string]any) {
	encode := func(row map[string]any) *string {
		if row == nil {
			return nil
		}
		data, err := json.Marshal(row)
		if err != nil {
			return nil
		}
		s := string(data)
		return &s
	}
	if _, err := h.db.Exec(`INSERT INTO audit_log (actor, batch, table_name, row_id, action, before_row, after_row)
		VALUES (?, ?, 'users', ?, ?, ?, ?)`, actor, newBatch(), strconv.FormatInt(id, 10), action, encode(before), encode(after)); err != nil {
		log.Warn().Err(err).Msg("could not record a user change")
	}
}

// references names the columns that point at another record, and its table.
var references = map[string]string{
	"container_id": "containers", "parent_id": "containers", "floor_id": "floors",
	"segment_id": "segments", "tag_id": "tags", "item_id": "items",
}

// nameOf finds what a record is called, even after it has been deleted.
func (h *AuditHandler) nameOf(cache map[string]string, table string, id any) string {
	key := table + "/" + toString(id)
	if name, ok := cache[key]; ok {
		return name
	}
	var name string
	// The table name comes from the fixed references map.
	if err := h.db.Get(&name, `SELECT name FROM `+table+` WHERE id = ?`, id); err != nil {
		_ = h.db.Get(&name, `SELECT json_extract(COALESCE(after_row, before_row), '$.name') FROM audit_log
			WHERE table_name = ? AND row_id = ? ORDER BY id DESC LIMIT 1`, table, toString(id))
	}
	if name == "" {
		name = "#" + toString(id)
	}
	cache[key] = name
	return name
}

func toString(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case int64:
		return strconv.FormatInt(x, 10)
	case int:
		return strconv.Itoa(x)
	default:
		b, _ := json.Marshal(x)
		return string(b)
	}
}

func rowName(row map[string]any) string {
	for _, k := range []string{"name", "original_name", "filename"} {
		if s, ok := row[k].(string); ok && s != "" {
			return s
		}
	}
	return ""
}

func (h *AuditHandler) describe(r auditRow, cache map[string]string) auditEntry {
	before, after := decodeRow(r.Before), decodeRow(r.After)
	e := auditEntry{ID: r.ID, At: r.At, Actor: r.Actor, Table: r.TableName, RowID: r.RowID, Action: r.Action, Changes: []fieldChange{}}
	latest := after
	if r.Action == "delete" {
		latest = before
	}
	if r.TableName == "item_tags" {
		e.Name = h.nameOf(cache, "items", latest["item_id"]) + " — " + h.nameOf(cache, "tags", latest["tag_id"])
	} else {
		e.Name = rowName(latest)
	}
	if r.Action != "update" {
		return e
	}
	fields := make([]string, 0, len(after))
	for k := range after {
		fields = append(fields, k)
	}
	sort.Strings(fields)
	for _, k := range fields {
		if k == "updated_at" || k == "client_id" || k == "client_updated_at" || toString(before[k]) == toString(after[k]) && (before[k] == nil) == (after[k] == nil) {
			continue
		}
		change := fieldChange{Field: k, From: before[k], To: after[k]}
		if table, ok := references[k]; ok {
			if change.From != nil {
				change.From = h.nameOf(cache, table, change.From)
			}
			if change.To != nil {
				change.To = h.nameOf(cache, table, change.To)
			}
		}
		if k == "archived" {
			if toString(after[k]) == "1" {
				e.Action = "archive"
			} else {
				e.Action = "unarchive"
			}
		}
		e.Changes = append(e.Changes, change)
	}
	return e
}

// History lists changes, newest first. With table=items or containers and a
// row_id it covers one record, including its tags and photos.
// GET /audit?table=&row_id=&page=&per_page=
func (h *AuditHandler) History(c echo.Context) error {
	page, _ := strconv.Atoi(c.QueryParam("page"))
	page = max(page, 1)
	perPage, _ := strconv.Atoi(c.QueryParam("per_page"))
	if perPage < 1 || perPage > 100 {
		perPage = 25
	}

	where, args := "1 = 1", []any{}
	table, rowID := c.QueryParam("table"), c.QueryParam("row_id")
	if table != "" {
		if !historyTables[table] {
			return echo.NewHTTPError(http.StatusBadRequest, "unknown table")
		}
		where, args = "table_name = ?", []any{table}
		if rowID != "" {
			where, args = "table_name = ? AND row_id = ?", []any{table, rowID}
			entity := map[string]string{"items": "item", "containers": "container"}[table]
			if entity != "" {
				clause := `(table_name = ? AND row_id = ?)
					OR (table_name = 'images' AND json_extract(COALESCE(after_row, before_row), '$.entity_type') = ?
						AND CAST(json_extract(COALESCE(after_row, before_row), '$.entity_id') AS TEXT) = ?)`
				args = []any{table, rowID, entity, rowID}
				if table == "items" {
					clause += ` OR (table_name = 'item_tags' AND row_id = ?)
						OR (table_name = 'attachments' AND CAST(json_extract(COALESCE(after_row, before_row), '$.item_id') AS TEXT) = ?)`
					args = append(args, rowID, rowID)
				}
				where = "(" + clause + ")"
			}
		}
	}

	// API keys and accounts are the admin's business.
	if restricted(c) {
		where = "(" + where + ") AND table_name NOT IN ('api_keys', 'users')"
	}

	var total int
	if err := h.db.Get(&total, `SELECT COUNT(*) FROM audit_log WHERE `+where, args...); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	var rows []auditRow
	if err := h.db.Select(&rows, `SELECT * FROM audit_log WHERE `+where+` ORDER BY id DESC LIMIT ? OFFSET ?`,
		append(args, perPage, (page-1)*perPage)...); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	cache := map[string]string{}
	entries := make([]auditEntry, len(rows))
	for i, r := range rows {
		entries[i] = h.describe(r, cache)
	}
	return c.JSON(http.StatusOK, map[string]any{
		"data": entries, "total": total, "page": page, "per_page": perPage,
		"total_pages": (total + perPage - 1) / perPage,
	})
}

// ─── Recently deleted ───────────────────────────────────────────────────────

type trashEntry struct {
	// Kind and ID together identify what to restore. ID is the container's own
	// id for containers and the history entry's id for everything else.
	Kind      string `json:"kind" db:"kind"`
	ID        int64  `json:"id" db:"id"`
	Name      string `json:"name" db:"name"`
	DeletedAt string `json:"deleted_at" db:"deleted_at"`
	DeletedBy string `json:"deleted_by" db:"deleted_by"`
}

// kinds maps the tables whose deleted rows can be restored from history.
var kinds = map[string]string{
	"floors": "floor", "segments": "segment", "tags": "tag",
	"images": "photo", "attachments": "attachment", "categories_meta": "category details",
}

const maxTrashEntries = 500

// Trash lists deleted containers, floors, segments, tags, photos, attachments
// and category details. Deleted items have their own list at /items/trash. GET /trash
func (h *AuditHandler) Trash(c echo.Context) error {
	entries := []trashEntry{}
	if err := h.db.Select(&entries, `SELECT 'container' AS kind, c.id, c.name,
			COALESCE(a.at, strftime('%Y-%m-%dT%H:%M:%SZ', substr(c.updated_at, 1, 19)), '') AS deleted_at,
			COALESCE(a.actor, '') AS deleted_by
		FROM containers c LEFT JOIN audit_log a ON a.id = (
			SELECT MAX(id) FROM audit_log WHERE table_name = 'containers' AND row_id = CAST(c.id AS TEXT)
				AND action = 'update' AND json_extract(after_row, '$.archived') = 1 AND json_extract(before_row, '$.archived') = 0)
		WHERE c.archived = 1 ORDER BY deleted_at DESC LIMIT ?`, maxTrashEntries); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	var rows []auditRow
	if err := h.db.Select(&rows, `SELECT * FROM audit_log WHERE action = 'delete' AND restored_at IS NULL
		AND table_name IN ('floors', 'segments', 'tags', 'images', 'attachments', 'categories_meta')
		ORDER BY id DESC LIMIT ?`, maxTrashEntries); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	cache := map[string]string{}
	for _, r := range rows {
		before := decodeRow(r.Before)
		name := rowName(before)
		if r.TableName == "images" {
			owner := map[string]string{"item": "items", "container": "containers"}[toString(before["entity_type"])]
			if owner != "" {
				name = "Photo of " + h.nameOf(cache, owner, before["entity_id"])
			}
		}
		if r.TableName == "attachments" {
			name += " — " + h.nameOf(cache, "items", before["item_id"])
		}
		entries = append(entries, trashEntry{Kind: kinds[r.TableName], ID: r.ID, Name: name, DeletedAt: r.At, DeletedBy: r.Actor})
	}
	sort.SliceStable(entries, func(i, j int) bool { return entries[i].DeletedAt > entries[j].DeletedAt })
	return c.JSON(http.StatusOK, entries)
}

// Restore brings back one deleted record. POST /trash/restore {kind, id}
func (h *AuditHandler) Restore(c echo.Context) error {
	var req struct {
		Kind string `json:"kind"`
		ID   int64  `json:"id"`
	}
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request")
	}
	tx, err := h.db.BeginTxx(c.Request().Context(), nil)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	defer tx.Rollback() //nolint:errcheck // no-op after a commit

	var after func() // file moves, once the database has agreed
	// Restoring a floor or room adds one back.
	if restricted(c) {
		var containerType string
		if req.Kind == "floor" || req.Kind == "container" &&
			tx.Get(&containerType, `SELECT type FROM containers WHERE id = ?`, req.ID) == nil && isRoom(containerType) {
			return errFloorsAndRooms()
		}
	}
	if req.Kind == "container" {
		err = restoreContainer(tx, req.ID)
	} else {
		after, err = h.restoreDeleted(tx, req.Kind, req.ID)
	}
	if err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if after != nil {
		after()
	}
	return c.JSON(http.StatusOK, map[string]string{"status": "restored"})
}

// restoreContainer un-archives a container. A parent that is itself deleted is
// dropped, so the container does not come back hidden.
func restoreContainer(tx *sqlx.Tx, id int64) error {
	result, err := tx.Exec(`UPDATE containers SET archived = 0, updated_at = ?,
		parent_id = (SELECT p.id FROM containers p WHERE p.id = containers.parent_id AND p.archived = 0)
		WHERE id = ? AND archived = 1`, time.Now(), id)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if n, _ := result.RowsAffected(); n == 0 {
		return echo.NewHTTPError(http.StatusNotFound, "no deleted container with that id")
	}
	return nil
}

// insertRow puts a snapshot back, using only columns the table still has.
func insertRow(tx *sqlx.Tx, table string, row map[string]any) error {
	var columns []string
	if err := tx.Select(&columns, `SELECT name FROM pragma_table_info(?)`, table); err != nil {
		return err
	}
	var names, marks []string
	var values []any
	for _, col := range columns {
		if v, ok := row[col]; ok {
			names, marks, values = append(names, col), append(marks, "?"), append(values, v)
		}
	}
	_, err := tx.Exec(`INSERT INTO `+table+` (`+strings.Join(names, ", ")+`) VALUES (`+strings.Join(marks, ", ")+`)`, values...)
	return err
}

func (h *AuditHandler) restoreDeleted(tx *sqlx.Tx, kind string, id int64) (func(), error) {
	var r auditRow
	if err := tx.Get(&r, `SELECT * FROM audit_log WHERE id = ? AND action = 'delete' AND restored_at IS NULL`, id); err != nil {
		return nil, echo.NewHTTPError(http.StatusNotFound, "nothing to restore")
	}
	if kinds[r.TableName] != kind || kind == "" {
		return nil, echo.NewHTTPError(http.StatusBadRequest, "kind does not match")
	}
	row := decodeRow(r.Before)

	if r.TableName == "images" {
		owner := map[string]string{"item": "items", "container": "containers"}[toString(row["entity_type"])]
		var n int
		if owner == "" || tx.Get(&n, `SELECT COUNT(*) FROM `+owner+` WHERE id = ?`, row["entity_id"]) != nil || n == 0 {
			return nil, echo.NewHTTPError(http.StatusConflict, "the record this photo belongs to no longer exists")
		}
		if !h.trashHas(toString(row["filename"])) {
			return nil, echo.NewHTTPError(http.StatusConflict, "the photo file is gone")
		}
		if err := tx.Get(&n, `SELECT COUNT(*) FROM images WHERE entity_type = ? AND entity_id = ? AND is_primary = 1`,
			row["entity_type"], row["entity_id"]); err == nil && n > 0 {
			row["is_primary"] = int64(0)
		}
	}
	if r.TableName == "attachments" {
		var n int
		if tx.Get(&n, `SELECT COUNT(*) FROM items WHERE id = ?`, row["item_id"]) != nil || n == 0 {
			return nil, echo.NewHTTPError(http.StatusConflict, "the item this file belongs to no longer exists")
		}
		if !h.trashHas(toString(row["filename"])) {
			return nil, echo.NewHTTPError(http.StatusConflict, "the file is gone")
		}
	}
	if err := insertRow(tx, r.TableName, row); err != nil {
		if strings.Contains(err.Error(), "constraint") {
			return nil, echo.NewHTTPError(http.StatusConflict, "cannot restore: another "+kind+" now uses this name")
		}
		return nil, echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	// Put back the links the same request removed, unless since changed.
	var related []auditRow
	if r.Batch != "" {
		if err := tx.Select(&related, `SELECT * FROM audit_log WHERE batch = ? AND id <> ? ORDER BY id`, r.Batch, r.ID); err != nil {
			return nil, echo.NewHTTPError(http.StatusInternalServerError, err.Error())
		}
	}
	rowID := toString(row["id"])
	for _, other := range related {
		before, now := decodeRow(other.Before), decodeRow(other.After)
		var err error
		switch {
		case r.TableName == "tags" && other.TableName == "item_tags" && other.Action == "delete" && toString(before["tag_id"]) == rowID:
			_, err = tx.Exec(`INSERT OR IGNORE INTO item_tags (item_id, tag_id) SELECT id, ? FROM items WHERE id = ?`, row["id"], before["item_id"])
		case other.TableName == "containers" && other.Action == "update" && (r.TableName == "segments" || r.TableName == "floors"):
			column := strings.TrimSuffix(r.TableName, "s") + "_id"
			if toString(before[column]) == rowID && now[column] == nil {
				_, err = tx.Exec(`UPDATE containers SET `+column+` = ?, updated_at = ? WHERE id = ? AND `+column+` IS NULL`,
					row["id"], time.Now(), before["id"])
			}
		}
		if err != nil {
			return nil, echo.NewHTTPError(http.StatusInternalServerError, err.Error())
		}
	}
	if _, err := tx.Exec(`UPDATE audit_log SET restored_at = ? WHERE id = ?`, time.Now().UTC().Format(time.RFC3339), r.ID); err != nil {
		return nil, echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if r.TableName == "images" {
		return func() { h.untrashImage(toString(row["filename"])) }, nil
	}
	if r.TableName == "attachments" {
		name := toString(row["filename"])
		return func() { moveInto(h.imagesPath, filepath.Join(trashDir, name), name) }, nil
	}
	return nil, nil
}

// ─── Deleted photo files ────────────────────────────────────────────────────

// trashDir holds the files of deleted photos, under the images directory. It
// is never served and is left out of backups.
const trashDir = ".trash"

// imageFiles lists a photo and its thumbnails, relative to the images root.
func imageFiles(filename string) []string {
	dir, file := filepath.Split(filename)
	base := strings.TrimSuffix(file, filepath.Ext(file))
	files := []string{filename}
	for _, size := range thumbSizes {
		for _, ext := range []string{".webp", ".jpg", ".avif"} {
			files = append(files, filepath.Join(dir, "thumb_"+strconv.Itoa(size)+"_"+base+ext))
		}
	}
	return files
}

// moveInto moves root/from to root/to. Both names come from the database, so
// neither may leave root.
func moveInto(root, from, to string) {
	if !filepath.IsLocal(from) || !filepath.IsLocal(to) {
		log.Warn().Str("file", from).Msg("refusing to move a file outside the images directory")
		return
	}
	moveFile(filepath.Join(root, from), filepath.Join(root, to))
}

func moveFile(from, to string) {
	if _, err := os.Stat(from); err != nil {
		return
	}
	err := os.MkdirAll(filepath.Dir(to), 0o755)
	if err == nil {
		err = os.Rename(from, to)
	}
	if err != nil {
		log.Warn().Err(err).Str("file", from).Msg("could not move photo file")
		return
	}
	now := time.Now() // the age in the trash is what pruning goes by
	_ = os.Chtimes(to, now, now)
}

func trashImage(imagesPath, filename string) {
	for _, f := range imageFiles(filename) {
		moveInto(imagesPath, f, filepath.Join(trashDir, f))
	}
}

func (h *AuditHandler) trashHas(filename string) bool {
	if !filepath.IsLocal(filename) {
		return false
	}
	_, err := os.Stat(filepath.Join(h.imagesPath, trashDir, filename))
	return err == nil
}

func (h *AuditHandler) untrashImage(filename string) {
	for _, f := range imageFiles(filename) {
		moveInto(h.imagesPath, filepath.Join(trashDir, f), f)
	}
}
