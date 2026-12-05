package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/db"
	"github.com/jnanadarshan/homevault/backend/internal/models"
)

func TestSegmentCountsUnassignAndDelete(t *testing.T) {
	database, err := db.Open(filepath.Join(t.TempDir(), "homevault.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	database.MustExec(`INSERT INTO segments (id, name) VALUES (1, 'Garage')`)
	database.MustExec(`INSERT INTO containers (id, name, type, segment_id) VALUES (1, 'Room', 'room', 1)`)
	database.MustExec(`INSERT INTO containers (id, name, type, parent_id) VALUES (2, 'Shelf', 'shelf', 1)`)
	database.MustExec(`INSERT INTO containers (id, name, type, parent_id) VALUES (3, 'Box', 'box', 2)`)
	database.MustExec(`INSERT INTO items (name, container_id) VALUES ('Drill', 3)`)

	e := echo.New()
	call := func(fn echo.HandlerFunc, method, body string, id int64) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "/", strings.NewReader(body))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		rec := httptest.NewRecorder()
		c := e.NewContext(req, rec)
		c.SetParamNames("id")
		c.SetParamValues(strconv.FormatInt(id, 10))
		if err := fn(c); err != nil {
			t.Fatalf("%s: %v", method, err)
		}
		return rec
	}
	segments := NewSegmentHandler(database)
	containers := NewContainerHandler(database)
	getSegment := func() (s models.Segment) {
		json.Unmarshal(call(segments.Get, http.MethodGet, "", 1).Body.Bytes(), &s)
		return
	}

	if s := getSegment(); s.ContainerCount != 3 || s.ItemCount != 1 {
		t.Fatalf("inherited counts = %d containers, %d items; want 3, 1", s.ContainerCount, s.ItemCount)
	}
	var room models.Container
	json.Unmarshal(call(containers.Get, http.MethodGet, "", 1).Body.Bytes(), &room)
	if room.SegmentName == nil || *room.SegmentName != "Garage" {
		t.Fatalf("segment_name = %v, want Garage", room.SegmentName)
	}

	for _, q := range []string{"flat=true&include_all=true", "include_all=true", "flat=true&segment_id=1"} {
		rec := httptest.NewRecorder()
		if err := containers.List(e.NewContext(httptest.NewRequest(http.MethodGet, "/?"+q, nil), rec)); err != nil {
			t.Fatalf("list %s: %v", q, err)
		}
		if !strings.Contains(rec.Body.String(), `"segment_name":"Garage"`) {
			t.Fatalf("list %s lacks segment_name: %s", q, rec.Body.String())
		}
	}

	// Omitting segment_id keeps it; 0 clears it.
	call(containers.Update, http.MethodPut, `{"name":"Room 2"}`, 1)
	if s := getSegment(); s.ContainerCount != 3 {
		t.Fatalf("segment lost on unrelated update")
	}
	call(containers.Update, http.MethodPut, `{"segment_id":0}`, 1)
	if s := getSegment(); s.ContainerCount != 0 || s.ItemCount != 0 {
		t.Fatalf("segment_id 0 did not unassign: %+v", s)
	}

	call(containers.Update, http.MethodPut, `{"segment_id":1}`, 1)
	if rec := call(segments.Delete, http.MethodDelete, "", 1); rec.Code != http.StatusNoContent {
		t.Fatalf("delete status = %d", rec.Code)
	}
	var assigned int
	database.Get(&assigned, `SELECT COUNT(*) FROM containers WHERE segment_id IS NOT NULL`)
	if assigned != 0 {
		t.Fatalf("%d containers still assigned after delete", assigned)
	}
}
