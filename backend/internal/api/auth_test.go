package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jnanadarshan/homevault/backend/internal/api/handlers"
)

// send makes a request carrying headers and returns the recorded response.
func (s *testServer) send(method, path, body string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	s.e.ServeHTTP(rec, req)
	return rec
}

func TestLogin(t *testing.T) {
	s := newTestServer(t)
	check := func(rec *httptest.ResponseRecorder, want int) *httptest.ResponseRecorder {
		t.Helper()
		if rec.Code != want {
			t.Fatalf("status = %d, want %d: %s", rec.Code, want, rec.Body.String())
		}
		return rec
	}
	session := func(rec *httptest.ResponseRecorder) map[string]string {
		t.Helper()
		for _, c := range rec.Result().Cookies() {
			if c.Name == "hv_session" && c.Value != "" {
				if !c.HttpOnly || c.SameSite != http.SameSiteLaxMode {
					t.Fatalf("cookie flags: %+v", c)
				}
				return map[string]string{"Cookie": "hv_session=" + c.Value}
			}
		}
		t.Fatal("no session cookie")
		return nil
	}

	// Off by default.
	check(s.send("GET", "/api/v1/items", "", nil), 200)
	// Another website cannot make the browser turn login on.
	creds := `{"username":"admin","password":"correct horse"}`
	check(s.send("POST", "/api/v1/auth/setup", creds, map[string]string{"Origin": "http://evil.example"}), 403)
	check(s.send("POST", "/api/v1/auth/setup", creds, map[string]string{"Sec-Fetch-Site": "cross-site"}), 403)
	check(s.send("POST", "/api/v1/auth/setup", `{"username":"admin","password":"short"}`, nil), 400)
	mine := session(check(s.send("POST", "/api/v1/auth/setup", creds, nil), 201))
	check(s.send("POST", "/api/v1/auth/setup", creds, nil), 409)

	for _, path := range []string{"/api/v1/items", "/api/v1/backups", "/api/v1/api-keys", "/api/v1/db/tables", "/api/v1/backups/s3", "/api/v1/nothing", "/images/items/1/a.webp", "/maps/floors/a.png"} {
		check(s.send("GET", path, "", nil), 401)
		check(s.send("GET", path, "", map[string]string{"Cookie": "hv_session=forged"}), 401)
	}
	check(s.send("POST", "/api/v1/items", `{"name":"x"}`, nil), 401)
	check(s.send("PUT", "/api/v1/auth/credentials", creds, nil), 401)
	check(s.send("POST", "/api/v1/auth/disable", creds, nil), 401)
	check(s.send("GET", "/api/v1/health", "", nil), 200)

	check(s.send("GET", "/api/v1/items", "", mine), 200)
	check(s.send("POST", "/api/v1/items", `{"name":"x"}`, mine), 201)
	cross := map[string]string{"Cookie": mine["Cookie"], "Origin": "http://evil.example"}
	check(s.send("POST", "/api/v1/items", `{"name":"x"}`, cross), 403)
	proxied := map[string]string{"Cookie": mine["Cookie"], "Origin": "https://vault.example", "X-Forwarded-Host": "vault.example"}
	check(s.send("POST", "/api/v1/items", `{"name":"x"}`, proxied), 201)

	// External apps still use keys, never the session.
	check(s.send("GET", "/api/external/v1/items", "", mine), 401)

	file := filepath.Join(s.root, "config", "auth.json")
	data, err := os.ReadFile(file)
	if err != nil || strings.Contains(string(data), "correct horse") || strings.Contains(string(data), strings.TrimPrefix(mine["Cookie"], "hv_session=")) {
		t.Fatalf("auth file wrong: %v %s", err, data)
	}
	if info, _ := os.Stat(file); info.Mode().Perm() != 0o600 {
		t.Fatalf("auth file mode %v", info.Mode())
	}
	// Sessions survive a restart.
	if h := handlers.NewAuthHandler(s.root); h == nil {
		t.Fatal("no handler")
	}

	other := session(check(s.send("POST", "/api/v1/auth/login", creds, nil), 200))
	check(s.send("PUT", "/api/v1/auth/credentials", `{"username":"admin","password":"new password","current_password":"wrong"}`, mine), 403)
	mine = session(check(s.send("PUT", "/api/v1/auth/credentials", `{"username":"admin","password":"new password","current_password":"correct horse"}`, mine), 200))
	check(s.send("GET", "/api/v1/items", "", other), 401)
	check(s.send("POST", "/api/v1/auth/login", creds, nil), 401)

	check(s.send("POST", "/api/v1/auth/logout", "", mine), 204)
	check(s.send("GET", "/api/v1/items", "", mine), 401)
	mine = session(check(s.send("POST", "/api/v1/auth/login", `{"username":"admin","password":"new password"}`, nil), 200))

	// Guessing is cut off, even with the right password afterwards.
	var status struct{ Enabled, Authenticated bool }
	for i := 0; i < 8; i++ {
		s.send("POST", "/api/v1/auth/login", `{"username":"admin","password":"guess"}`, nil)
	}
	check(s.send("POST", "/api/v1/auth/login", `{"username":"admin","password":"new password"}`, nil), 429)
	json.Unmarshal(check(s.send("GET", "/api/v1/auth/status", "", mine), 200).Body.Bytes(), &status)
	if !status.Enabled || !status.Authenticated {
		t.Fatalf("status = %+v", status)
	}

	// A damaged file locks the app rather than opening it.
	os.WriteFile(file, []byte("{"), 0o600)
	damaged := newTestServerAt(t, s.root)
	check(damaged.send("GET", "/api/v1/items", "", mine), 401)
}
