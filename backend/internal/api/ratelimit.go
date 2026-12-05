package api

import (
	"math"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
	"golang.org/x/time/rate"
)

const (
	// Bursts are sized for normal use: a page of thumbnails and API calls, or
	// a batch of photos added in one go.
	requestBurst = 200
	uploadBurst  = 60
)

// ClientIP returns the address to rate limit by. The Next.js proxy connects
// over loopback and passes the caller on in X-Forwarded-For, whose last entry
// is the one added closest to us. The header is ignored from any other peer.
func ClientIP(r *http.Request) string {
	peer, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		peer = r.RemoteAddr
	}
	if ip := net.ParseIP(peer); ip != nil && ip.IsLoopback() {
		forwarded := strings.Split(strings.Join(r.Header.Values(echo.HeaderXForwardedFor), ","), ",")
		if last := net.ParseIP(strings.TrimSpace(forwarded[len(forwarded)-1])); last != nil {
			return last.String()
		}
	}
	return peer
}

// isUpload reports whether a request makes the server receive or fetch a file.
func isUpload(r *http.Request) bool {
	if r.Method != http.MethodPost {
		return false
	}
	p := r.URL.Path
	return strings.Contains(p, "/images/") || strings.HasSuffix(p, "/map") || strings.HasSuffix(p, "/attachments") || strings.HasSuffix(p, "/backups/restore")
}

// RateLimit limits each client address to a general request rate and a much
// lower upload rate. A rate of 0 disables that limit.
func RateLimit(perSecond, uploadsPerSecond float64) echo.MiddlewareFunc {
	limiter := func(perSecond float64, burst int, applies func(*http.Request) bool) echo.MiddlewareFunc {
		if perSecond <= 0 {
			return func(next echo.HandlerFunc) echo.HandlerFunc { return next }
		}
		return middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
			Skipper: func(c echo.Context) bool { return !applies(c.Request()) },
			Store: middleware.NewRateLimiterMemoryStoreWithConfig(middleware.RateLimiterMemoryStoreConfig{
				Rate:      rate.Limit(perSecond),
				Burst:     max(burst, int(math.Ceil(perSecond))),
				ExpiresIn: 5 * time.Minute,
			}),
			DenyHandler: func(c echo.Context, _ string, _ error) error {
				c.Response().Header().Set("Retry-After", "1")
				return echo.NewHTTPError(http.StatusTooManyRequests, "too many requests, slow down")
			},
		})
	}
	general := limiter(perSecond, requestBurst, func(r *http.Request) bool {
		return !strings.HasSuffix(r.URL.Path, "/health")
	})
	uploads := limiter(uploadsPerSecond, uploadBurst, isUpload)
	return func(next echo.HandlerFunc) echo.HandlerFunc { return general(uploads(next)) }
}
