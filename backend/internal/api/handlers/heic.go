package handlers

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	"github.com/disintegration/imaging"
	xwebp "golang.org/x/image/webp"
)

// HEIC/HEIF (the iPhone camera default) is decoded with libheif's command-line
// converter. The container image installs it (see Dockerfile); developers need
// the libheif-examples (Debian/Ubuntu) or libheif (Homebrew) package.
var heifConverters = []string{"heif-convert", "heif-dec"}

var errHEICUnavailable = errors.New("HEIC support requires libheif (heif-convert) on the server")

// heicSlot serialises conversions: decoding a 12 MP photo takes a lot of memory
// on a Raspberry Pi.
var heicSlot = make(chan struct{}, 1)

// isHEIF reports whether data starts with an ISO-BMFF header of a HEIC/HEIF image.
func isHEIF(data []byte) bool {
	if len(data) < 12 || string(data[4:8]) != "ftyp" {
		return false
	}
	switch string(data[8:12]) {
	case "heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1":
		return true
	}
	return false
}

// decodeImage decodes any supported upload and returns it correctly oriented.
func decodeImage(ctx context.Context, data []byte) (image.Image, error) {
	if isHEIF(data) {
		return decodeHEIF(ctx, data)
	}
	// libwebp is only used to encode; uploads are decoded in Go.
	if sniffImage(data) == ".webp" {
		return xwebp.Decode(bytes.NewReader(data))
	}
	return imaging.Decode(bytes.NewReader(data), imaging.AutoOrientation(true))
}

func findHEIFConverter() (string, error) {
	for _, name := range heifConverters {
		if path, err := exec.LookPath(name); err == nil {
			return path, nil
		}
	}
	return "", errHEICUnavailable
}

func decodeHEIF(ctx context.Context, data []byte) (image.Image, error) {
	converter, err := findHEIFConverter()
	if err != nil {
		return nil, err
	}

	select {
	case heicSlot <- struct{}{}:
		defer func() { <-heicSlot }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}

	dir, err := os.MkdirTemp("", "homevault-heic-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)

	input := filepath.Join(dir, "input.heic")
	if err := os.WriteFile(input, data, 0600); err != nil {
		return nil, err
	}

	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	if out, err := exec.CommandContext(ctx, converter, "-q", "95", input, filepath.Join(dir, "output.jpg")).CombinedOutput(); err != nil {
		return nil, fmt.Errorf("convert HEIC: %w: %s", err, bytes.TrimSpace(out))
	}

	// A file holding several images is written as output-1.jpg, output-2.jpg, …
	matches, err := filepath.Glob(filepath.Join(dir, "output*.jpg"))
	if err != nil || len(matches) == 0 {
		return nil, errors.New("convert HEIC: no image produced")
	}
	// libheif has already applied rotation and mirroring, so EXIF orientation
	// must not be applied a second time.
	output, err := os.Open(matches[0])
	if err != nil {
		return nil, err
	}
	defer output.Close()
	if config, _, err := image.DecodeConfig(output); err != nil || tooLarge(config) {
		return nil, errors.New("convert HEIC: the image has too many pixels (limit 100 megapixels)")
	}
	return imaging.Open(matches[0])
}
