package handlers

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"image/png"
	"mime"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"time"
)

// AVIF is encoded with libavif's avifenc, as HEIC is decoded with libheif's
// tools: neither needs a large Go dependency. The container image installs it;
// developers need libavif-bin (Debian/Ubuntu) or libavif (Homebrew).
const avifEncoder = "avifenc"

// avifSlot serialises encoding, which is heavy for a Raspberry Pi.
var avifSlot = make(chan struct{}, 1)

func init() {
	_ = mime.AddExtensionType(".avif", "image/avif")
}

func encodeAVIF(img image.Image, destPath string, quality int) error {
	avifSlot <- struct{}{}
	defer func() { <-avifSlot }()

	dir, err := os.MkdirTemp("", "homevault-avif-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	input := filepath.Join(dir, "input.png")
	f, err := os.Create(input)
	if err != nil {
		return err
	}
	// The PNG is only a hand-over to the encoder, so favour speed over size.
	err = (&png.Encoder{CompressionLevel: png.BestSpeed}).Encode(f, img)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	// destPath ends in .avif, so it cannot be mistaken for an option.
	cmd := exec.CommandContext(ctx, avifEncoder, "-q", strconv.Itoa(quality), "-s", "8", input, destPath)
	if out, err := cmd.CombinedOutput(); err != nil {
		os.Remove(destPath)
		return fmt.Errorf("encode AVIF: %w: %s", err, bytes.TrimSpace(out))
	}
	return nil
}
