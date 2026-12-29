package httpapi

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// makeDist writes a minimal client build (index.html + an asset) into a temp dir.
func makeDist(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html><title>SPA</title>"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "assets", "app.js"), []byte("console.log('app')"), 0o644); err != nil {
		t.Fatal(err)
	}
	return dir
}

func TestWebManifestContentType(t *testing.T) {
	dir := makeDist(t)
	const manifest = `{"name":"Test"}`
	if err := os.WriteFile(filepath.Join(dir, "manifest.webmanifest"), []byte(manifest), 0o644); err != nil {
		t.Fatal(err)
	}
	s := &Server{DB: testDB(t), DistDir: dir}
	rec := do(s.NewPublicRouter(), "GET", "/manifest.webmanifest", "", nil)
	if rec.Code != 200 || rec.Body.String() != manifest {
		t.Fatalf("GET /manifest.webmanifest: %d %q", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Content-Type"); got != "application/manifest+json" {
		t.Errorf("Content-Type = %q, want application/manifest+json", got)
	}
}

func TestSPAServesIndexAndAssets(t *testing.T) {
	s := &Server{DB: testDB(t), DistDir: makeDist(t)}
	h := s.NewPublicRouter() // auth disabled (no creds)

	// GET / → index.html.
	if rec := do(h, "GET", "/", "", nil); rec.Code != 200 || !strings.Contains(rec.Body.String(), "<title>SPA</title>") {
		t.Fatalf("GET /: %d %q", rec.Code, rec.Body.String())
	}
	// Existing asset served directly.
	rec := do(h, "GET", "/assets/app.js", "", nil)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "console.log") {
		t.Fatalf("GET /assets/app.js: %d %q", rec.Code, rec.Body.String())
	}
	// Unknown non-/api path → SPA fallback (index.html).
	rec = do(h, "GET", "/some/client/route", "", nil)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "<title>SPA</title>") {
		t.Fatalf("SPA fallback: %d %q", rec.Code, rec.Body.String())
	}
}

func TestStaticCacheControl(t *testing.T) {
	dir := makeDist(t)
	for _, name := range []string{"sw.js", "push-sw.js", "manifest.webmanifest", "favicon.png"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("test "+name), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	h := (&Server{DB: testDB(t), DistDir: dir}).NewPublicRouter()
	for _, tc := range []struct{ path, cache, body string }{
		{"/", "no-cache", "<title>SPA</title>"},
		{"/index.html", "no-cache", "<title>SPA</title>"},
		{"/some/client/route", "no-cache", "<title>SPA</title>"},
		{"/assets/missing.js", "no-cache", "<title>SPA</title>"},
		{"/sw.js", "no-cache", "test sw.js"},
		{"/push-sw.js", "no-cache", "test push-sw.js"},
		{"/manifest.webmanifest", "no-cache", "test manifest.webmanifest"},
		{"/assets/app.js", "public, max-age=31536000, immutable", "console.log"},
		{"/favicon.png", "public, max-age=3600", "test favicon.png"},
	} {
		t.Run(tc.path, func(t *testing.T) {
			rec := do(h, "GET", tc.path, "", nil)
			if rec.Code != 200 || !strings.Contains(rec.Body.String(), tc.body) {
				t.Fatalf("GET %s: %d %q", tc.path, rec.Code, rec.Body.String())
			}
			if got := rec.Header().Get("Cache-Control"); got != tc.cache {
				t.Errorf("Cache-Control = %q, want %q", got, tc.cache)
			}
		})
	}
}

func TestSPANeverShadowsAPI(t *testing.T) {
	s := &Server{DB: testDB(t), DistDir: makeDist(t)}
	h := s.NewPublicRouter()

	// Unknown /api path must NOT get the SPA HTML — it 404s.
	rec := do(h, "GET", "/api/does-not-exist", "", nil)
	if rec.Code != 404 {
		t.Fatalf("unknown /api: want 404, got %d", rec.Code)
	}
	if strings.Contains(rec.Body.String(), "<title>SPA</title>") {
		t.Error("SPA HTML leaked onto an /api path")
	}
	// A real API route still works (not swallowed by the fallback).
	if rec := do(h, "GET", "/api/feeds", "", nil); rec.Code != 200 {
		t.Fatalf("GET /api/feeds: %d", rec.Code)
	}
}

func TestLocalRouterNoSPA(t *testing.T) {
	s := &Server{DB: testDB(t), DistDir: makeDist(t)}
	h := s.NewLocalRouter() // loopback listener: no static/SPA

	if rec := do(h, "GET", "/", "", nil); rec.Code != 404 {
		t.Fatalf("loopback GET /: want 404 (no SPA), got %d", rec.Code)
	}
}
