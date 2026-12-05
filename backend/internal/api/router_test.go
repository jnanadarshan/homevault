package api

import (
	"archive/zip"
	"encoding/json"
	"io"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/db"
)

type testServer struct {
	t    *testing.T
	e    *echo.Echo
	db   *sqlx.DB
	root string
}

func newTestServer(t *testing.T) *testServer {
	t.Helper()
	return newTestServerAt(t, t.TempDir())
}

// newTestServerAt starts a server on an existing data directory.
func newTestServerAt(t *testing.T, root string) *testServer {
	t.Helper()
	database, err := db.Open(filepath.Join(root, "db", "homevault.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	e := echo.New()
	cleanup := RegisterRoutes(e, database, filepath.Join(root, "images"), filepath.Join(root, "db", "homevault.db"), root, filepath.Join(root, "backups"), "webp")
	os.MkdirAll(filepath.Join(root, "images"), 0755)
	t.Cleanup(func() { cleanup(); database.Close() })
	return &testServer{t, e, database, root}
}

// do sends a request, optionally with an API key, and checks the status code.
func (s *testServer) do(method, path, body, key string, want int) []byte {
	s.t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	}
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	rec := httptest.NewRecorder()
	s.e.ServeHTTP(rec, req)
	if rec.Code != want {
		s.t.Fatalf("%s %s = %d, want %d: %s", method, path, rec.Code, want, rec.Body.String())
	}
	return rec.Body.Bytes()
}

func (s *testServer) newKey(body string) (key string, id int) {
	s.t.Helper()
	var out struct {
		ID  int    `json:"id"`
		Key string `json:"key"`
	}
	json.Unmarshal(s.do("POST", "/api/v1/api-keys", body, "", 201), &out)
	return out.Key, out.ID
}

func TestAPIKeys(t *testing.T) {
	s := newTestServer(t)
	read, readID := s.newKey(`{"name":"reader"}`)
	write, _ := s.newKey(`{"name":"writer","scope":"write","expires_in_days":1}`)
	s.do("POST", "/api/v1/api-keys", `{"name":"x","scope":"admin"}`, "", 400)

	s.do("GET", "/api/external/v1/items", "", "", 401)
	s.do("GET", "/api/external/v1/items", "", "hv_wrong", 401)
	s.do("GET", "/api/external/v1/no-such-route", "", "", 401)
	s.do("GET", "/api/external/v1/items", "", read, 200)
	s.do("POST", "/api/external/v1/items", `{"name":"a"}`, read, 403)
	s.do("POST", "/api/external/v1/items", `{"name":"a"}`, write, 201)

	// Administration is not reachable with any key.
	for _, path := range []string{"/api-keys", "/db/tables", "/backups/settings", "/seed-data/status"} {
		s.do("GET", "/api/external/v1"+path, "", write, 404)
	}

	list := string(s.do("GET", "/api/v1/api-keys", "", "", 200))
	if strings.Contains(list, read) || strings.Contains(list, "key_hash") || !strings.Contains(list, "last_used_at") {
		t.Fatalf("unexpected key listing: %s", list)
	}

	s.db.MustExec(`UPDATE api_keys SET expires_at = '2000-01-01T00:00:00Z' WHERE scope = 'write'`)
	s.do("GET", "/api/external/v1/items", "", write, 401)

	s.do("DELETE", "/api/v1/api-keys/"+strconv.Itoa(readID), "", "", 204)
	s.do("GET", "/api/external/v1/items", "", read, 401)
}

func TestNASPasswordIsNeverExposed(t *testing.T) {
	s := newTestServer(t)
	const secret = "s3cret-nas-pw"
	check := func(body []byte, set bool) {
		t.Helper()
		if strings.Contains(string(body), secret) {
			t.Fatalf("password leaked: %s", body)
		}
		var out struct {
			Set bool `json:"nfs_password_set"`
		}
		json.Unmarshal(body, &out)
		if out.Set != set {
			t.Fatalf("nfs_password_set = %v, want %v: %s", out.Set, set, body)
		}
	}
	stored := func() (v string) {
		s.db.Get(&v, `SELECT nfs_password FROM backup_settings WHERE id = 1`)
		return s.decrypt("backup_settings.nfs_password", v)
	}

	check(s.do("PUT", "/api/v1/backups/settings", `{"external_ip":"nas","nfs_username":"u","nfs_password":"`+secret+`"}`, "", 200), true)
	check(s.do("GET", "/api/v1/backups/settings", "", "", 200), true)
	// Omitted or empty keeps it.
	check(s.do("PUT", "/api/v1/backups/settings", `{"nfs_password":"","max_backups":3}`, "", 200), true)
	if stored() != secret {
		t.Fatalf("password not kept")
	}

	// The database inside a backup carries no password.
	var run struct {
		DataFile string `json:"data_file"`
	}
	json.Unmarshal(s.do("POST", "/api/v1/backups/run", "", "", 200), &run)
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
			t.Fatalf("password found in backup entry %s", f.Name)
		}
	}
	if stored() != secret {
		t.Fatalf("backup altered the live database")
	}

	// Changing host drops the saved password.
	check(s.do("PUT", "/api/v1/backups/settings", `{"external_ip":"elsewhere"}`, "", 200), false)
	check(s.do("PUT", "/api/v1/backups/settings", `{"nfs_password":"`+secret+`"}`, "", 200), true)
	check(s.do("PUT", "/api/v1/backups/settings", `{"clear_nfs_password":true}`, "", 200), false)
}

func TestContainerClearFieldsAndFloorDelete(t *testing.T) {
	s := newTestServer(t)
	s.do("POST", "/api/v1/floors", `{"name":"G"}`, "", 201)
	s.do("POST", "/api/v1/containers", `{"name":"Room","floor_id":1,"description":"d","notes":"n","code":"R1"}`, "", 201)
	s.do("POST", "/api/v1/containers", `{"name":"Shelf","type":"shelf","parent_id":1}`, "", 201)
	s.do("POST", "/api/v1/containers", `{"type":"box","code":"B1","parent_id":2}`, "", 201)

	if msg := string(s.do("DELETE", "/api/v1/floors/1", "", "", 409)); !strings.Contains(msg, "1 container") {
		t.Fatalf("unclear message: %s", msg)
	}

	s.do("PUT", "/api/v1/containers/1", `{"name":"Room 2"}`, "", 200)
	got := string(s.do("GET", "/api/v1/containers/1", "", "", 200))
	if !strings.Contains(got, `"description":"d"`) || !strings.Contains(got, `"floor_id":1`) {
		t.Fatalf("omitted fields changed: %s", got)
	}
	s.do("PUT", "/api/v1/containers/1", `{"description":null,"notes":"","code":"","floor_id":null}`, "", 200)
	var left int
	s.db.Get(&left, `SELECT COUNT(*) FROM containers WHERE id = 1 AND description IS NULL AND notes IS NULL AND code IS NULL AND floor_id IS NULL`)
	if left != 1 {
		t.Fatalf("fields were not cleared")
	}
	s.do("PUT", "/api/v1/containers/2", `{"parent_id":null}`, "", 200)
	s.do("PUT", "/api/v1/containers/2", `{"parent_id":3}`, "", 400) // its own child
	s.do("PUT", "/api/v1/containers/2", `{"parent_id":99}`, "", 400)
	s.do("PUT", "/api/v1/containers/3", `{"code":""}`, "", 400) // boxes need a code
	s.do("PUT", "/api/v1/containers/3", `{"floor_id":"one"}`, "", 400)

	// Only an archived container still references the floor.
	s.db.MustExec(`UPDATE containers SET floor_id = 1, archived = 1 WHERE id = 3`)
	s.do("DELETE", "/api/v1/floors/1", "", "", 204)
}

func TestItemTags(t *testing.T) {
	s := newTestServer(t)
	s.do("POST", "/api/v1/items", `{"name":"a","tags":[{"name":" red "},{"name":""},{"name":"red"}]}`, "", 201)
	got := string(s.do("GET", "/api/v1/items/1", "", "", 200))
	if !strings.Contains(got, `"tags":[{"id":1,"name":"red","color":"#6366f1"}]`) {
		t.Fatalf("tags = %s", got)
	}
}
