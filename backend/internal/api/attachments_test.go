package api

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func newItem(s *testServer, body string) (id int64) {
	var out struct {
		ID int64 `json:"id"`
	}
	json.Unmarshal(s.do("POST", "/api/v1/items", body, "", 201), &out)
	return out.ID
}

func TestAttachments(t *testing.T) {
	root := t.TempDir()
	s := newTestServerAt(t, root)
	item := newItem(s, `{"name":"Fridge"}`)
	list := fmt.Sprintf("/api/v1/items/%d/attachments", item)
	pdf := []byte("%PDF-1.4\n%test\n")

	if rec := s.upload(list, "file", "page.html", "application/pdf", []byte("<script>alert(1)</script>"), nil); rec.Code != 415 {
		t.Fatalf("HTML dressed as PDF: %d %s", rec.Code, rec.Body)
	}
	if rec := s.upload(list, "file", "a.pdf", "application/pdf", pdf, map[string]string{"kind": "nonsense"}); rec.Code != 400 {
		t.Fatalf("unknown kind: %d", rec.Code)
	}
	if rec := s.upload("/api/v1/items/999/attachments", "file", "a.pdf", "", pdf, nil); rec.Code != 404 {
		t.Fatalf("missing item: %d", rec.Code)
	}
	rec := s.upload(list, "file", `..\..\bill".html`, "text/html", pdf, map[string]string{"kind": "receipt"})
	if rec.Code != 201 {
		t.Fatalf("upload: %d %s", rec.Code, rec.Body)
	}
	var a struct {
		ID       int64  `json:"id"`
		Name     string `json:"original_name"`
		Filename string `json:"filename"`
	}
	json.Unmarshal(rec.Body.Bytes(), &a)
	if a.Name != `bill".pdf` || a.Filename != "" {
		t.Fatalf("name %q, stored path exposed %q", a.Name, a.Filename)
	}

	file := fmt.Sprintf("/api/v1/attachments/%d/file", a.ID)
	got := s.send("GET", file, "", nil)
	if got.Code != 200 || got.Body.String() != string(pdf) || got.Header().Get("Content-Type") != "application/pdf" ||
		!strings.HasPrefix(got.Header().Get("Content-Disposition"), "attachment;") ||
		got.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("download: %d %v %q", got.Code, got.Header(), got.Body)
	}

	var stored string
	if err := s.db.Get(&stored, `SELECT filename FROM attachments WHERE id = ?`, a.ID); err != nil {
		t.Fatal(err)
	}
	// The photo route must not hand out documents.
	for _, path := range []string{"/images/" + stored, "/images/items/../" + stored} {
		if rec := s.send("GET", path, "", nil); rec.Code == 200 {
			t.Fatalf("%s served a document", path)
		}
	}
	onDisk := filepath.Join(root, "images", stored)

	if rec := s.send("DELETE", fmt.Sprintf("/api/v1/attachments/%d", a.ID), "", nil); rec.Code != 204 {
		t.Fatalf("delete: %d %s", rec.Code, rec.Body)
	}
	if _, err := os.Stat(onDisk); !os.IsNotExist(err) {
		t.Fatal("deleted file left in place")
	}
	var trash []struct {
		Kind string `json:"kind"`
		ID   int64  `json:"id"`
		Name string `json:"name"`
	}
	json.Unmarshal(s.send("GET", "/api/v1/trash", "", nil).Body.Bytes(), &trash)
	if len(trash) != 1 || trash[0].Kind != "attachment" || trash[0].Name != `bill".pdf — Fridge` {
		t.Fatalf("trash: %+v", trash)
	}
	if rec := s.send("POST", "/api/v1/trash/restore", fmt.Sprintf(`{"kind":"attachment","id":%d}`, trash[0].ID), nil); rec.Code != 200 {
		t.Fatalf("restore: %d %s", rec.Code, rec.Body)
	}
	if rec := s.send("GET", file, "", nil); rec.Code != 200 {
		t.Fatalf("restored download: %d %s", rec.Code, rec.Body)
	}
	history := s.send("GET", fmt.Sprintf("/api/v1/audit?table=items&row_id=%d", item), "", nil).Body.String()
	if !strings.Contains(history, `"table":"attachments"`) {
		t.Fatalf("item history misses the attachment: %s", history)
	}
}

func TestAlerts(t *testing.T) {
	s := newTestServer(t)
	day := func(offset int) string { return time.Now().AddDate(0, 0, offset).Format("2006-01-02") }
	for _, body := range []string{
		fmt.Sprintf(`{"name":"Soon","warranty_expiry":%q}`, day(10)),
		fmt.Sprintf(`{"name":"Lapsed","expiry_date":%q}`, day(-5)),
		fmt.Sprintf(`{"name":"LongGone","warranty_expiry":%q}`, day(-90)),
		fmt.Sprintf(`{"name":"Later","warranty_expiry":%q}`, day(100)),
		`{"name":"Garbage","warranty_expiry":"someday"}`,
	} {
		newItem(s, body)
	}
	read := func(query string) string {
		var alerts []struct {
			Name string `json:"name"`
			Type string `json:"type"`
			Days int    `json:"days_left"`
		}
		rec := s.send("GET", "/api/v1/alerts"+query, "", nil)
		if rec.Code != 200 {
			t.Fatalf("alerts: %d %s", rec.Code, rec.Body)
		}
		json.Unmarshal(rec.Body.Bytes(), &alerts)
		return fmt.Sprint(alerts)
	}
	if got := read(""); got != "[{Lapsed expiry -5} {Soon warranty 10}]" {
		t.Fatalf("default window: %s", got)
	}
	if got := read("?days=120"); got != "[{Lapsed expiry -5} {Soon warranty 10} {Later warranty 100}]" {
		t.Fatalf("wide window: %s", got)
	}
	if rec := s.send("GET", "/api/v1/alerts?days=9999", "", nil); rec.Code != 400 {
		t.Fatalf("huge window: %d", rec.Code)
	}
}
