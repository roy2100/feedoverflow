package httpapi

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// spaFallback serves the client build: an existing static asset under DistDir is
// served directly; any other non-/api path falls back to index.html (the SPA
// router then handles it client-side). Ports express.static(distDir) + the
// app.get('*') fallback. Unmatched /api paths are NOT served the SPA — they 404,
// so the fallback can never shadow or masquerade as an API route.
func (s *Server) spaFallback(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api") {
		http.NotFound(w, r)
		return
	}

	// Resolve the request path safely under DistDir (filepath.Clean + the DistDir
	// prefix check block ../ traversal).
	clean := filepath.Clean("/" + r.URL.Path) // leading slash makes Clean strip any ../
	full := filepath.Join(s.DistDir, clean)
	if rel, err := filepath.Rel(s.DistDir, full); err != nil || strings.HasPrefix(rel, "..") {
		http.NotFound(w, r)
		return
	}
	if info, err := os.Stat(full); err != nil || info.IsDir() {
		full = filepath.Join(s.DistDir, "index.html")
	}
	f, err := os.Open(full)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || info.IsDir() {
		http.NotFound(w, r)
		return
	}
	rel, err := filepath.Rel(s.DistDir, full)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	switch filepath.ToSlash(rel) {
	case "index.html", "sw.js", "push-sw.js", "manifest.webmanifest":
		w.Header().Set("Cache-Control", "no-cache")
	default:
		if strings.HasPrefix(filepath.ToSlash(rel), "assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "public, max-age=3600")
		}
	}
	if filepath.Ext(info.Name()) == ".webmanifest" {
		w.Header().Set("Content-Type", "application/manifest+json")
	}
	http.ServeContent(w, r, info.Name(), info.ModTime(), f)
}
