package api

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opdeals/internal/trades"
)

// G1220: /api/storefront goes gzip when the client accepts it, and the JSON
// inside is byte for byte the body that goes uncompressed.

func gzipStorefront(t *testing.T) *Server {
	t.Helper()
	s, store := storefrontServer(t)
	for _, tr := range []trades.Trade{
		{Number: "OP16-080", Name: "Teach", Set: "OP16", Qty: 2, BuyBRL: 100, Status: "holding"},
		{Number: "OP01-001", Name: "Roronoa Zoro", Set: "OP01", Qty: 1, BuyBRL: 50, Status: "holding"},
		{Number: "OP02-013", Name: "Portgas.D.Ace", Set: "OP02", Qty: 3, BuyBRL: 80, Status: "holding"},
	} {
		added, err := store.Add(tr)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := store.SetListings(map[string]trades.Listing{added.ID: {AskBRL: 250, Listed: true}}); err != nil {
			t.Fatal(err)
		}
	}
	return s
}

func storefrontWith(s *Server, acceptEncoding string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, "/api/storefront", nil)
	if acceptEncoding != "" {
		req.Header.Set("Accept-Encoding", acceptEncoding)
	}
	rec := httptest.NewRecorder()
	s.handleStorefront(rec, req)
	return rec
}

func gunzip(t *testing.T, b []byte) []byte {
	t.Helper()
	zr, err := gzip.NewReader(bytes.NewReader(b))
	if err != nil {
		t.Fatalf("body is not gzip: %v", err)
	}
	out, err := io.ReadAll(zr)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestStorefrontGzipIsSameBytes(t *testing.T) {
	s := gzipStorefront(t)
	plain := storefrontWith(s, "")
	if plain.Code != http.StatusOK || plain.Header().Get("Content-Encoding") != "" {
		t.Fatalf("plain: status %d, Content-Encoding %q", plain.Code, plain.Header().Get("Content-Encoding"))
	}
	var resp storefrontResponse
	if err := json.Unmarshal(plain.Body.Bytes(), &resp); err != nil || resp.Count != 3 {
		t.Fatalf("plain body: count %d, err %v", resp.Count, err)
	}

	zipped := storefrontWith(s, "gzip, deflate, br")
	if zipped.Code != http.StatusOK {
		t.Fatalf("gzip: status %d", zipped.Code)
	}
	if got := zipped.Header().Get("Content-Encoding"); got != "gzip" {
		t.Fatalf("Content-Encoding = %q, want gzip", got)
	}
	if got := zipped.Header().Get("Content-Type"); got != "application/json" {
		t.Fatalf("Content-Type = %q", got)
	}
	if got := gunzip(t, zipped.Body.Bytes()); !bytes.Equal(got, plain.Body.Bytes()) {
		t.Fatalf("decompressed body differs from the plain body:\n%s\n---\n%s", got, plain.Body.Bytes())
	}
}

func TestStorefrontGzipOnlyWhenAccepted(t *testing.T) {
	s := gzipStorefront(t)
	for header, want := range map[string]string{
		"":                  "",
		"identity":          "",
		"br":                "",
		"deflate, br":       "",
		"gzip;q=0":          "",
		"br, gzip ; q=0.0":  "",
		"gzip":              "gzip",
		"GZIP":              "gzip",
		"br, gzip;q=0.5":    "gzip",
		"gzip, deflate, br": "gzip",
	} {
		rec := storefrontWith(s, header)
		if got := rec.Header().Get("Content-Encoding"); got != want {
			t.Errorf("Accept-Encoding %q: Content-Encoding = %q, want %q", header, got, want)
		}
		if !strings.Contains(rec.Header().Get("Vary"), "Accept-Encoding") {
			t.Errorf("Accept-Encoding %q: Vary = %q, want Accept-Encoding", header, rec.Header().Get("Vary"))
		}
	}
}

// atendente-mcp and publicar-mcp read the catalog with net/http's default
// transport, which asks for gzip and decompresses on its own.
func TestStorefrontGzipGoClientReadsIt(t *testing.T) {
	s := gzipStorefront(t)
	want := storefrontWith(s, "").Body.Bytes()
	srv := httptest.NewServer(http.HandlerFunc(s.handleStorefront))
	defer srv.Close()

	res, err := http.Get(srv.URL + "/api/storefront")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if !res.Uncompressed {
		t.Fatal("the Go client got the body uncompressed: the server did not send gzip")
	}
	got, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, want) {
		t.Fatalf("Go client body differs from the plain body")
	}
}
