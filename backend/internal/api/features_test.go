package api

import (
	"archive/zip"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/db"
)

func TestBulkItemsAndTrash(t *testing.T) {
	s := newTestServer(t)
	s.do("POST", "/api/v1/containers", `{"name":"Room"}`, "", 201)
	s.do("POST", "/api/v1/items", `{"name":"a"}`, "", 201)
	s.do("POST", "/api/v1/items", `{"name":"b"}`, "", 201)
	count := func(query string) (n int) {
		t.Helper()
		if err := s.db.Get(&n, query); err != nil {
			t.Fatal(err)
		}
		return
	}
	bulk := func(body string, want int) { t.Helper(); s.do("POST", "/api/v1/items/bulk", body, "", want) }

	bulk(`{"ids":[],"action":"delete"}`, 400)
	bulk(`{"ids":[1],"action":"explode"}`, 400)
	bulk(`{"ids":[1],"action":"add_tags","tags":[" "]}`, 400)
	bulk(`{"ids":[1],"action":"move","container_id":99}`, 400)
	bulk(`{"ids":[1,99],"action":"delete"}`, 404)
	if count(`SELECT COUNT(*) FROM items WHERE archived = 1`) != 0 {
		t.Fatal("a rejected request changed items")
	}

	bulk(`{"ids":[1,2,2],"action":"move","container_id":1}`, 200)
	if count(`SELECT COUNT(*) FROM items WHERE container_id = 1`) != 2 || count(`SELECT COUNT(*) FROM item_movements`) != 2 {
		t.Fatal("move not applied or not recorded")
	}
	bulk(`{"ids":[1,2],"action":"move","container_id":1}`, 200)
	if count(`SELECT COUNT(*) FROM item_movements`) != 2 {
		t.Fatal("a move to the same place was recorded")
	}

	bulk(`{"ids":[1,2],"action":"add_tags","tags":["red"," blue "]}`, 200)
	bulk(`{"ids":[2],"action":"remove_tags","tags":["red"]}`, 200)
	if count(`SELECT COUNT(*) FROM item_tags`) != 3 {
		t.Fatal("tags wrong")
	}

	bulk(`{"ids":[1,2],"action":"set_category","category":"Tools","sub_category":"Hand"}`, 200)
	if count(`SELECT item_count FROM report_items_by_category WHERE category = 'Tools'`) != 2 {
		t.Fatal("category not set")
	}
	bulk(`{"ids":[2],"action":"set_category","sub_category":"Hand"}`, 200)
	if count(`SELECT COUNT(*) FROM items WHERE id = 2 AND category IS NULL AND sub_category IS NULL`) != 1 {
		t.Fatal("category not cleared")
	}

	bulk(`{"ids":[1],"action":"delete"}`, 200)
	var trash []struct {
		Name string `json:"name"`
	}
	json.Unmarshal(s.do("GET", "/api/v1/items/trash", "", "", 200), &trash)
	if len(trash) != 1 || trash[0].Name != "a" {
		t.Fatalf("trash = %+v", trash)
	}
	bulk(`{"ids":[1],"action":"restore"}`, 200)
	if count(`SELECT COUNT(*) FROM items WHERE archived = 1`) != 0 {
		t.Fatal("not restored")
	}
	if count(`SELECT item_count FROM report_location_hierarchy WHERE path = 'Room'`) != 2 {
		t.Fatal("location view wrong")
	}

	read, _ := s.newKey(`{"name":"reader"}`)
	s.do("POST", "/api/external/v1/items/bulk", `{"ids":[1],"action":"delete"}`, read, 403)
}

func TestHealth(t *testing.T) {
	s := newTestServer(t)
	body := string(s.do("GET", "/api/v1/health", "", "", 200))
	if !strings.Contains(body, `"database":{"status":"ok"}`) || !strings.Contains(body, "free_bytes") {
		t.Fatalf("health = %s", body)
	}
	s.db.Close()
	s.do("GET", "/api/v1/health", "", "", 503)
}

func TestRateLimit(t *testing.T) {
	e := echo.New()
	e.IPExtractor = ClientIP
	e.Use(RateLimit(0.001, 0.001))
	ok := func(c echo.Context) error { return c.NoContent(http.StatusOK) }
	e.Any("/*", ok)
	send := func(method, path, peer, forwarded string) int {
		req := httptest.NewRequest(method, path, nil)
		req.RemoteAddr = peer
		if forwarded != "" {
			req.Header.Set(echo.HeaderXForwardedFor, forwarded)
		}
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		return rec.Code
	}
	drain := func(method, path, peer, forwarded string, allowed int) {
		t.Helper()
		for i := range allowed {
			if code := send(method, path, peer, forwarded); code != 200 {
				t.Fatalf("%s %s request %d = %d", method, path, i, code)
			}
		}
		if code := send(method, path, peer, forwarded); code != 429 {
			t.Fatalf("%s %s past the burst = %d", method, path, code)
		}
	}
	drain("POST", "/api/v1/images/items/1", "127.0.0.1:1", "10.0.0.1", uploadBurst)
	drain("GET", "/api/v1/items", "127.0.0.1:1", "10.0.0.2", requestBurst)
	// Other clients and health checks are unaffected.
	if send("GET", "/api/v1/items", "127.0.0.1:1", "10.0.0.3") != 200 || send("GET", "/api/v1/health", "127.0.0.1:1", "10.0.0.2") != 200 {
		t.Fatal("limit leaked to another client or to health")
	}
	// A remote peer cannot dodge the limit by inventing the header.
	drain("GET", "/x", "192.0.2.1:1", "10.0.0.4", requestBurst)
	if send("GET", "/x", "192.0.2.1:1", "10.0.0.5") != 429 {
		t.Fatal("forwarded header trusted from a remote peer")
	}
}

func TestMaintain(t *testing.T) {
	s := newTestServer(t)
	s.db.MustExec(`CREATE TABLE junk (x BLOB)`)
	s.db.MustExec(`INSERT INTO junk VALUES (zeroblob(4000000))`)
	s.db.MustExec(`DROP TABLE junk`)
	vacuumed, err := db.Maintain(s.db)
	if err != nil || !vacuumed {
		t.Fatalf("vacuumed = %v, err = %v", vacuumed, err)
	}
}

func TestS3SecretIsNeverExposed(t *testing.T) {
	s := newTestServer(t)
	const secret = "s3cret-bucket-key"
	stored := func() (v string) {
		s.db.Get(&v, `SELECT secret_key FROM s3_settings WHERE id = 1`)
		return s.decrypt("s3_settings.secret_key", v)
	}
	put := func(body string, want int) string {
		t.Helper()
		out := string(s.do("PUT", "/api/v1/backups/s3", body, "", want))
		if strings.Contains(out, secret) {
			t.Fatalf("secret leaked: %s", out)
		}
		return out
	}

	put(`{"enabled":true,"bucket":"backups"}`, 400)
	// Saved but disabled, so no connection is attempted.
	out := put(`{"endpoint":"nas:9000","bucket":"backups","access_key":"id","secret_key":"`+secret+`"}`, 200)
	if !strings.Contains(out, `"secret_key_set":true`) {
		t.Fatalf("not reported as set: %s", out)
	}
	if got := string(s.do("GET", "/api/v1/backups/s3", "", "", 200)); strings.Contains(got, secret) {
		t.Fatalf("secret leaked: %s", got)
	}
	// An empty secret keeps it, for the same endpoint only.
	put(`{"endpoint":"https://nas:9000","bucket":"other-bucket","access_key":"id"}`, 200)
	if stored() != secret {
		t.Fatal("secret not kept")
	}

	var run struct {
		DataFile string `json:"data_file"`
	}
	json.Unmarshal(s.do("POST", "/api/v1/backups/run?force=true", "", "", 200), &run)
	archive, err := zip.OpenReader(filepath.Join(s.root, "backups", run.DataFile))
	if err != nil {
		t.Fatal(err)
	}
	defer archive.Close()
	for _, f := range archive.File {
		rc, _ := f.Open()
		data, _ := io.ReadAll(rc)
		rc.Close()
		if strings.Contains(string(data), secret) {
			t.Fatalf("secret found in backup entry %s", f.Name)
		}
	}
	if stored() != secret {
		t.Fatal("backup altered the live database")
	}

	put(`{"endpoint":"elsewhere:9000","bucket":"backups","access_key":"id"}`, 200)
	if stored() != "" {
		t.Fatal("secret carried to a new endpoint")
	}
	s.do("POST", "/api/v1/backups/s3/sync", "", "", 400)
	key, _ := s.newKey(`{"name":"w","scope":"write"}`)
	s.do("GET", "/api/external/v1/backups/s3", "", key, 404)
}
