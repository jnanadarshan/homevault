package handlers

import (
	"net/http"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"
)

type CategoryHandler struct {
	db *sqlx.DB
}

func NewCategoryHandler(db *sqlx.DB) *CategoryHandler {
	return &CategoryHandler{db: db}
}

type RenameCategoryRequest struct {
	OldName  string `json:"old_name"`
	NewName  string `json:"new_name"`
	IsSub    bool   `json:"is_sub"`
	Category string `json:"category"` // parent category, required when is_sub=true
}

type MergeCategoryRequest struct {
	From     string `json:"from"`
	To       string `json:"to"`
	IsSub    bool   `json:"is_sub"`
	Category string `json:"category"` // parent category, required when is_sub=true
}

// Rename renames a category or sub-category across all items.
// PUT /api/v1/categories/rename
func (h *CategoryHandler) Rename(c echo.Context) error {
	var req RenameCategoryRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	if req.OldName == "" || req.NewName == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "old_name and new_name are required")
	}
	if req.OldName == req.NewName {
		return c.JSON(http.StatusOK, map[string]string{"status": "no change"})
	}

	now := time.Now()
	var err error
	if req.IsSub {
		if req.Category != "" {
			_, err = h.db.Exec(
				`UPDATE items SET sub_category = ?, updated_at = ? WHERE sub_category = ? AND category = ?`,
				req.NewName, now, req.OldName, req.Category,
			)
		} else {
			_, err = h.db.Exec(
				`UPDATE items SET sub_category = ?, updated_at = ? WHERE sub_category = ?`,
				req.NewName, now, req.OldName,
			)
		}
	} else {
		_, err = h.db.Exec(
			`UPDATE items SET category = ?, updated_at = ? WHERE category = ?`,
			req.NewName, now, req.OldName,
		)
	}

	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, map[string]string{"status": "renamed"})
}

// Merge merges one category/sub-category into another across all items.
// POST /api/v1/categories/merge
func (h *CategoryHandler) Merge(c echo.Context) error {
	var req MergeCategoryRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	if req.From == "" || req.To == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "from and to are required")
	}
	if req.From == req.To {
		return c.JSON(http.StatusOK, map[string]string{"status": "no change"})
	}

	now := time.Now()
	var err error
	if req.IsSub {
		if req.Category != "" {
			_, err = h.db.Exec(
				`UPDATE items SET sub_category = ?, updated_at = ? WHERE sub_category = ? AND category = ?`,
				req.To, now, req.From, req.Category,
			)
		} else {
			_, err = h.db.Exec(
				`UPDATE items SET sub_category = ?, updated_at = ? WHERE sub_category = ?`,
				req.To, now, req.From,
			)
		}
	} else {
		_, err = h.db.Exec(
			`UPDATE items SET category = ?, updated_at = ? WHERE category = ?`,
			req.To, now, req.From,
		)
	}

	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, map[string]string{"status": "merged"})
}

// ---------- Categories Meta CRUD ----------

type CategoryMetaRow struct {
	Name        string  `json:"name" db:"name"`
	Icon        *string `json:"icon,omitempty" db:"icon"`
	Description *string `json:"description,omitempty" db:"description"`
	SortOrder   int     `json:"sort_order" db:"sort_order"`
	CreatedAt   string  `json:"created_at" db:"created_at"`
	UpdatedAt   string  `json:"updated_at" db:"updated_at"`
}

// ListMeta returns all category meta rows.
// GET /api/v1/categories/meta
func (h *CategoryHandler) ListMeta(c echo.Context) error {
	var rows []CategoryMetaRow
	if err := h.db.Select(&rows, `SELECT name, icon, description, sort_order, created_at, updated_at FROM categories_meta ORDER BY sort_order, name`); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if rows == nil {
		rows = []CategoryMetaRow{}
	}
	return c.JSON(http.StatusOK, rows)
}

type UpsertCategoryMetaRequest struct {
	Name        string  `json:"name"`
	Icon        *string `json:"icon"`
	Description *string `json:"description"`
	SortOrder   *int    `json:"sort_order"`
}

// UpsertMeta creates or updates a category meta row.
// PUT /api/v1/categories/meta
func (h *CategoryHandler) UpsertMeta(c echo.Context) error {
	var req UpsertCategoryMetaRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	if req.Name == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "name is required")
	}

	now := time.Now()
	sortOrder := 0
	if req.SortOrder != nil {
		sortOrder = *req.SortOrder
	}

	_, err := h.db.Exec(
		`INSERT INTO categories_meta (name, icon, description, sort_order, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?)
		 ON CONFLICT(name) DO UPDATE SET icon=excluded.icon, description=excluded.description,
		 sort_order=excluded.sort_order, updated_at=excluded.updated_at`,
		req.Name, req.Icon, req.Description, sortOrder, now, now,
	)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, map[string]string{"status": "ok"})
}

// DeleteMeta removes a category meta row.
// DELETE /api/v1/categories/meta/:name
func (h *CategoryHandler) DeleteMeta(c echo.Context) error {
	name := c.Param("name")
	if name == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "name is required")
	}
	_, err := h.db.Exec(`DELETE FROM categories_meta WHERE name = ?`, name)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.NoContent(http.StatusNoContent)
}
