package handlers

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/png"
	"testing"
)

func TestCheckImage(t *testing.T) {
	var ok bytes.Buffer
	png.Encode(&ok, image.NewRGBA(image.Rect(0, 0, 3, 2)))
	if ext, err := checkImage(ok.Bytes()); err != nil || ext != ".png" {
		t.Fatalf("png: %q %v", ext, err)
	}
	// A header claiming an enormous picture.
	huge := bytes.Clone(ok.Bytes())
	binary.BigEndian.PutUint32(huge[16:], 60000)
	binary.BigEndian.PutUint32(huge[20:], 60000)
	binary.BigEndian.PutUint32(huge[29:], crc32.ChecksumIEEE(huge[12:29]))
	for name, data := range map[string][]byte{
		"empty": nil, "html": []byte("<html><script>alert(1)</script>"),
		"svg": []byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`), "truncated": []byte("\x89PNG\r\n\x1a\n"),
		"huge": huge,
	} {
		if _, err := checkImage(data); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
}
