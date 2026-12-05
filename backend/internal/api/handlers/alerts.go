package handlers

import (
	"net/http"
	"strconv"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"
)

const (
	defaultAlertDays = 30
	maxAlertDays     = 365
	// lapsedAlertDays is how long a date that has passed keeps being mentioned.
	lapsedAlertDays = 30
	maxAlerts       = 200
)

type alert struct {
	ItemID        int64   `json:"item_id" db:"item_id"`
	Name          string  `json:"name" db:"name"`
	Type          string  `json:"type" db:"type"` // warranty | expiry
	Date          string  `json:"date" db:"date"`
	DaysLeft      int     `json:"days_left" db:"days_left"` // negative once passed
	ContainerName *string `json:"container_name,omitempty" db:"container_name"`
}

type AlertHandler struct{ db *sqlx.DB }

func NewAlertHandler(db *sqlx.DB) *AlertHandler { return &AlertHandler{db: db} }

// List returns warranties and expiry dates that end within the next days, or
// ended in the last month, soonest first. GET /alerts?days=30
func (h *AlertHandler) List(c echo.Context) error {
	days := defaultAlertDays
	if v := c.QueryParam("days"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > maxAlertDays {
			return echo.NewHTTPError(http.StatusBadRequest, "days must be between 1 and 365")
		}
		days = n
	}
	// date() is NULL for text that is not a date, which the range then skips.
	alerts := []alert{}
	if err := h.db.Select(&alerts, `
		SELECT d.item_id, d.name, d.type, d.date,
			CAST(julianday(d.date) - julianday(date('now', 'localtime')) AS INTEGER) AS days_left,
			c.name AS container_name
		FROM (
			SELECT id AS item_id, name, container_id, 'warranty' AS type, date(substr(warranty_expiry, 1, 10)) AS date
			FROM items WHERE archived = 0
			UNION ALL
			SELECT id, name, container_id, 'expiry', date(substr(expiry_date, 1, 10))
			FROM items WHERE archived = 0
		) d
		LEFT JOIN containers c ON c.id = d.container_id
		WHERE d.date BETWEEN date('now', 'localtime', ?) AND date('now', 'localtime', ?)
		ORDER BY d.date, d.name LIMIT ?`,
		"-"+strconv.Itoa(lapsedAlertDays)+" days", "+"+strconv.Itoa(days)+" days", maxAlerts); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, alerts)
}
