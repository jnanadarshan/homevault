package api

import (
	"encoding/json"
	"strconv"
	"testing"
)

func TestFloorMapPins(t *testing.T) {
	s := newTestServer(t)
	create := func(path, body string) string {
		var out struct {
			ID int `json:"id"`
		}
		json.Unmarshal(s.do("POST", path, body, "", 201), &out)
		return strconv.Itoa(out.ID)
	}
	ground := create("/api/v1/floors", `{"name":"Ground","level":0}`)
	upper := create("/api/v1/floors", `{"name":"Upper","level":1}`)
	room := create("/api/v1/containers", `{"name":"Kitchen","type":"room","floor_id":`+ground+`}`)

	pinned := func() bool {
		var out struct {
			X *float64 `json:"map_x"`
		}
		json.Unmarshal(s.do("GET", "/api/v1/containers/"+room, "", "", 200), &out)
		return out.X != nil
	}
	pin := func() { s.do("PUT", "/api/v1/containers/"+room, `{"map_x":10,"map_y":20}`, "", 200) }

	pin()
	s.do("PUT", "/api/v1/containers/"+room, `{"name":"Pantry"}`, "", 200)
	if !pinned() {
		t.Fatal("renaming dropped the pin")
	}
	s.do("PUT", "/api/v1/containers/"+room, `{"floor_id":`+upper+`}`, "", 200)
	if pinned() {
		t.Fatal("pin followed the container to another floor")
	}

	pin()
	s.do("DELETE", "/api/v1/floors/"+upper+"/map", "", "", 204)
	if pinned() {
		t.Fatal("removing the map kept its pins")
	}
	s.do("DELETE", "/api/v1/floors/999/map", "", "", 404)
	s.do("PUT", "/api/v1/floors/999", `{"name":"x"}`, "", 404)
	s.do("PUT", "/api/v1/floors/"+ground, `{"name":" "}`, "", 400)
}
