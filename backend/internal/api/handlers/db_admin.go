package handlers

import (
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"
)

// validColumnName matches SQL identifiers we allow to be interpolated into
// a query (table/column names can't be parameterized with placeholders).
var validColumnName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

type DBAdminHandler struct {
	db *sqlx.DB
}

func NewDBAdminHandler(db *sqlx.DB) *DBAdminHandler {
	return &DBAdminHandler{db: db}
}

// AllowedTables defines which tables are exposed to the UI
var AllowedTables = map[string]bool{
	"floors":         true,
	"containers":     true,
	"items":          true,
	"tags":           true,
	"item_tags":      true,
	"images":         true,
	"item_movements": true,
	"segments":       true,
}

func (h *DBAdminHandler) ListTables(c echo.Context) error {
	var tables []string
	err := h.db.Select(&tables, `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'fts_%' ORDER BY name;`)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	// Filter to allowed tables
	var filtered []string
	for _, t := range tables {
		if AllowedTables[t] {
			filtered = append(filtered, t)
		}
	}
	return c.JSON(http.StatusOK, filtered)
}

type ColumnInfo struct {
	Cid        int     `db:"cid" json:"cid"`
	Name       string  `db:"name" json:"name"`
	Type       string  `db:"type" json:"type"`
	NotNull    bool    `db:"notnull" json:"notnull"`
	DefaultVal *string `db:"dflt_value" json:"dflt_value"`
	Pk         int     `db:"pk" json:"pk"`
}

type TableDataResponse struct {
	Columns []ColumnInfo             `json:"columns"`
	Rows    []map[string]interface{} `json:"rows"`
}

func (h *DBAdminHandler) GetTableData(c echo.Context) error {
	tableName := c.Param("name")
	if !AllowedTables[tableName] {
		return echo.NewHTTPError(http.StatusForbidden, "Access to this table is forbidden")
	}

	// Get Schema
	var columns []ColumnInfo
	err := h.db.Select(&columns, fmt.Sprintf("PRAGMA table_info(%s)", tableName))
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	// Get Data
	rows, err := h.db.Queryx(fmt.Sprintf("SELECT * FROM %s LIMIT 1000", tableName))
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	defer rows.Close()

	var result []map[string]interface{}
	for rows.Next() {
		row := make(map[string]interface{})
		err = rows.MapScan(row)
		if err != nil {
			return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
		}

		// Convert values to JSON-friendly types
		for k, v := range row {
			if v == nil {
				continue
			}
			if b, ok := v.([]byte); ok {
				row[k] = string(b)
			}
			if t, ok := v.(time.Time); ok {
				row[k] = t.Format(time.RFC3339)
			}
		}

		result = append(result, row)
	}

	if result == nil {
		result = []map[string]interface{}{}
	}

	return c.JSON(http.StatusOK, TableDataResponse{
		Columns: columns,
		Rows:    result,
	})
}

func (h *DBAdminHandler) UpdateTableRow(c echo.Context) error {
	tableName := c.Param("name")
	id := c.Param("id")

	if !AllowedTables[tableName] {
		return echo.NewHTTPError(http.StatusForbidden, "Access to this table is forbidden")
	}

	var updates map[string]interface{}
	if err := c.Bind(&updates); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}

	if len(updates) == 0 {
		return c.JSON(http.StatusOK, map[string]string{"status": "no changes"})
	}

	// Remove ID from updates if it was passed by mistake
	delete(updates, "id")

	// File paths are written by the server only.
	for k := range updates {
		if k := strings.ToLower(k); k == "id" || k == "filename" || k == "map_image" {
			return echo.NewHTTPError(http.StatusForbidden, "this column cannot be edited")
		}
	}

	setClauses := []string{}
	args := []interface{}{}
	for k, v := range updates {
		// Column names can't be parameterized, so require they match a strict
		// allowlist pattern (alphanumeric + underscore only) before interpolating.
		if !validColumnName.MatchString(k) {
			return echo.NewHTTPError(http.StatusBadRequest, "Invalid column name")
		}
		setClauses = append(setClauses, fmt.Sprintf("%s = ?", k))
		args = append(args, v)
	}

	args = append(args, id) // for WHERE id = ?

	query := fmt.Sprintf("UPDATE %s SET %s WHERE id = ?", tableName, strings.Join(setClauses, ", "))

	_, err := h.db.Exec(query, args...)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	return c.JSON(http.StatusOK, map[string]string{"status": "success"})
}
