package api

import (
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"
)

const (
	// Backups restored through the browser; see the restore handler.
	maxRestoreBody = 520 << 20
	// The largest upload is a 20 MB photo or document plus the form around it.
	maxUploadBody = 25 << 20
	// The largest JSON body is a batch of 500 offline changes.
	maxJSONBody = 8 << 20
)

func bodyLimitFor(r *http.Request) int64 {
	switch {
	case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/backups/restore"):
		return maxRestoreBody
	case isUpload(r):
		return maxUploadBody
	}
	return maxJSONBody
}

// BodyLimit bounds how much of a request body is ever read.
func BodyLimit() echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			r := c.Request()
			limit := bodyLimitFor(r)
			if r.ContentLength > limit {
				return echo.NewHTTPError(http.StatusRequestEntityTooLarge, "request too large")
			}
			if r.Body != nil {
				r.Body = http.MaxBytesReader(c.Response(), r.Body, limit)
			}
			return next(c)
		}
	}
}
