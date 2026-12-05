package handlers

import (
	"net/http"
	"slices"
	"strings"

	"github.com/labstack/echo/v4"
)

// Roles, from most to least privileged:
//
//	admin   everything, including users, backups, API keys, updates and the database
//	editor  adds, changes and deletes inventory, except that floors and rooms
//	        can be changed but not added or deleted
//	viewer  reads the inventory
//
// Roles only apply to signed-in users. With login off everything is allowed,
// and external apps are limited by their API key's scope instead.
const (
	RoleAdmin  = "admin"
	RoleEditor = "editor"
	RoleViewer = "viewer"

	// RoleKey is the echo context key holding the signed-in user's role.
	RoleKey = "role"
)

func validRole(role string) bool {
	return role == RoleAdmin || role == RoleEditor || role == RoleViewer
}

var (
	adminOnlyAreas = []string{"backups", "api-keys", "db", "seed-data", "users", "updates"}
	editorAreas    = []string{"items", "containers", "segments", "tags", "categories", "images", "attachments", "sync", "trash", "stocktake"}
)

// roleAllows decides by route whether a role may make a request. Anything not
// listed for a role is refused. Rules that depend on the record, such as which
// containers are rooms, are applied by the handlers.
func roleAllows(role, method, route string) bool {
	if role == RoleAdmin {
		return true
	}
	// The static file routes sit outside /api/v1 and are reads.
	rel, isAPI := strings.CutPrefix(route, "/api/v1/")
	area, rest, _ := strings.Cut(rel, "/")
	if isAPI && slices.Contains(adminOnlyAreas, area) {
		return false
	}
	if isReadMethod(method) {
		return true
	}
	if role != RoleEditor || !isAPI {
		return false
	}
	if area == "floors" {
		// Changing a floor and its map is editing; POST /floors and DELETE are not.
		return (method == http.MethodPut && rest == ":id") || ((method == http.MethodPost || method == http.MethodDelete) && rest == ":id/map")
	}
	return slices.Contains(editorAreas, area)
}

// restricted reports whether the request comes from a signed-in non-admin.
func restricted(c echo.Context) bool {
	role, ok := c.Get(RoleKey).(string)
	return ok && role != RoleAdmin
}

func isRoom(containerType string) bool {
	return strings.EqualFold(strings.TrimSpace(containerType), "room")
}

func errFloorsAndRooms() error {
	return echo.NewHTTPError(http.StatusForbidden, "only an admin can add or delete floors and rooms")
}
