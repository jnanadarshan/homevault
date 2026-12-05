package api

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func TestRoles(t *testing.T) {
	s := newTestServer(t)
	call := func(who map[string]string, method, path, body string, want int) []byte {
		t.Helper()
		rec := s.send(method, "/api/v1"+path, body, who)
		if rec.Code != want {
			t.Fatalf("%s %s = %d, want %d: %s", method, path, rec.Code, want, rec.Body.String())
		}
		return rec.Body.Bytes()
	}
	login := func(path, body string, want int) map[string]string {
		t.Helper()
		rec := s.send("POST", "/api/v1"+path, body, nil)
		if rec.Code != want {
			t.Fatalf("%s = %d: %s", path, rec.Code, rec.Body.String())
		}
		for _, c := range rec.Result().Cookies() {
			return map[string]string{"Cookie": c.Name + "=" + c.Value}
		}
		t.Fatal("no cookie")
		return nil
	}

	// User management needs login to be on.
	call(nil, "GET", "/users", "", 400)
	call(nil, "POST", "/users", `{"username":"x","password":"password1","role":"admin"}`, 400)

	admin := login("/auth/setup", `{"username":"ann","password":"password1"}`, 201)
	call(admin, "POST", "/users", `{"username":"ed","password":"password1","role":"editor"}`, 201)
	call(admin, "POST", "/users", `{"username":"vic","password":"password1","role":"viewer"}`, 201)
	call(admin, "POST", "/users", `{"username":"ED","password":"password1","role":"viewer"}`, 409)
	call(admin, "POST", "/users", `{"username":"bob","password":"password1","role":"root"}`, 400)
	if body := string(call(admin, "GET", "/users", "", 200)); strings.Contains(body, "password") || strings.Contains(body, "$2a$") {
		t.Fatalf("user list exposes passwords: %s", body)
	}
	editor := login("/auth/login", `{"username":"ed","password":"password1"}`, 200)
	viewer := login("/auth/login", `{"username":"vic","password":"password1"}`, 200)

	call(admin, "POST", "/floors", `{"name":"Ground"}`, 201)                    // floor 1
	call(admin, "POST", "/containers", `{"name":"Kitchen","type":"room"}`, 201) // 1
	call(admin, "POST", "/containers", `{"name":"Shelf","type":"shelf","parent_id":1}`, 201)
	call(admin, "POST", "/items", `{"name":"Pan","container_id":2}`, 201)

	// A viewer reads and nothing else.
	for _, path := range []string{"/items", "/items/1", "/containers", "/floors", "/search?q=pan", "/audit", "/trash", "/sync/bootstrap", "/stats"} {
		call(viewer, "GET", path, "", 200)
	}
	for _, w := range [][3]string{
		{"POST", "/items", `{"name":"x"}`}, {"PUT", "/items/1", `{"name":"x"}`}, {"DELETE", "/items/1", ""},
		{"POST", "/items/bulk", `{"ids":[1],"action":"delete"}`}, {"POST", "/items/1/move", `{"to_container_id":1}`},
		{"PUT", "/containers/2", `{"name":"x"}`}, {"PUT", "/floors/1", `{"name":"x"}`}, {"POST", "/tags", `{"name":"x"}`},
		{"POST", "/sync", `{"client_id":"v","operations":[]}`}, {"POST", "/trash/restore", `{}`},
		{"POST", "/images/item/1", ""}, {"PUT", "/categories/rename", `{}`},
	} {
		call(viewer, w[0], w[1], w[2], 403)
	}

	// Neither editors nor viewers reach the admin areas.
	for _, who := range []map[string]string{editor, viewer} {
		for _, w := range [][2]string{
			{"GET", "/users"}, {"POST", "/users"}, {"DELETE", "/users/1"}, {"GET", "/backups"}, {"GET", "/backups/settings"},
			{"GET", "/updates"}, {"PUT", "/updates"}, {"POST", "/updates/check"},
			{"GET", "/backups/download/x.zip"}, {"POST", "/backups/run"}, {"GET", "/backups/s3"}, {"GET", "/api-keys"},
			{"POST", "/api-keys"}, {"GET", "/db/tables"}, {"PUT", "/db/tables/containers/1"}, {"POST", "/seed-data"},
			{"DELETE", "/seed-data"}, {"GET", "/seed-data/status"},
		} {
			call(who, w[0], w[1], "{}", 403)
		}
		call(who, "POST", "/auth/disable", `{"password":"password1"}`, 403)
		if body := string(call(who, "GET", "/audit?per_page=100", "", 200)); strings.Contains(body, `"table":"users"`) {
			t.Fatal("account history shown to a non-admin")
		}
	}

	// An editor edits anything, but adds and deletes no floors or rooms.
	call(editor, "POST", "/items", `{"name":"Pot","container_id":2}`, 201)
	call(editor, "PUT", "/items/1", `{"name":"Wok"}`, 200)
	call(editor, "DELETE", "/items/2", "", 204)
	call(editor, "PUT", "/floors/1", `{"name":"Ground floor","level":0}`, 200)
	call(editor, "PUT", "/containers/1", `{"name":"Big kitchen"}`, 200)
	call(editor, "PUT", "/containers/1", `{"type":"room"}`, 200)
	call(editor, "POST", "/containers", `{"name":"Box","type":"box","code":"B1","parent_id":1}`, 201) // 3
	call(editor, "DELETE", "/containers/3", "", 204)
	call(editor, "POST", "/trash/restore", `{"kind":"container","id":3}`, 200)
	call(editor, "POST", "/floors", `{"name":"Attic"}`, 403)
	call(editor, "DELETE", "/floors/1", "", 403)
	call(editor, "POST", "/containers", `{"name":"Den","type":"room"}`, 403)
	call(editor, "POST", "/containers", `{"name":"Den","type":"Room "}`, 403)
	call(editor, "POST", "/containers", `{"name":"Den"}`, 403) // room is the default
	call(editor, "DELETE", "/containers/1", "", 403)
	call(editor, "PUT", "/containers/1", `{"type":"shelf"}`, 403)
	call(editor, "PUT", "/containers/2", `{"type":"room"}`, 403)

	// …including through offline sync.
	op := func(id, entity, operation string, entityID int, payload string) string {
		return fmt.Sprintf(`{"op_id":%q,"entity_type":%q,"entity_id":%d,"operation":%q,"payload":%s,"client_updated_at":9999999999999}`, id, entity, entityID, operation, payload)
	}
	var synced struct {
		Applied []string
	}
	json.Unmarshal(call(editor, "POST", "/sync", `{"client_id":"e","operations":[`+strings.Join([]string{
		op("a", "floor", "CREATE", 0, `{"name":"x"}`), op("b", "floor", "DELETE", 1, `{}`),
		op("c", "container", "CREATE", 0, `{"name":"x","type":"room"}`), op("d", "container", "CREATE", 0, `{"name":"x"}`),
		op("e", "container", "DELETE", 1, `{}`), op("f", "container", "UPDATE", 1, `{"name":"x","type":"box"}`),
		op("g", "container", "UPDATE", 1, `{"name":"x","type":"room","archived":true}`),
		op("h", "container", "UPDATE", 2, `{"name":"x","type":"room"}`),
		op("ok", "container", "UPDATE", 1, `{"name":"Synced","type":"room","color":"#000000"}`),
	}, ",")+`]}`, 200), &synced)
	if len(synced.Applied) != 1 || synced.Applied[0] != "ok" {
		t.Fatalf("applied = %v", synced.Applied)
	}

	// Floors and rooms deleted by the admin stay deleted for the editor.
	call(admin, "POST", "/containers", `{"name":"Spare","type":"room"}`, 201)
	var spare struct{ ID int }
	s.db.Get(&spare.ID, `SELECT MAX(id) FROM containers`)
	call(admin, "DELETE", fmt.Sprintf("/containers/%d", spare.ID), "", 204)
	call(editor, "POST", "/trash/restore", fmt.Sprintf(`{"kind":"container","id":%d}`, spare.ID), 403)
	call(admin, "POST", "/floors", `{"name":"Attic"}`, 201)
	call(admin, "DELETE", "/floors/2", "", 204)
	var deleted int
	s.db.Get(&deleted, `SELECT MAX(id) FROM audit_log WHERE table_name = 'floors' AND action = 'delete'`)
	call(editor, "POST", "/trash/restore", fmt.Sprintf(`{"kind":"floor","id":%d}`, deleted), 403)
	call(admin, "POST", "/trash/restore", fmt.Sprintf(`{"kind":"floor","id":%d}`, deleted), 200)

	// The history names the user.
	var actor string
	s.db.Get(&actor, `SELECT actor FROM audit_log WHERE table_name = 'items' AND action = 'update' ORDER BY id LIMIT 1`)
	if actor != "user: ed" {
		t.Fatalf("actor = %q", actor)
	}

	// Role changes apply at once; there is always an admin.
	call(admin, "PUT", "/users/2", `{"role":"viewer"}`, 200)
	call(editor, "POST", "/items", `{"name":"x"}`, 403)
	call(admin, "PUT", "/users/1", `{"role":"viewer"}`, 409)
	call(admin, "DELETE", "/users/1", "", 409)
	call(admin, "PUT", "/users/1", `{"password":"password2"}`, 400)
	// A reset password signs the user out; deleting an account does too.
	call(admin, "PUT", "/users/2", `{"password":"password2"}`, 200)
	call(editor, "GET", "/items", "", 401)
	call(admin, "DELETE", "/users/3", "", 204)
	call(viewer, "GET", "/items", "", 401)
	// Anyone may change their own password.
	editor = login("/auth/login", `{"username":"ed","password":"password2"}`, 200)
	call(editor, "PUT", "/auth/credentials", `{"username":"ann","password":"password3","current_password":"password2"}`, 409)
	call(editor, "PUT", "/auth/credentials", `{"username":"ed","password":"password3","current_password":"password2"}`, 200)

	history := string(call(admin, "GET", "/audit?table=users&per_page=100", "", 200))
	if !strings.Contains(history, "vic") || strings.Contains(history, "$2a$") || !strings.Contains(history, `"field":"role"`) {
		t.Fatalf("account history: %s", history)
	}
}
