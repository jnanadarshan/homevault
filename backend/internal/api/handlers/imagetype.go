package handlers

import (
	"bytes"
	"image"
	"net/http"

	"github.com/labstack/echo/v4"
	xwebp "golang.org/x/image/webp"
)

// maxPixels bounds what is decoded: a small file can describe a picture that
// would take gigabytes of memory.
const maxPixels = 100_000_000

// sniffImage identifies a picture by its first bytes, whatever its name or the
// sender claims. It returns the matching file extension, or "".
func sniffImage(data []byte) string {
	switch {
	case bytes.HasPrefix(data, []byte{0xFF, 0xD8, 0xFF}):
		return ".jpg"
	case bytes.HasPrefix(data, []byte("\x89PNG\r\n\x1a\n")):
		return ".png"
	case bytes.HasPrefix(data, []byte("GIF87a")), bytes.HasPrefix(data, []byte("GIF89a")):
		return ".gif"
	case len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP":
		return ".webp"
	case isHEIF(data):
		return ".heic"
	}
	return ""
}

func tooLarge(config image.Config) bool {
	return config.Width <= 0 || config.Height <= 0 || config.Width > maxPixels/config.Height
}

// checkImage rejects data that is not a supported picture of a sensible size.
func checkImage(data []byte) (ext string, err error) {
	ext = sniffImage(data)
	if ext == "" {
		return "", echo.NewHTTPError(http.StatusBadRequest, "unsupported image type: use JPEG, PNG, GIF, WebP or HEIC")
	}
	if ext == ".heic" {
		return ext, nil // sized by the converter
	}
	var config image.Config
	if ext == ".webp" {
		// Not the registered decoder: untrusted input stays out of C code.
		config, err = xwebp.DecodeConfig(bytes.NewReader(data))
	} else {
		config, _, err = image.DecodeConfig(bytes.NewReader(data))
	}
	if err != nil {
		return "", echo.NewHTTPError(http.StatusBadRequest, "the file is not a readable image")
	}
	if tooLarge(config) {
		return "", echo.NewHTTPError(http.StatusBadRequest, "the image has too many pixels (limit 100 megapixels)")
	}
	return ext, nil
}
