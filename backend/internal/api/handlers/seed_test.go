package handlers

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/db"
)

func TestSeedSegmentsAndWipe(t *testing.T) {
	database, err := db.Open(filepath.Join(t.TempDir(), "homevault.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()
	// A user-owned segment sharing a sample name must be reused and kept.
	database.MustExec(`INSERT INTO segments (name) VALUES ('Workshop')`)

	h := NewSeedHandler(database)
	call := func(fn echo.HandlerFunc) {
		req := httptest.NewRequest(http.MethodPost, "/", nil)
		if err := fn(echo.New().NewContext(req, httptest.NewRecorder())); err != nil {
			t.Fatal(err)
		}
	}
	count := func(q string) (n int) {
		if err := database.Get(&n, q); err != nil {
			t.Fatal(err)
		}
		return
	}

	call(h.Seed)
	if n := count(`SELECT COUNT(*) FROM segments`); n != 3 {
		t.Fatalf("segments after seed = %d, want 3", n)
	}
	if n := count(`SELECT COUNT(*) FROM containers WHERE segment_id IS NOT NULL`); n != 3 {
		t.Fatalf("assigned rooms = %d, want 3", n)
	}

	call(h.Wipe)
	if n := count(`SELECT COUNT(*) FROM segments WHERE name = 'Workshop'`); n != 1 {
		t.Fatalf("user segment removed by wipe")
	}
	if n := count(`SELECT COUNT(*) FROM segments`); n != 1 {
		t.Fatalf("segments after wipe = %d, want 1", n)
	}
}
