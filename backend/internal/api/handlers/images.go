package handlers

import (
	"context"
	"errors"
	"fmt"
	"image"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/chai2010/webp"
	"github.com/disintegration/imaging"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"
	"github.com/rs/zerolog/log"

	"github.com/jnanadarshan/homevault/backend/internal/models"
)

// errBlockedHost is returned when a fetch target resolves to a
// private/loopback/link-local address, to prevent SSRF against internal
// network services (e.g. cloud metadata endpoints) via user-supplied URLs.
var errBlockedHost = errors.New("target host is not allowed")

func isBlockedIP(ip net.IP) bool {
	if ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() ||
		ip.IsUnspecified() || ip.IsPrivate() || ip.IsMulticast() {
		return true
	}
	addr, ok := netip.AddrFromSlice(ip)
	if !ok {
		return true
	}
	addr = addr.Unmap()
	return slices.ContainsFunc(specialRanges, func(p netip.Prefix) bool { return p.Contains(addr) })
}

// specialRanges are not public either, though net.IP has no method for them:
// "this network", carrier-grade NAT (also used by Tailscale), protocol
// assignments, benchmarking, reserved space, and the IPv6 forms that carry an
// IPv4 address inside.
var specialRanges = func() (ranges []netip.Prefix) {
	for _, cidr := range []string{"0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "198.18.0.0/15", "240.0.0.0/4",
		"::/96", "64:ff9b::/96", "64:ff9b:1::/48", "2001::/32", "2002::/16", "fec0::/10"} {
		ranges = append(ranges, netip.MustParsePrefix(cidr))
	}
	return ranges
}()

// safeDialContext resolves the target host and refuses to connect if any
// resolved address is private/internal, checked at actual dial time so a
// DNS answer can't change between validation and connection (DNS rebinding).
func safeDialContext(ctx context.Context, network, addr string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, err
	}
	ips, err := net.DefaultResolver.LookupIP(ctx, "ip", host)
	if err != nil {
		return nil, err
	}
	if len(ips) == 0 {
		return nil, errBlockedHost
	}
	for _, ip := range ips {
		if isBlockedIP(ip) {
			return nil, errBlockedHost
		}
	}
	dialer := net.Dialer{Timeout: 10 * time.Second}
	return dialer.DialContext(ctx, network, net.JoinHostPort(ips[0].String(), port))
}

var externalFetchClient = &http.Client{
	Timeout: 15 * time.Second,
	Transport: &http.Transport{
		DialContext: safeDialContext,
	},
}

// Thumbnail sizes to pre-generate on upload.
var thumbSizes = []int{150, 300, 600}

// ── Image processing queue (bounded goroutine worker pool) ──────────
type imageJob struct {
	srcImg   image.Image
	dir      string
	baseName string
	sizes    []int
	quality  int
	ext      string // file extension including dot, e.g. ".webp"
}

var (
	imageQueue chan imageJob
	queueOnce  sync.Once
)

func startImageQueue() {
	queueOnce.Do(func() {
		imageQueue = make(chan imageJob, 64) // buffer up to 64 jobs
		workers := 2                         // limit concurrency on RPi
		for i := 0; i < workers; i++ {
			go imageWorker(imageQueue)
		}
		log.Info().Int("workers", workers).Msg("image processing queue started")
	})
}

func imageWorker(jobs <-chan imageJob) {
	for job := range jobs {
		for _, size := range job.sizes {
			thumbPath := filepath.Join(job.dir, fmt.Sprintf("thumb_%d_%s%s", size, job.baseName, job.ext))
			if err := saveResized(job.srcImg, thumbPath, size, job.quality); err != nil {
				log.Error().Err(err).Str("path", thumbPath).Int("size", size).Msg("thumbnail generation failed")
			}
		}
	}
}

type ImageHandler struct {
	db          *sqlx.DB
	audit       *AuditHandler
	imagesPath  string
	imageFormat string // "webp" (default), "avif", or "jpeg"
}

func NewImageHandler(db *sqlx.DB, audit *AuditHandler, imagesPath, imageFormat string) *ImageHandler {
	startImageQueue() // ensure worker pool is running
	switch imageFormat {
	case "webp", "jpeg", "jpg":
	case "avif":
		if _, err := exec.LookPath(avifEncoder); err != nil {
			log.Warn().Msg("IMAGE_FORMAT=avif needs avifenc, which is not installed; using webp")
			imageFormat = "webp"
		}
	case "":
		imageFormat = "webp"
	default:
		log.Warn().Str("IMAGE_FORMAT", imageFormat).Msg("unknown image format; using webp")
		imageFormat = "webp"
	}
	return &ImageHandler{db: db, audit: audit, imagesPath: imagesPath, imageFormat: imageFormat}
}

// saveResized resizes img so its longest side is at most maxPx (preserving aspect ratio),
// then writes it in the specified format at the given quality (1–100) to destPath.
// Supported formats: "webp" (default), "jpeg" and "avif".
func saveResized(img image.Image, destPath string, maxPx, quality int) error {
	bounds := img.Bounds()
	w, h := bounds.Max.X, bounds.Max.Y
	var resized *image.NRGBA
	if w >= h && w > maxPx {
		resized = imaging.Resize(img, maxPx, 0, imaging.Lanczos)
	} else if h > w && h > maxPx {
		resized = imaging.Resize(img, 0, maxPx, imaging.Lanczos)
	} else {
		resized = imaging.Clone(img)
	}
	// Determine format from extension
	ext := strings.ToLower(filepath.Ext(destPath))
	if ext == ".avif" {
		return encodeAVIF(resized, destPath, quality)
	}
	f, err := os.Create(destPath)
	if err != nil {
		return err
	}
	switch ext {
	case ".jpg", ".jpeg":
		err = imaging.Encode(f, resized, imaging.JPEG, imaging.JPEGQuality(quality))
	default: // ".webp"
		err = webp.Encode(f, resized, &webp.Options{Quality: float32(quality)})
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	return err
}

// imageExtension returns the file extension for the configured format.
func imageExtension(format string) string {
	switch format {
	case "jpeg", "jpg":
		return ".jpg"
	case "avif":
		return ".avif"
	default:
		return ".webp"
	}
}

func (h *ImageHandler) Upload(c echo.Context) error {
	entityType := c.Param("entity_type") // "item" or "container"
	entityID, err := strconv.ParseInt(c.Param("entity_id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid entity id")
	}
	if entityType != "item" && entityType != "container" {
		return echo.NewHTTPError(http.StatusBadRequest, "entity_type must be 'item' or 'container'")
	}

	file, err := c.FormFile("image")
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "image file required")
	}
	if file.Size > 20*1024*1024 {
		return echo.NewHTTPError(http.StatusBadRequest, "file too large, max 20MB")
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

	// The content decides; many browsers send HEIC with no usable type.
	if _, err := checkImage(data); err != nil {
		return err
	}

	// Decode and auto-rotate
	srcImg, err := decodeImage(c.Request().Context(), data)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "failed to decode image: "+err.Error())
	}

	// Create directory
	entityDir := filepath.Join(h.imagesPath, entityType+"s", strconv.FormatInt(entityID, 10))
	if err := os.MkdirAll(entityDir, 0755); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to create directory")
	}

	uuidName := uuid.New().String()
	ext := imageExtension(h.imageFormat)
	fullFilename := uuidName + ext
	fullPath := filepath.Join(entityDir, fullFilename)

	// Save main image: max 800px, quality 80
	if err := saveResized(srcImg, fullPath, 800, 80); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to save image: "+err.Error())
	}

	// Queue thumbnail generation for 150px, 300px, 600px (async via worker pool)
	imageQueue <- imageJob{
		srcImg:   srcImg,
		dir:      entityDir,
		baseName: uuidName,
		sizes:    thumbSizes,
		quality:  70,
		ext:      ext,
	}

	// Determine if primary: set primary only when no primary image already exists
	relativePath := filepath.Join(entityType+"s", strconv.FormatInt(entityID, 10), fullFilename)
	isPrimary := 0
	var img models.Image
	err = h.audit.Record(c, func() (err error) {
		var count int
		if err := h.db.Get(&count, `SELECT COUNT(*) FROM images WHERE entity_type = ? AND entity_id = ? AND is_primary = 1`, entityType, entityID); err != nil {
			return err
		}
		if count == 0 {
			isPrimary = 1
		}

		// RETURNING gives the stored row, including the values the database fills in.
		return h.db.Get(&img,
			`INSERT INTO images (entity_type, entity_id, filename, original_name, is_primary) VALUES (?, ?, ?, ?, ?) RETURNING *`,
			entityType, entityID, relativePath, file.Filename, isPrimary,
		)
	})
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}

	return c.JSON(http.StatusCreated, img)
}

func (h *ImageHandler) Delete(c echo.Context) error {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}

	var img models.Image
	if err := h.db.Get(&img, `SELECT * FROM images WHERE id = ?`, id); err != nil {
		return echo.NewHTTPError(http.StatusNotFound, "image not found")
	}

	if _, err := h.db.Exec(`DELETE FROM images WHERE id = ?`, id); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	// Kept aside so the photo can be restored from Recently deleted.
	trashImage(h.imagesPath, img.Filename)

	// If the deleted image was primary, promote the oldest remaining image to primary
	if img.IsPrimary {
		logExecError(h.db.Exec(
			`UPDATE images SET is_primary = 1 WHERE id = (SELECT id FROM images WHERE entity_type = ? AND entity_id = ? ORDER BY created_at LIMIT 1)`,
			img.EntityType, img.EntityID,
		))
	}

	return c.NoContent(http.StatusNoContent)
}

func (h *ImageHandler) List(c echo.Context) error {
	entityType := c.Param("entity_type")
	entityID, err := strconv.ParseInt(c.Param("entity_id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid entity id")
	}

	var images []models.Image
	logQueryError(h.db.Select(&images,
		`SELECT * FROM images WHERE entity_type = ? AND entity_id = ? ORDER BY is_primary DESC, created_at`,
		entityType, entityID))
	if images == nil {
		images = []models.Image{}
	}
	return c.JSON(http.StatusOK, images)
}

// DownloadFromURL fetches an image from a remote URL and saves it like a normal upload.
func (h *ImageHandler) DownloadFromURL(c echo.Context) error {
	entityType := c.Param("entity_type")
	entityID, err := strconv.ParseInt(c.Param("entity_id"), 10, 64)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid entity id")
	}
	if entityType != "item" && entityType != "container" {
		return echo.NewHTTPError(http.StatusBadRequest, "entity_type must be 'item' or 'container'")
	}

	var body struct {
		URL string `json:"url"`
	}
	if err := c.Bind(&body); err != nil || strings.TrimSpace(body.URL) == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "url is required")
	}

	parsedURL, err := url.Parse(body.URL)
	if err != nil || (parsedURL.Scheme != "http" && parsedURL.Scheme != "https") {
		return echo.NewHTTPError(http.StatusBadRequest, "url must be a valid http or https URL")
	}

	// Fetch remote image (20 MB guard via LimitReader below). The client
	// resolves and validates the destination at dial time to block requests
	// to internal/private network addresses (SSRF protection).
	resp, err := externalFetchClient.Get(body.URL)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadGateway, "failed to fetch URL: "+err.Error())
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return echo.NewHTTPError(http.StatusBadGateway, "remote returned "+resp.Status)
	}

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 20*1024*1024))
	if err != nil {
		return echo.NewHTTPError(http.StatusBadGateway, "failed to read response: "+err.Error())
	}

	if _, err := checkImage(raw); err != nil {
		return err
	}
	srcImg, err := decodeImage(c.Request().Context(), raw)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "URL does not point to a valid image: "+err.Error())
	}

	entityDir := filepath.Join(h.imagesPath, entityType+"s", strconv.FormatInt(entityID, 10))
	if err := os.MkdirAll(entityDir, 0755); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to create directory")
	}

	uuidName := uuid.New().String()
	ext := imageExtension(h.imageFormat)
	fullFilename := uuidName + ext
	fullPath := filepath.Join(entityDir, fullFilename)

	if err := saveResized(srcImg, fullPath, 800, 80); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to save image: "+err.Error())
	}
	// Queue thumbnail generation for 150px, 300px, 600px (async via worker pool)
	imageQueue <- imageJob{
		srcImg:   srcImg,
		dir:      entityDir,
		baseName: uuidName,
		sizes:    thumbSizes,
		quality:  70,
		ext:      ext,
	}

	// Determine if primary: set primary only when no primary image already exists
	relativePath := filepath.Join(entityType+"s", strconv.FormatInt(entityID, 10), fullFilename)
	isPrimary := 0
	var img models.Image
	err = h.audit.Record(c, func() (err error) {
		var count int
		if err := h.db.Get(&count, `SELECT COUNT(*) FROM images WHERE entity_type = ? AND entity_id = ? AND is_primary = 1`, entityType, entityID); err != nil {
			return err
		}
		if count == 0 {
			isPrimary = 1
		}

		// RETURNING gives the stored row, including the values the database fills in.
		return h.db.Get(&img,
			`INSERT INTO images (entity_type, entity_id, filename, original_name, source_url, is_primary) VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
			entityType, entityID, relativePath, "from-url"+ext, body.URL, isPrimary,
		)
	})
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusCreated, img)
}

// immutableCache suits photos and maps: a new upload gets a new file name.
// private keeps shared caches from serving them past the login.
const immutableCache = "private, max-age=31536000, immutable"

// IsPhotoName reports whether a file is of a kind that may be served.
func IsPhotoName(name string) bool { return isPhotoName(name) }

// FileHeaders stops a served file from being treated as anything but a file.
func FileHeaders(c echo.Context) {
	header := c.Response().Header()
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("Content-Security-Policy", "default-src 'none'; sandbox")
}

func (h *ImageHandler) Serve(c echo.Context) error {
	reqPath := c.Param("*")
	// Only pictures are ever served: anything else in the directory could run
	// as a page of this site.
	if !isPhotoName(reqPath) {
		return echo.NewHTTPError(http.StatusNotFound, "file not found")
	}
	FileHeaders(c)
	fullPath := filepath.Join(h.imagesPath, reqPath)

	resolvedPath, err := filepath.Abs(fullPath)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid path")
	}
	absImagesPath, _ := filepath.Abs(h.imagesPath)
	if !strings.HasPrefix(resolvedPath, absImagesPath+string(filepath.Separator)) ||
		strings.HasPrefix(resolvedPath, filepath.Join(absImagesPath, trashDir)) ||
		// Attached documents have their own download route.
		strings.HasPrefix(resolvedPath, filepath.Join(absImagesPath, attachmentsDir)) {
		return echo.NewHTTPError(http.StatusForbidden, "access denied")
	}

	// Support ?size=150|300|600 for serving pregenerated thumbnails
	cache := immutableCache
	if sizeParam := c.QueryParam("size"); sizeParam != "" {
		size, err := strconv.Atoi(sizeParam)
		if err == nil {
			dir := filepath.Dir(resolvedPath)
			base := strings.TrimSuffix(filepath.Base(resolvedPath), filepath.Ext(filepath.Base(resolvedPath)))
			// Try configured format first, then webp fallback
			for _, ext := range []string{imageExtension(h.imageFormat), ".webp", ".jpg", ".avif"} {
				thumbPath := filepath.Join(dir, fmt.Sprintf("thumb_%d_%s%s", size, base, ext))
				if _, err := os.Stat(thumbPath); err == nil {
					c.Response().Header().Set("Cache-Control", immutableCache)
					return c.File(thumbPath)
				}
			}
			// The thumbnail may still be on its way: do not pin the stand-in.
			cache = "private, max-age=60"
		}
	}

	if info, err := os.Stat(resolvedPath); err != nil || info.IsDir() {
		return echo.NewHTTPError(http.StatusNotFound, "file not found")
	}

	c.Response().Header().Set("Cache-Control", cache)
	return c.File(resolvedPath)
}
