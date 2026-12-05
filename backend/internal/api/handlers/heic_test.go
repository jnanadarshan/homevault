package handlers

import (
	"context"
	"image"
	"image/png"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestIsHEIF(t *testing.T) {
	for data, want := range map[string]bool{
		"\x00\x00\x00\x18ftypheic....": true,
		"\x00\x00\x00\x18ftypmif1....": true,
		"\x00\x00\x00\x18ftypavif....": false,
		"\xff\xd8\xff\xe0 jpeg data..": false,
		"short":                        false,
	} {
		if got := isHEIF([]byte(data)); got != want {
			t.Errorf("isHEIF(%q) = %v, want %v", data, got, want)
		}
	}
}

// Round-trips a real HEIC file; needs libheif's encoder and converter.
func TestDecodeHEIC(t *testing.T) {
	encoder, err := exec.LookPath("heif-enc")
	if _, convErr := findHEIFConverter(); err != nil || convErr != nil {
		t.Skip("libheif tools not installed")
	}
	dir := t.TempDir()
	src, out := filepath.Join(dir, "in.png"), filepath.Join(dir, "out.heic")
	f, _ := os.Create(src)
	png.Encode(f, image.NewRGBA(image.Rect(0, 0, 64, 32)))
	f.Close()
	if msg, err := exec.Command(encoder, src, "-o", out).CombinedOutput(); err != nil {
		t.Skipf("cannot encode HEIC here: %s", msg)
	}
	data, err := os.ReadFile(out)
	if err != nil {
		t.Fatal(err)
	}
	img, err := decodeImage(context.Background(), data)
	if err != nil {
		t.Fatalf("decode: %v", err)
	}
	if b := img.Bounds(); b.Dx() != 64 || b.Dy() != 32 {
		t.Fatalf("size = %v", b)
	}
}
