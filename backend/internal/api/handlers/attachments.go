package handlers

import (
	"bytes"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"
)

// attachmentsDir holds attached documents, under the images directory so that
// image backups carry them. The photo routes never serve it.
const attachmentsDir = "attachments"

const (
	maxAttachmentSize = 20 << 20
	maxAttachments    = 20
)

var attachmentKinds = map[string]bool{"warranty": true, "receipt": true, "manual": true, "other": true}

// Attachment is a document kept with an item.
type Attachment struct {
	ID           int64     `json:"id" db:"id"`
	ItemID       int64     `json:"item_id" db:"item_id"`
	Kind         string    `json:"kind" db:"kind"`
	Filename     string    `json:"-" db:"filename"`
	OriginalName string    `json:"original_name" db:"original_name"`
	MimeType     string    `json:"mime_type" db:"mime_type"`
	Size         int64     `json:"size" db:"size"`
	CreatedAt    time.Time `json:"created_at" db:"created_at"`
}

type AttachmentHandler struct {
	db         *sqlx.DB
	audit      *AuditHandler
	imagesPath string
}

func NewAttachmentHandler(db *sqlx.DB, audit *AuditHandler, imagesPath string) *AttachmentHandler {
	return &AttachmentHandler{db: db, audit: audit, imagesPath: imagesPath}
}

// sniffAttachment accepts PDF documents and pictures of documents, going by
// the content; the name and type a browser sends are not trusted.
func sniffAttachment(data []byte) (mimeType, ext string, ok bool) {
	if bytes.HasPrefix(data, []byte("%PDF-")) {
		return "application/pdf", ".pdf", true
	}
	if isHEIF(data) {
		return "image/heic", ".heic", true
	}
	switch sniffImage(data) {
	case ".jpg":
		return "image/jpeg", ".jpg", true
	case ".png":
		return "image/png", ".png", true
	case ".gif":
		return "image/gif", ".gif", true
	case ".webp":
		return "image/webp", ".webp", true
	}
	return "", "", false
}

// cleanName keeps a client's file name fit for display and for the download
// header: no directories, no control characters, a bounded length.
func cleanName(name, ext string) string {
	name = name[strings.LastIndexAny(name, `/\`)+1:]
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
			return -1
		}
		return r
	}, strings.ToValidUTF8(name, "")))
	stem := []rune(strings.TrimSuffix(name, filepath.Ext(name)))
	if len(stem) > 120 {
		stem = stem[:120]
	}
	if len(stem) == 0 || stem[0] == '.' {
		stem = []rune("document")
	}
	// The extension follows the content.
	return string(stem) + ext
}

func (h *AttachmentHandler) item(c echo.Context) (int64, error) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return 0, echo.NewHTTPError(http.StatusBadRequest, "invalid item id")
	}
	var n int
	if err := h.db.Get(&n, `SELECT COUNT(*) FROM items WHERE id = ?`, id); err != nil {
		return 0, echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if n == 0 {
		return 0, echo.NewHTTPError(http.StatusNotFound, "item not found")
	}
	return id, nil
}

func (h *AttachmentHandler) find(c echo.Context) (*Attachment, error) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return nil, echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}
	var a Attachment
	if err := h.db.Get(&a, `SELECT * FROM attachments WHERE id = ?`, id); err != nil {
		return nil, echo.NewHTTPError(http.StatusNotFound, "attachment not found")
	}
	return &a, nil
}

// List GET /items/:id/attachments
func (h *AttachmentHandler) List(c echo.Context) error {
	itemID, err := h.item(c)
	if err != nil {
		return err
	}
	list := []Attachment{}
	if err := h.db.Select(&list, `SELECT * FROM attachments WHERE item_id = ? ORDER BY id`, itemID); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, list)
}

// Upload POST /items/:id/attachments, multipart "file" and optional "kind".
func (h *AttachmentHandler) Upload(c echo.Context) error {
	itemID, err := h.item(c)
	if err != nil {
		return err
	}
	kind := c.FormValue("kind")
	if kind == "" {
		kind = "other"
	}
	if !attachmentKinds[kind] {
		return echo.NewHTTPError(http.StatusBadRequest, "kind must be warranty, receipt, manual or other")
	}
	header, err := c.FormFile("file")
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "file required")
	}
	if header.Size > maxAttachmentSize {
		return echo.NewHTTPError(http.StatusRequestEntityTooLarge, "file too large, max 20MB")
	}
	src, err := header.Open()
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to open file")
	}
	defer src.Close()
	data, err := io.ReadAll(io.LimitReader(src, maxAttachmentSize+1))
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to read file")
	}
	if len(data) > maxAttachmentSize {
		return echo.NewHTTPError(http.StatusRequestEntityTooLarge, "file too large, max 20MB")
	}
	mimeType, ext, ok := sniffAttachment(data)
	if !ok {
		return echo.NewHTTPError(http.StatusUnsupportedMediaType, "only PDF files and pictures can be attached")
	}

	filename := filepath.Join(attachmentsDir, strconv.FormatInt(itemID, 10), uuid.NewString()+ext)
	full := filepath.Join(h.imagesPath, filename)
	if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to create directory")
	}
	if err := os.WriteFile(full, data, 0o644); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "failed to save file")
	}

	var a Attachment
	err = h.audit.Record(c, func() error {
		var count int
		if err := h.db.Get(&count, `SELECT COUNT(*) FROM attachments WHERE item_id = ?`, itemID); err != nil {
			return err
		}
		if count >= maxAttachments {
			return echo.NewHTTPError(http.StatusConflict, "this item has the most attachments it can hold")
		}
		return h.db.Get(&a, `INSERT INTO attachments (item_id, kind, filename, original_name, mime_type, size)
			VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
			itemID, kind, filename, cleanName(header.Filename, ext), mimeType, len(data))
	})
	if err != nil {
		os.Remove(full) //nolint:errcheck // the row never existed
		if _, ok := err.(*echo.HTTPError); ok {
			return err
		}
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusCreated, a)
}

// Download GET /attachments/:id/file. Always as a download: an uploaded
// document is never rendered as a page of this site.
func (h *AttachmentHandler) Download(c echo.Context) error {
	a, err := h.find(c)
	if err != nil {
		return err
	}
	if !filepath.IsLocal(a.Filename) {
		return echo.NewHTTPError(http.StatusNotFound, "file not found")
	}
	file, err := os.Open(filepath.Join(h.imagesPath, a.Filename))
	if err != nil {
		return echo.NewHTTPError(http.StatusNotFound, "file not found")
	}
	defer file.Close()
	header := c.Response().Header()
	header.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": a.OriginalName}))
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("Cache-Control", "private, no-store")
	return c.Stream(http.StatusOK, a.MimeType, file)
}

// Delete DELETE /attachments/:id. The file is set aside for restoring.
func (h *AttachmentHandler) Delete(c echo.Context) error {
	a, err := h.find(c)
	if err != nil {
		return err
	}
	if err := h.audit.Record(c, func() error {
		_, err := h.db.Exec(`DELETE FROM attachments WHERE id = ?`, a.ID)
		return err
	}); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	moveInto(h.imagesPath, a.Filename, filepath.Join(trashDir, a.Filename))
	return c.NoContent(http.StatusNoContent)
}
