package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"mime/multipart"
	"net/http/httptest"
	"net/textproto"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jnanadarshan/homevault/backend/internal/api/handlers"
)

// upload posts a file as multipart form data and returns the response.
func (s *testServer) upload(path, field, filename, contentType string, data []byte, fields map[string]string) *httptest.ResponseRecorder {
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	header := textproto.MIMEHeader{}
	header.Set("Content-Disposition", fmt.Sprintf(`form-data; name=%q; filename=%q`, field, filename))
	header.Set("Content-Type", contentType)
	part, _ := w.CreatePart(header)
	part.Write(data)
	for k, v := range fields {
		w.WriteField(k, v)
	}
	w.Close()
	req := httptest.NewRequest("POST", path, &body)
	req.Header.Set("Content-Type", w.FormDataContentType())
	rec := httptest.NewRecorder()
	s.e.ServeHTTP(rec, req)
	return rec
}

func testPNG() []byte {
	var b bytes.Buffer
	png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 40, 30)))
	return b.Bytes()
}

// TestAuditCoversEveryColumn fails when a column is added to an audited table
// without being added to its triggers.
func TestAuditCoversEveryColumn(t *testing.T) {
	s := newTestServer(t)
	for _, table := range []string{"items", "containers", "floors", "segments", "tags", "item_tags", "images", "attachments", "categories_meta", "api_keys"} {
		var columns []string
		if err := s.db.Select(&columns, `SELECT name FROM pragma_table_info(?)`, table); err != nil {
			t.Fatal(err)
		}
		for _, action := range []string{"insert", "update", "delete"} {
			var sql string
			if err := s.db.Get(&sql, `SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?`, "audit_"+table+"_"+action); err != nil {
				t.Fatalf("no %s trigger on %s: %v", action, table, err)
			}
			for _, col := range columns {
				if table == "api_keys" && col == "key_hash" {
					if strings.Contains(sql, col) {
						t.Fatal("API key hashes must not be recorded")
					}
					continue
				}
				if !strings.Contains(sql, "'"+col+"'") {
					t.Errorf("trigger audit_%s_%s misses column %s", table, action, col)
				}
			}
		}
	}
}

func TestHistoryAndRestore(t *testing.T) {
	s := newTestServer(t)
	count := func(query string) (n int) {
		t.Helper()
		if err := s.db.Get(&n, query); err != nil {
			t.Fatal(err)
		}
		return
	}
	type entry struct {
		Kind, Name, Actor, Action, Table string
		ID                               int64
		Changes                          []struct {
			Field    string
			From, To any
		}
	}
	trash := func() (out []entry) {
		t.Helper()
		json.Unmarshal(s.do("GET", "/api/v1/trash", "", "", 200), &out)
		return
	}
	history := func(query string) []entry {
		t.Helper()
		var out struct{ Data []entry }
		json.Unmarshal(s.do("GET", "/api/v1/audit?"+query, "", "", 200), &out)
		return out.Data
	}
	restore := func(kind string, want int) {
		t.Helper()
		for _, e := range trash() {
			if e.Kind == kind {
				s.do("POST", "/api/v1/trash/restore", fmt.Sprintf(`{"kind":%q,"id":%d}`, kind, e.ID), "", want)
				return
			}
		}
		t.Fatalf("no deleted %s in %+v", kind, trash())
	}

	s.do("POST", "/api/v1/floors", `{"name":"Ground"}`, "", 201)
	s.do("POST", "/api/v1/segments", `{"name":"Garage"}`, "", 201)
	s.do("POST", "/api/v1/containers", `{"name":"Room","segment_id":1}`, "", 201)
	s.do("POST", "/api/v1/containers", `{"name":"Box","parent_id":1}`, "", 201)
	s.do("POST", "/api/v1/items", `{"name":"Drill","container_id":2,"tags":[{"name":"power"}]}`, "", 201)

	// An update records only what changed; tags that stay are not rewritten.
	before := count(`SELECT COUNT(*) FROM audit_log`)
	s.do("PUT", "/api/v1/items/1", `{"name":"Hammer drill","tags":[{"name":"power"}]}`, "", 200)
	if got := count(`SELECT COUNT(*) FROM audit_log`) - before; got != 1 {
		t.Fatalf("an update wrote %d history rows", got)
	}
	e := history("table=items&row_id=1")[0]
	if e.Action != "update" || e.Actor != "web" || len(e.Changes) != 1 || e.Changes[0].From != "Drill" || e.Changes[0].To != "Hammer drill" {
		t.Fatalf("history = %+v", e)
	}

	// API keys are named as the author.
	key, _ := s.newKey(`{"name":"script","scope":"write"}`)
	s.do("POST", "/api/external/v1/items/1/move", `{"to_container_id":1}`, key, 200)
	e = history("table=items&row_id=1")[0]
	if e.Actor != "API key: script" || e.Changes[0].Field != "container_id" || e.Changes[0].From != "Box" || e.Changes[0].To != "Room" {
		t.Fatalf("history = %+v", e)
	}
	s.do("DELETE", "/api/v1/items/1", "", "", 204)
	if e = history("table=items&row_id=1")[0]; e.Action != "archive" {
		t.Fatalf("history = %+v", e)
	}
	s.do("POST", "/api/v1/items/bulk", `{"ids":[1],"action":"restore"}`, "", 200)

	// Tag: restoring brings its links back.
	s.do("DELETE", "/api/v1/tags/1", "", "", 204)
	if count(`SELECT COUNT(*) FROM item_tags`) != 0 {
		t.Fatal("tag links remain")
	}
	var again struct{ ID int64 }
	json.Unmarshal(s.do("POST", "/api/v1/tags", `{"name":"power"}`, "", 201), &again)
	restore("tag", 409) // the name is taken
	s.do("DELETE", fmt.Sprintf("/api/v1/tags/%d", again.ID), "", "", 204)
	var original int64
	s.db.Get(&original, `SELECT id FROM audit_log WHERE table_name = 'tags' AND action = 'delete' AND row_id = '1'`)
	s.do("POST", "/api/v1/trash/restore", fmt.Sprintf(`{"kind":"floor","id":%d}`, original), "", 400)
	s.do("POST", "/api/v1/trash/restore", fmt.Sprintf(`{"kind":"tag","id":%d}`, original), "", 200)
	s.do("POST", "/api/v1/trash/restore", fmt.Sprintf(`{"kind":"tag","id":%d}`, original), "", 404)
	if count(`SELECT COUNT(*) FROM item_tags WHERE item_id = 1 AND tag_id = 1`) != 1 {
		t.Fatal("tag link not restored")
	}

	// Segment and floor: containers return to them.
	s.do("DELETE", "/api/v1/segments/1", "", "", 204)
	restore("segment", 200)
	if count(`SELECT COUNT(*) FROM containers WHERE id = 1 AND segment_id = 1`) != 1 {
		t.Fatal("segment not restored")
	}
	s.db.MustExec(`UPDATE containers SET floor_id = 1, archived = 1 WHERE id = 2`)
	s.do("DELETE", "/api/v1/floors/1", "", "", 204)
	restore("floor", 200)
	if count(`SELECT COUNT(*) FROM containers WHERE id = 2 AND floor_id = 1`) != 1 {
		t.Fatal("floor not restored")
	}
	// Container: comes back, without a parent that is itself deleted.
	s.db.MustExec(`UPDATE containers SET archived = 1 WHERE id = 1`)
	s.do("POST", "/api/v1/trash/restore", `{"kind":"container","id":2}`, "", 200)
	if count(`SELECT COUNT(*) FROM containers WHERE id = 2 AND archived = 0 AND parent_id IS NULL`) != 1 {
		t.Fatal("container not restored")
	}

	// Photo: the file is set aside, not served, and comes back.
	rec := s.upload("/api/v1/images/item/1", "image", "a.png", "image/png", testPNG(), nil)
	if rec.Code != 201 {
		t.Fatalf("upload = %d %s", rec.Code, rec.Body)
	}
	var img struct{ Filename string }
	json.Unmarshal(rec.Body.Bytes(), &img)
	if e = history("table=items&row_id=1")[0]; e.Table != "images" || e.Actor != "web" {
		t.Fatalf("photo history = %+v", e)
	}
	s.do("DELETE", "/api/v1/images/1", "", "", 204)
	stored := filepath.Join(s.root, "images", img.Filename)
	if _, err := os.Stat(stored); !os.IsNotExist(err) {
		t.Fatal("deleted photo still in place")
	}
	s.do("GET", "/images/.trash/"+img.Filename, "", "", 403)
	restore("photo", 200)
	if _, err := os.Stat(stored); err != nil {
		t.Fatalf("photo not restored: %v", err)
	}

	// Deletes arriving by offline sync can be undone too.
	later := time.Now().UnixMilli()
	s.do("POST", "/api/v1/sync", fmt.Sprintf(`{"client_id":"phone","operations":[
		{"op_id":"1","entity_type":"item","entity_id":1,"operation":"DELETE","client_updated_at":%d},
		{"op_id":"2","entity_type":"tag","entity_id":1,"operation":"DELETE","client_updated_at":%d}]}`, later, later), "", 200)
	if count(`SELECT COUNT(*) FROM items WHERE id = 1 AND archived = 1`) != 1 {
		t.Fatal("sync delete was not a soft delete")
	}
	if e = history("table=items&row_id=1")[1]; e.Actor == "" {
		t.Fatal("no actor")
	}
	if count(`SELECT COUNT(DISTINCT batch) FROM audit_log WHERE actor = 'web (offline sync)'`) != 2 {
		t.Fatal("sync operations share a batch")
	}
	if count(`SELECT COUNT(*) FROM audit_context WHERE actor <> ''`) != 0 {
		t.Fatal("actor left behind")
	}

	// Pruning removes old history and the files of photos deleted long ago.
	s.do("DELETE", "/api/v1/images/1", "", "", 204)
	h := handlers.NewAuditHandler(s.db, filepath.Join(s.root, "images"), 0)
	if err := h.Prune(time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(s.root, "images", ".trash", img.Filename)); !os.IsNotExist(err) || count(`SELECT COUNT(*) FROM audit_log`) != 0 {
		t.Fatal("not pruned")
	}
}

func TestUploadsAreCheckedByContent(t *testing.T) {
	s := newTestServer(t)
	s.do("POST", "/api/v1/floors", `{"name":"Ground"}`, "", 201)
	s.do("POST", "/api/v1/items", `{"name":"a"}`, "", 201)
	page := []byte("<html><script>alert(1)</script></html>")
	for _, path := range []string{"/api/v1/floors/1/map", "/api/v1/images/item/1"} {
		if rec := s.upload(path, "image", "evil.html", "image/png", page, nil); rec.Code != 400 {
			t.Fatalf("%s accepted HTML: %d %s", path, rec.Code, rec.Body)
		}
	}
	// The stored name follows the content, and the declared type is ignored.
	rec := s.upload("/api/v1/floors/1/map", "image", "plan.html", "text/html", testPNG(), nil)
	var out struct {
		MapImage string `json:"map_image"`
	}
	json.Unmarshal(rec.Body.Bytes(), &out)
	if rec.Code != 200 || !strings.HasSuffix(out.MapImage, ".png") {
		t.Fatalf("map = %d %s", rec.Code, rec.Body)
	}
	rec = s.upload("/api/v1/images/item/1", "image", "photo", "application/octet-stream", testPNG(), nil)
	if rec.Code != 201 {
		t.Fatalf("photo = %d %s", rec.Code, rec.Body)
	}
	var img struct {
		Filename  string
		CreatedAt time.Time `json:"created_at"`
		IsPrimary bool      `json:"is_primary"`
	}
	json.Unmarshal(rec.Body.Bytes(), &img)
	if time.Since(img.CreatedAt).Abs() > time.Minute || !img.IsPrimary {
		t.Fatalf("the response does not match the stored photo: %s", rec.Body)
	}
	cache := func(url string) string {
		rec := s.send("GET", url, "", nil)
		return rec.Header().Get("Cache-Control")
	}
	for _, url := range []string{"/images/" + img.Filename, "/" + out.MapImage} {
		if got := cache(url); got != "private, max-age=31536000, immutable" {
			t.Fatalf("%s: Cache-Control = %q", url, got)
		}
	}
	if got := cache("/images/" + img.Filename + "?size=999"); got != "private, max-age=60" {
		t.Fatalf("missing thumbnail: Cache-Control = %q", got)
	}
}
