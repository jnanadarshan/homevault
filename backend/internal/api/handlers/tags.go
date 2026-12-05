package handlers

import (
	"net/http"
	"strconv"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"

	"github.com/jnanadarshan/homevault/backend/internal/models"
)

type TagHandler struct {
	db *sqlx.DB
}

func NewTagHandler(db *sqlx.DB) *TagHandler {
	return &TagHandler{db: db}
}

func (h *TagHandler) List(c echo.Context) error {
	var tags []models.Tag
	if err := h.db.Select(&tags, `SELECT * FROM tags ORDER BY name`); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if tags == nil {
		tags = []models.Tag{}
	}
	return c.JSON(http.StatusOK, tags)
}

func (h *TagHandler) Create(c echo.Context) error {
	var tag models.Tag
	if err := c.Bind(&tag); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	if tag.Name == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "name is required")
	}
	if tag.Color == "" {
		tag.Color = "#6366f1"
	}

	result, err := h.db.Exec(`INSERT INTO tags (name, color) VALUES (?, ?)`, tag.Name, tag.Color)
	if err != nil {
		return echo.NewHTTPError(http.StatusConflict, "tag already exists")
	}

	id, _ := result.LastInsertId()
	tag.ID = id

	return c.JSON(http.StatusCreated, tag)
}

func (h *TagHandler) Delete(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	_, err = h.db.Exec(`DELETE FROM tags WHERE id = ?`, id)
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	return c.NoContent(http.StatusNoContent)
}
