package handlers

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"
	"github.com/rs/zerolog/log"
)

const (
	apiKeyPrefix = "hv_"
	// apiKeyShown is how much of a key is kept in clear text to identify it.
	apiKeyShown = 10

	scopeRead  = "read"
	scopeWrite = "write"
)

// APIKey describes a key without revealing it.
type APIKey struct {
	ID         int64   `json:"id" db:"id"`
	Name       string  `json:"name" db:"name"`
	Prefix     string  `json:"prefix" db:"prefix"`
	Scope      string  `json:"scope" db:"scope"`
	CreatedAt  string  `json:"created_at" db:"created_at"`
	ExpiresAt  *string `json:"expires_at,omitempty" db:"expires_at"`
	LastUsedAt *string `json:"last_used_at,omitempty" db:"last_used_at"`
}

type APIKeyHandler struct {
	db *sqlx.DB
}

func NewAPIKeyHandler(db *sqlx.DB) *APIKeyHandler {
	return &APIKeyHandler{db: db}
}

func hashAPIKey(key string) string {
	sum := sha256.Sum256([]byte(key))
	return hex.EncodeToString(sum[:])
}

// List returns all keys, newest first. GET /api/v1/api-keys
func (h *APIKeyHandler) List(c echo.Context) error {
	keys := []APIKey{}
	if err := h.db.Select(&keys, `SELECT k.id, k.name, k.prefix, k.scope, k.created_at, k.expires_at, u.last_used_at
		FROM api_keys k LEFT JOIN api_key_usage u ON u.key_id = k.id ORDER BY k.id DESC`); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, keys)
}

// Create issues a new key. The key itself is returned only here.
// POST /api/v1/api-keys
func (h *APIKeyHandler) Create(c echo.Context) error {
	var req struct {
		Name          string `json:"name"`
		Scope         string `json:"scope"`
		ExpiresInDays int    `json:"expires_in_days"`
	}
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || len(req.Name) > 100 {
		return echo.NewHTTPError(http.StatusBadRequest, "name is required (max 100 characters)")
	}
	if req.Scope == "" {
		req.Scope = scopeRead
	}
	if req.Scope != scopeRead && req.Scope != scopeWrite {
		return echo.NewHTTPError(http.StatusBadRequest, "scope must be 'read' or 'write'")
	}
	if req.ExpiresInDays < 0 || req.ExpiresInDays > 3650 {
		return echo.NewHTTPError(http.StatusBadRequest, "expires_in_days must be between 0 (never) and 3650")
	}

	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to generate key")
	}
	key := apiKeyPrefix + base64.RawURLEncoding.EncodeToString(secret)

	now := time.Now().UTC()
	created := APIKey{Name: req.Name, Prefix: key[:apiKeyShown], Scope: req.Scope, CreatedAt: now.Format(time.RFC3339)}
	if req.ExpiresInDays > 0 {
		expires := now.AddDate(0, 0, req.ExpiresInDays).Format(time.RFC3339)
		created.ExpiresAt = &expires
	}

	result, err := h.db.Exec(`INSERT INTO api_keys (name, prefix, key_hash, scope, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)`,
		created.Name, created.Prefix, hashAPIKey(key), created.Scope, created.CreatedAt, created.ExpiresAt)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	created.ID, _ = result.LastInsertId()

	c.Response().Header().Set("Cache-Control", "no-store")
	return c.JSON(http.StatusCreated, struct {
		APIKey
		Key string `json:"key"`
	}{created, key})
}

// Delete revokes a key immediately. DELETE /api/v1/api-keys/:id
func (h *APIKeyHandler) Delete(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}
	result, err := h.db.Exec(`DELETE FROM api_keys WHERE id = ?`, id)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if n, _ := result.RowsAffected(); n == 0 {
		return echo.NewHTTPError(http.StatusNotFound, "API key not found")
	}
	return c.NoContent(http.StatusNoContent)
}

// Require is middleware that admits only requests carrying a valid API key, in
// either "X-API-Key" or "Authorization: Bearer". Read keys are limited to GET
// and HEAD.
func (h *APIKeyHandler) Require(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		key := c.Request().Header.Get("X-API-Key")
		if key == "" {
			if scheme, token, ok := strings.Cut(c.Request().Header.Get("Authorization"), " "); ok && strings.EqualFold(scheme, "Bearer") {
				key = strings.TrimSpace(token)
			}
		}
		if key == "" {
			return echo.NewHTTPError(http.StatusUnauthorized, "API key required")
		}

		var found APIKey
		if err := h.db.Get(&found, `SELECT id, name, prefix, scope, created_at, expires_at FROM api_keys WHERE key_hash = ?`, hashAPIKey(key)); err != nil {
			return echo.NewHTTPError(http.StatusUnauthorized, "invalid API key")
		}
		now := time.Now().UTC()
		if found.ExpiresAt != nil {
			if expires, err := time.Parse(time.RFC3339, *found.ExpiresAt); err != nil || !now.Before(expires) {
				return echo.NewHTTPError(http.StatusUnauthorized, "API key has expired")
			}
		}
		method := c.Request().Method
		if found.Scope != scopeWrite && method != http.MethodGet && method != http.MethodHead {
			return echo.NewHTTPError(http.StatusForbidden, "this API key is read-only")
		}

		// Recorded at most once a minute to avoid a disk write per request.
		if _, err := h.db.Exec(`INSERT INTO api_key_usage (key_id, last_used_at) VALUES (?, ?)
			ON CONFLICT(key_id) DO UPDATE SET last_used_at = excluded.last_used_at
			WHERE api_key_usage.last_used_at < ?`,
			found.ID, now.Format(time.RFC3339), now.Add(-time.Minute).Format(time.RFC3339)); err != nil {
			log.Warn().Err(err).Msg("failed to record API key usage")
		}

		c.Set(ActorKey, "API key: "+found.Name)
		return next(c)
	}
}
