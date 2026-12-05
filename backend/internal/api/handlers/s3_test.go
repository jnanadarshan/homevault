package handlers

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
)

// fakeS3 is just enough of a path-style bucket named "backups" to sync against.
type fakeS3 struct {
	mu      sync.Mutex
	objects map[string]int
	failPut bool
}

func (f *fakeS3) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	key := strings.TrimPrefix(strings.TrimPrefix(r.URL.Path, "/backups"), "/")
	switch r.Method {
	case http.MethodGet:
		fmt.Fprint(w, `<ListBucketResult><IsTruncated>false</IsTruncated>`)
		for name, size := range f.objects {
			if strings.HasPrefix(name, r.URL.Query().Get("prefix")) {
				fmt.Fprintf(w, `<Contents><Key>%s</Key><Size>%d</Size><LastModified>2026-01-01T00:00:00.000Z</LastModified></Contents>`, name, size)
			}
		}
		fmt.Fprint(w, `</ListBucketResult>`)
	case http.MethodPut:
		if f.failPut {
			w.WriteHeader(http.StatusForbidden)
			fmt.Fprint(w, `<Error><Code>AccessDenied</Code><Message>no writing</Message></Error>`)
			return
		}
		n, _ := io.Copy(io.Discard, r.Body)
		if decoded, err := strconv.Atoi(r.Header.Get("X-Amz-Decoded-Content-Length")); err == nil {
			n = int64(decoded)
		}
		f.objects[key] = int(n)
		w.Header().Set("ETag", `"0"`)
	case http.MethodDelete:
		delete(f.objects, key)
		w.WriteHeader(http.StatusNoContent)
	}
}

func (f *fakeS3) names() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []string
	for name := range f.objects {
		out = append(out, name)
	}
	slices.Sort(out)
	return out
}

func TestSyncS3(t *testing.T) {
	fake := &fakeS3{objects: map[string]int{
		"hv/homevault-data-20200101-000000.zip":   5,
		"hv/homevault-data-20200102-000000.zip":   5,
		"hv/homevault-images-20200101-000000.zip": 5,
		"hv/notes.txt":                       1,
		"hv/old/keep-me.zip":                 1,
		"homevault-data-20190101-000000.zip": 1, // outside the prefix
	}}
	server := httptest.NewServer(fake)
	defer server.Close()

	dir := t.TempDir()
	write := func(name string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("archive"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("homevault-data-20260101-000000.zip")
	write("homevault-data-20260102-000000.zip")
	write("homevault-data-20100101-000000.zip") // too old to be worth uploading
	write(".restore-1.tmp")

	h := &BackupHandler{backupPath: dir, fallbackBackupPath: t.TempDir()}
	s := S3Settings{Endpoint: server.URL, Region: "us-east-1", Bucket: "backups", Prefix: "hv/", AccessKey: "a", SecretKey: "b"}

	// A failing upload removes nothing.
	fake.failPut = true
	before := fake.names()
	if err := h.syncS3(context.Background(), s, 3); err == nil {
		t.Fatal("expected an upload error")
	}
	if !slices.Equal(before, fake.names()) {
		t.Fatalf("objects changed after a failure: %v", fake.names())
	}
	fake.failPut = false

	if err := h.syncS3(context.Background(), s, 3); err != nil {
		t.Fatal(err)
	}
	want := []string{
		"homevault-data-20190101-000000.zip",
		"hv/homevault-data-20200102-000000.zip",
		"hv/homevault-data-20260101-000000.zip",
		"hv/homevault-data-20260102-000000.zip",
		"hv/homevault-images-20200101-000000.zip",
		"hv/notes.txt",
		"hv/old/keep-me.zip",
	}
	if got := fake.names(); !slices.Equal(got, want) {
		t.Fatalf("objects = %v", got)
	}

	// An empty local folder leaves the bucket alone.
	h.backupPath = t.TempDir()
	if err := h.syncS3(context.Background(), s, 3); err != nil {
		t.Fatal(err)
	}
	if got := fake.names(); !slices.Equal(got, want) {
		t.Fatalf("objects = %v", got)
	}
}

func TestS3SettingsNormalize(t *testing.T) {
	s := S3Settings{Endpoint: " s3.example.com/ ", Prefix: "/a/b/", Bucket: "my-bucket"}
	if err := s.normalize(); err != nil || s.Endpoint != "https://s3.example.com" || s.Prefix != "a/b/" {
		t.Fatalf("%+v %v", s, err)
	}
	for _, bad := range []S3Settings{{Endpoint: "ftp://x"}, {Endpoint: "https://x/path"}, {Endpoint: "https://u:p@x"}, {Bucket: "No Spaces"}} {
		if bad.normalize() == nil {
			t.Errorf("accepted %+v", bad)
		}
	}
}
