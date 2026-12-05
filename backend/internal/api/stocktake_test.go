package api

import (
	"encoding/json"
	"testing"
)

func TestStocktake(t *testing.T) {
	s := newTestServer(t)
	s.do("POST", "/api/v1/containers", `{"name":"Study","type":"room"}`, "", 201)               // 1
	s.do("POST", "/api/v1/containers", `{"name":"Garage","type":"room"}`, "", 201)              // 2
	s.do("POST", "/api/v1/containers", `{"type":"box","code":"BX-1","parent_id":2}`, "", 201)   // 3
	s.do("POST", "/api/v1/items", `{"name":"drill","container_id":3,"barcode":"ABC"}`, "", 201) // 1
	s.do("POST", "/api/v1/items", `{"name":"saw","container_id":3,"missing_since":"x"}`, "", 201)
	count := func(query string) (n int) {
		t.Helper()
		if err := s.db.Get(&n, query); err != nil {
			t.Fatal(err)
		}
		return
	}
	mark := func(body string, want int) { t.Helper(); s.do("POST", "/api/v1/stocktake/mark", body, "", want) }
	missing := func() (got struct {
		Items []struct {
			Name   string `json:"name"`
			Since  string `json:"missing_since"`
			Crumbs []struct {
				Name string `json:"name"`
			} `json:"container_breadcrumb"`
		} `json:"items"`
		Containers []struct {
			Name string `json:"name"`
		} `json:"containers"`
	}) {
		t.Helper()
		if err := json.Unmarshal(s.do("GET", "/api/v1/stocktake/missing", "", "", 200), &got); err != nil {
			t.Fatal(err)
		}
		return
	}

	if len(missing().Items) != 0 {
		t.Fatal("a client could create an item as missing")
	}
	mark(`{"status":"missing"}`, 400)
	mark(`{"status":"lost","item_ids":[1]}`, 400)
	mark(`{"status":"missing","item_ids":[1],"move_to":1}`, 400)
	mark(`{"status":"missing","item_ids":[1,99]}`, 404)
	mark(`{"status":"found","item_ids":[1],"move_to":99}`, 400)
	mark(`{"status":"found","container_ids":[2],"move_to":1}`, 400) // a room
	mark(`{"status":"found","container_ids":[3],"move_to":3}`, 400) // into itself
	if len(missing().Items) != 0 {
		t.Fatal("a rejected request changed records")
	}

	mark(`{"status":"missing","item_ids":[1,2],"container_ids":[3]}`, 200)
	got := missing()
	if len(got.Items) != 2 || len(got.Containers) != 1 || got.Items[0].Since == "" || len(got.Items[0].Crumbs) != 2 {
		t.Fatalf("missing = %+v", got)
	}

	// Found where they were recorded.
	mark(`{"status":"found","item_ids":[2]}`, 200)
	// Found somewhere else.
	mark(`{"status":"found","container_ids":[3],"move_to":1}`, 200)
	if count(`SELECT COUNT(*) FROM containers WHERE id = 3 AND parent_id = 1 AND missing_since IS NULL`) != 1 {
		t.Fatal("box not moved and found")
	}
	mark(`{"status":"found","item_ids":[2],"move_to":1}`, 200)
	if count(`SELECT COUNT(*) FROM items WHERE id = 2 AND container_id = 1`) != 1 || count(`SELECT COUNT(*) FROM item_movements`) != 1 {
		t.Fatal("item move not applied or not recorded")
	}

	// Moving a missing item by any other route finds it too.
	s.do("PUT", "/api/v1/items/1", `{"name":"power drill"}`, "", 200)
	if len(missing().Items) != 1 {
		t.Fatal("an edit that moves nothing cleared the flag")
	}
	s.do("POST", "/api/v1/items/1/move", `{"to_container_id":1}`, "", 200)
	if len(missing().Items) != 0 {
		t.Fatal("moving an item did not clear the flag")
	}

	var found []struct {
		Name string `json:"name"`
	}
	json.Unmarshal(s.do("GET", "/api/v1/stocktake/lookup?code=abc", "", "", 200), &found)
	if len(found) != 1 || found[0].Name != "power drill" {
		t.Fatalf("lookup = %+v", found)
	}
	s.do("GET", "/api/v1/stocktake/lookup", "", "", 400)
}
