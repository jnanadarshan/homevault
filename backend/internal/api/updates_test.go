package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync/atomic"
	"testing"

	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/api/handlers"
	"github.com/jnanadarshan/homevault/backend/internal/db"
)

func newUpdateServer(t *testing.T, opts handlers.UpdateOptions) *testServer {
	t.Helper()
	root := t.TempDir()
	database, err := db.Open(filepath.Join(root, "db", "homevault.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	e := echo.New()
	cleanup := RegisterRoutes(e, database, filepath.Join(root, "images"), filepath.Join(root, "db", "homevault.db"), root,
		filepath.Join(root, "backups"), "webp", Options{Updates: opts})
	t.Cleanup(func() { cleanup(); database.Close() })
	return &testServer{t, e, database, root}
}

// fakeGitHub answers every request with the given status and body.
func fakeGitHub(t *testing.T, status int, body string) (url string, calls *atomic.Int32) {
	t.Helper()
	calls = new(atomic.Int32)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.WriteHeader(status)
		w.Write([]byte(body))
	}))
	t.Cleanup(srv.Close)
	return srv.URL, calls
}

func updateStatus(t *testing.T, body []byte) (s handlers.UpdateStatus) {
	t.Helper()
	if err := json.Unmarshal(body, &s); err != nil {
		t.Fatal(err)
	}
	return s
}

func TestUpdateCheck(t *testing.T) {
	const page = "https://github.com/jnanadarshan/homevault/releases"
	for _, tc := range []struct {
		name, current, body string
		status              int
		available, failed   bool
		link                string
	}{
		{"newer", "3.1.4", `{"tag_name":"v3.2.0","html_url":"` + page + `/tag/v3.2.0"}`, 200, true, false, page + "/tag/v3.2.0"},
		{"numeric order", "3.9.0", `{"tag_name":"v3.10.0"}`, 200, true, false, page},
		{"same", "3.1.4", `{"tag_name":"v3.1.4"}`, 200, false, false, page},
		{"older", "4.0.0", `{"tag_name":"v3.9.9"}`, 200, false, false, page},
		{"foreign link", "1.0.0", `{"tag_name":"v2.0.0","html_url":"javascript:alert(1)"}`, 200, true, false, page},
		{"no release", "3.1.4", `{}`, 404, false, false, ""},
		{"rate limited", "3.1.4", `{}`, 403, false, true, ""},
		{"odd tag", "3.1.4", `{"tag_name":"nightly"}`, 200, false, true, ""},
		{"not json", "3.1.4", `<html>`, 200, false, true, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			url, _ := fakeGitHub(t, tc.status, tc.body)
			s := newUpdateServer(t, handlers.UpdateOptions{Current: tc.current, URL: url})
			got := updateStatus(t, s.do("POST", "/api/v1/updates/check", "", "", 200))
			if got.UpdateAvailable != tc.available || (got.Error != "") != tc.failed || got.ReleaseURL != tc.link {
				t.Errorf("status = %+v", got)
			}
		})
	}
}

func TestUpdateCheckSettings(t *testing.T) {
	url, calls := fakeGitHub(t, 200, `{"tag_name":"v9.0.0"}`)
	s := newUpdateServer(t, handlers.UpdateOptions{Current: "3.1.4", URL: url})

	// On by default, and reading the status makes no request.
	if got := updateStatus(t, s.do("GET", "/api/v1/updates", "", "", 200)); !got.Enabled || !got.Supported || calls.Load() != 0 {
		t.Fatalf("initial status = %+v after %d calls", got, calls.Load())
	}
	// Off: no result, no request.
	s.do("PUT", "/api/v1/updates", `{"enabled":false}`, "", 200)
	s.do("POST", "/api/v1/updates/check", "", "", 409)
	if calls.Load() != 0 {
		t.Fatalf("%d requests while off", calls.Load())
	}
	s.do("PUT", "/api/v1/updates", `{}`, "", 400)
	// Turning it on checks at once; asking again straight away does not.
	if got := updateStatus(t, s.do("PUT", "/api/v1/updates", `{"enabled":true}`, "", 200)); !got.UpdateAvailable {
		t.Fatalf("status = %+v", got)
	}
	s.do("POST", "/api/v1/updates/check", "", "", 200)
	if calls.Load() != 1 {
		t.Fatalf("%d requests, want 1", calls.Load())
	}
	// Not for API keys.
	key, _ := s.newKey(`{"name":"k","scope":"write"}`)
	s.do("GET", "/api/external/v1/updates", "", key, 404)
}

func TestUpdateCheckNeverRequests(t *testing.T) {
	url, calls := fakeGitHub(t, 200, `{"tag_name":"v9.0.0"}`)

	locked := newUpdateServer(t, handlers.UpdateOptions{Current: "3.1.4", URL: url, Disabled: true})
	if got := updateStatus(t, locked.do("GET", "/api/v1/updates", "", "", 200)); got.Enabled || !got.Locked {
		t.Fatalf("status = %+v", got)
	}
	locked.do("PUT", "/api/v1/updates", `{"enabled":true}`, "", 409)
	locked.do("POST", "/api/v1/updates/check", "", "", 409)

	for _, version := range []string{"", "0.0.0", "dev"} {
		s := newUpdateServer(t, handlers.UpdateOptions{Current: version, URL: url})
		if got := updateStatus(t, s.do("POST", "/api/v1/updates/check", "", "", 200)); got.Supported || got.UpdateAvailable {
			t.Fatalf("version %q: status = %+v", version, got)
		}
	}
	if calls.Load() != 0 {
		t.Fatalf("%d requests", calls.Load())
	}
}
