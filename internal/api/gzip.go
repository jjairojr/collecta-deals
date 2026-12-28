package api

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"sync"
)

// G1220: GET /api/storefront sends the whole catalog (~630 KB of JSON) on every
// call: the site's pages and cart, atendente-mcp and publicar-mcp. When the
// client accepts gzip the same bytes go compressed (~100 KB). The JSON itself
// does not change: decompressed, it is the body writeJSON writes.

var gzipWriters = sync.Pool{New: func() any { return gzip.NewWriter(nil) }}

// acceptsGzip reports whether the request's Accept-Encoding lists gzip with a
// quality above zero ("gzip", "gzip;q=0.5"; not "gzip;q=0", not only "br").
func acceptsGzip(r *http.Request) bool {
	for _, part := range strings.Split(r.Header.Get("Accept-Encoding"), ",") {
		name, params, _ := strings.Cut(part, ";")
		if !strings.EqualFold(strings.TrimSpace(name), "gzip") {
			continue
		}
		q := 1.0
		for _, p := range strings.Split(params, ";") {
			k, v, ok := strings.Cut(strings.TrimSpace(p), "=")
			if ok && strings.EqualFold(strings.TrimSpace(k), "q") {
				if f, err := strconv.ParseFloat(strings.TrimSpace(v), 64); err == nil {
					q = f
				}
			}
		}
		return q > 0
	}
	return false
}

// writeJSONGzip is writeJSON that compresses the body when the client accepts
// gzip. Vary tells any cache between us and the client that the body depends
// on Accept-Encoding.
func writeJSONGzip(w http.ResponseWriter, r *http.Request, v interface{}) {
	w.Header().Add("Vary", "Accept-Encoding")
	if !acceptsGzip(r) {
		writeJSON(w, v)
		return
	}
	var body bytes.Buffer
	if err := json.NewEncoder(&body).Encode(v); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Encoding", "gzip")
	zw := gzipWriters.Get().(*gzip.Writer)
	defer gzipWriters.Put(zw)
	zw.Reset(w)
	// The status line is already out: a write error here is a dropped client.
	_, _ = zw.Write(body.Bytes())
	_ = zw.Close()
}
