package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"
	"github.com/rs/zerolog/log"
)

// Update checks ask GitHub for the newest published release and compare it
// with the running version. Nothing is downloaded or installed, and the request
// carries nothing about this installation.

const (
	releasesPage   = "https://github.com/jnanadarshan/homevault/releases"
	latestReleases = "https://api.github.com/repos/jnanadarshan/homevault/releases/latest"

	updateSetting = "update_check" // "off" turns checks off; anything else is on

	updateFirstDelay = 30 * time.Second
	updateInterval   = 24 * time.Hour
	// updateMinGap keeps "check now" from using up GitHub's request limit.
	updateMinGap = time.Minute
)

// UpdateOptions configure update checks. Without a release version in Current
// nothing is ever requested.
type UpdateOptions struct {
	// Current is the running version, such as "1.0.0".
	Current string
	// Disabled turns checks off whatever the saved setting says.
	Disabled bool
	// URL overrides where the latest release is read from.
	URL string
}

type release struct {
	version     string
	url         string
	publishedAt string
}

// UpdateStatus is what the web app shows.
type UpdateStatus struct {
	Enabled bool `json:"enabled"`
	// Locked means the environment turned checks off.
	Locked bool `json:"locked"`
	// Supported is false for builds without a release version.
	Supported       bool   `json:"supported"`
	CurrentVersion  string `json:"current_version"`
	LatestVersion   string `json:"latest_version,omitempty"`
	UpdateAvailable bool   `json:"update_available"`
	ReleaseURL      string `json:"release_url,omitempty"`
	PublishedAt     string `json:"published_at,omitempty"`
	CheckedAt       string `json:"checked_at,omitempty"`
	// Error says why the last check failed; earlier results are kept.
	Error string `json:"error,omitempty"`
}

type UpdateHandler struct {
	db     *sqlx.DB
	opts   UpdateOptions
	client *http.Client

	ctx    context.Context
	cancel context.CancelFunc
	done   sync.WaitGroup

	checking sync.Mutex // held during a request, so only one runs at a time

	mu        sync.Mutex // guards what follows
	latest    release
	checkedAt time.Time
	lastError string
}

func NewUpdateHandler(db *sqlx.DB, opts UpdateOptions) *UpdateHandler {
	if opts.URL == "" {
		opts.URL = latestReleases
	}
	opts.Current = strings.TrimPrefix(strings.TrimSpace(opts.Current), "v")
	h := &UpdateHandler{db: db, opts: opts, client: &http.Client{Timeout: 10 * time.Second}}
	h.ctx, h.cancel = context.WithCancel(context.Background())
	if h.supported() && !opts.Disabled {
		h.done.Add(1)
		go h.schedule()
	}
	return h
}

// Stop ends the background checks.
func (h *UpdateHandler) Stop() {
	h.cancel()
	h.done.Wait()
}

func (h *UpdateHandler) schedule() {
	defer h.done.Done()
	timer := time.NewTimer(updateFirstDelay)
	defer timer.Stop()
	for {
		select {
		case <-h.ctx.Done():
			return
		case <-timer.C:
		}
		if h.enabled() {
			h.check(h.ctx)
		}
		timer.Reset(updateInterval)
	}
}

func (h *UpdateHandler) supported() bool {
	v, ok := parseVersion(h.opts.Current)
	return ok && v != [3]int{}
}

func (h *UpdateHandler) enabled() bool {
	if h.opts.Disabled {
		return false
	}
	var value string
	err := h.db.Get(&value, `SELECT value FROM settings WHERE key = ?`, updateSetting)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		// When the choice cannot be read, make no request.
		log.Warn().Err(err).Msg("update check: cannot read the setting")
		return false
	}
	return value != "off"
}

// check asks for the latest release, unless that was done a moment ago.
func (h *UpdateHandler) check(ctx context.Context) {
	if !h.supported() {
		return
	}
	h.checking.Lock()
	defer h.checking.Unlock()

	h.mu.Lock()
	recent := !h.checkedAt.IsZero() && time.Since(h.checkedAt) < updateMinGap
	h.mu.Unlock()
	if recent {
		return
	}

	found, err := h.fetch(ctx)

	h.mu.Lock()
	defer h.mu.Unlock()
	h.checkedAt = time.Now()
	if err != nil {
		// Being offline is normal for a home server, so this stays quiet.
		log.Debug().Err(err).Msg("update check failed")
		h.lastError = err.Error()
		return
	}
	h.latest, h.lastError = found, ""
}

// fetch reads the latest release. No release yet gives an empty result.
func (h *UpdateHandler) fetch(ctx context.Context) (release, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, h.opts.URL, nil)
	if err != nil {
		return release{}, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "HomeVault")

	res, err := h.client.Do(req)
	if err != nil {
		return release{}, errors.New("could not reach GitHub")
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case http.StatusOK:
	case http.StatusNotFound:
		return release{}, nil
	case http.StatusForbidden, http.StatusTooManyRequests:
		return release{}, errors.New("GitHub is limiting requests from this address; try again later")
	default:
		return release{}, fmt.Errorf("GitHub answered with status %d", res.StatusCode)
	}

	var body struct {
		TagName     string `json:"tag_name"`
		HTMLURL     string `json:"html_url"`
		PublishedAt string `json:"published_at"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&body); err != nil {
		return release{}, errors.New("GitHub sent an answer that could not be read")
	}
	version := strings.TrimPrefix(body.TagName, "v")
	if _, ok := parseVersion(version); !ok {
		return release{}, errors.New("the latest release does not have a version number as its tag")
	}
	// The link is shown to an admin, so it must lead to this project.
	if !strings.HasPrefix(body.HTMLURL, releasesPage+"/") {
		body.HTMLURL = releasesPage
	}
	return release{version: version, url: body.HTMLURL, publishedAt: body.PublishedAt}, nil
}

// parseVersion reads MAJOR.MINOR.PATCH.
func parseVersion(s string) (v [3]int, ok bool) {
	parts := strings.Split(s, ".")
	if len(parts) != len(v) {
		return v, false
	}
	for i, part := range parts {
		n, err := strconv.ParseUint(part, 10, 31)
		if err != nil {
			return [3]int{}, false
		}
		v[i] = int(n)
	}
	return v, true
}

func newerVersion(candidate, current string) bool {
	a, okA := parseVersion(candidate)
	b, okB := parseVersion(current)
	return okA && okB && slices.Compare(a[:], b[:]) > 0
}

func (h *UpdateHandler) status() UpdateStatus {
	s := UpdateStatus{
		Enabled:        h.enabled(),
		Locked:         h.opts.Disabled,
		Supported:      h.supported(),
		CurrentVersion: h.opts.Current,
	}
	if !s.Enabled || !s.Supported {
		return s
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if !h.checkedAt.IsZero() {
		s.CheckedAt = h.checkedAt.UTC().Format(time.RFC3339)
	}
	s.Error = h.lastError
	s.LatestVersion, s.ReleaseURL, s.PublishedAt = h.latest.version, h.latest.url, h.latest.publishedAt
	s.UpdateAvailable = newerVersion(h.latest.version, h.opts.Current)
	return s
}

// Status returns the result of the last check without making a request.
// GET /api/v1/updates
func (h *UpdateHandler) Status(c echo.Context) error {
	return c.JSON(http.StatusOK, h.status())
}

// Check asks GitHub now. POST /api/v1/updates/check
func (h *UpdateHandler) Check(c echo.Context) error {
	if !h.enabled() {
		return echo.NewHTTPError(http.StatusConflict, "update checks are turned off")
	}
	h.check(c.Request().Context())
	return c.JSON(http.StatusOK, h.status())
}

// Update turns checks on or off. PUT /api/v1/updates
func (h *UpdateHandler) Update(c echo.Context) error {
	var req struct {
		Enabled *bool `json:"enabled"`
	}
	if err := c.Bind(&req); err != nil || req.Enabled == nil {
		return echo.NewHTTPError(http.StatusBadRequest, "enabled must be true or false")
	}
	if h.opts.Disabled {
		return echo.NewHTTPError(http.StatusConflict, "update checks are turned off by UPDATE_CHECK")
	}
	value := "off"
	if *req.Enabled {
		value = "on"
	}
	if _, err := h.db.Exec(`INSERT INTO settings (key, value) VALUES (?, ?)
		ON CONFLICT(key) DO UPDATE SET value = excluded.value`, updateSetting, value); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to save the setting")
	}
	if *req.Enabled {
		h.check(c.Request().Context())
	}
	return c.JSON(http.StatusOK, h.status())
}
