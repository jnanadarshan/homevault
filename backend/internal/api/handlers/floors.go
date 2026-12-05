package handlers

import (
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/models"
)

type FloorHandler struct {
	db       *sqlx.DB
	mapsPath string
}

func NewFloorHandler(db *sqlx.DB, mapsPath string) *FloorHandler {
	return &FloorHandler{db: db, mapsPath: mapsPath}
}

func (h *FloorHandler) List(c echo.Context) error {
	var floors []models.Floor
	if err := h.db.Select(&floors, `SELECT * FROM floors ORDER BY level`); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if floors == nil {
		floors = []models.Floor{}
	}
	return c.JSON(http.StatusOK, floors)
}

func (h *FloorHandler) Get(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	var floor models.Floor
	if err := h.db.Get(&floor, `SELECT * FROM floors WHERE id = ?`, id); err != nil {
		return echo.NewHTTPError(http.StatusNotFound, "floor not found")
	}

	return c.JSON(http.StatusOK, floor)
}

func (h *FloorHandler) Create(c echo.Context) error {
	var floor models.Floor
	if err := c.Bind(&floor); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	if floor.Name == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "name is required")
	}

	now := time.Now()
	result, err := h.db.Exec(`INSERT INTO floors (name, level, created_at) VALUES (?, ?, ?)`,
		floor.Name, floor.Level, now)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	id, _ := result.LastInsertId()
	floor.ID = id
	floor.CreatedAt = now

	return c.JSON(http.StatusCreated, floor)
}

func (h *FloorHandler) Update(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	var floor models.Floor
	if err := c.Bind(&floor); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}

	if strings.TrimSpace(floor.Name) == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "name is required")
	}

	result, err := h.db.Exec(`UPDATE floors SET name = ?, level = ? WHERE id = ?`,
		floor.Name, floor.Level, id)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if n, _ := result.RowsAffected(); n == 0 {
		return echo.NewHTTPError(http.StatusNotFound, "floor not found")
	}

	if err := h.db.Get(&floor, `SELECT * FROM floors WHERE id = ?`, id); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, floor)
}

func (h *FloorHandler) Delete(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	tx, err := h.db.Beginx()
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	defer tx.Rollback()

	var inUse int
	if err := tx.Get(&inUse, `SELECT COUNT(*) FROM containers WHERE floor_id = ? AND archived = 0`, id); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if inUse > 0 {
		return echo.NewHTTPError(http.StatusConflict,
			fmt.Sprintf("floor is still used by %d container(s); move them to another floor or delete them first", inUse))
	}

	// Archived containers are invisible to the user, so they must not block the delete.
	if _, err := tx.Exec(`UPDATE containers SET floor_id = NULL, updated_at = ? WHERE floor_id = ?`, time.Now(), id); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if _, err := tx.Exec(`DELETE FROM floors WHERE id = ?`, id); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if err := tx.Commit(); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	return c.NoContent(http.StatusNoContent)
}

// RemoveMap detaches the floor plan and clears the pins placed on it. The file
// stays on disk so the change history still points at something.
func (h *FloorHandler) RemoveMap(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	tx, err := h.db.Beginx()
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	defer tx.Rollback()

	result, err := tx.Exec(`UPDATE floors SET map_image = NULL WHERE id = ?`, id)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if n, _ := result.RowsAffected(); n == 0 {
		return echo.NewHTTPError(http.StatusNotFound, "floor not found")
	}
	if _, err := tx.Exec(`UPDATE containers SET map_x = NULL, map_y = NULL, updated_at = ?
		WHERE floor_id = ? AND (map_x IS NOT NULL OR map_y IS NOT NULL)`, time.Now(), id); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if err := tx.Commit(); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	return c.NoContent(http.StatusNoContent)
}

func (h *FloorHandler) GetContainers(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	var containers []models.Container
	logQueryError(h.db.Select(&containers, `SELECT c.*,
		(SELECT COUNT(*) FROM items WHERE container_id = c.id AND archived = 0) as item_count
		FROM containers c WHERE c.floor_id = ? AND c.archived = 0 ORDER BY c.name`, id))
	if containers == nil {
		containers = []models.Container{}
	}

	return c.JSON(http.StatusOK, containers)
}

func (h *FloorHandler) UploadMap(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	file, err := c.FormFile("image")
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "image file required")
	}

	// Validate file size (max 10MB)
	if file.Size > 10*1024*1024 {
		return echo.NewHTTPError(http.StatusBadRequest, "file too large, max 10MB")
	}

	src, err := file.Open()
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to open file")
	}
	defer src.Close()

	data, err := io.ReadAll(src)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to read file")
	}
	// The extension comes from the content: a map is served from this origin,
	// so nothing but a picture may be stored.
	ext, err := checkImage(data)
	if err != nil {
		return err
	}
	if ext == ".heic" {
		return echo.NewHTTPError(http.StatusBadRequest, "floor plans must be JPEG, PNG, GIF or WebP")
	}

	if err := os.MkdirAll(h.mapsPath, 0755); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to create directory")
	}
	filename := "floor_" + strconv.FormatInt(id, 10) + "_" + strconv.FormatInt(time.Now().UnixNano(), 10) + ext
	if err := os.WriteFile(filepath.Join(h.mapsPath, filename), data, 0o644); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to save file")
	}

	// Update the database
	relativePath := filepath.Join("maps/floors", filename)
	_, err = h.db.Exec(`UPDATE floors SET map_image = ? WHERE id = ?`, relativePath, id)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	return c.JSON(http.StatusOK, map[string]string{"map_image": relativePath})
}
