package api

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestPanelFiles(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	const page, script = "<html>painel</html>", "export default 1"
	for name, body := range map[string]string{"index.html": page, "assets/Tela-novo.js": script} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	h := New(dir, map[string]*GameStack{}, "", nil, nil, nil, false, "chave").Handler()

	cases := []struct {
		name, path, cache, body string
		status                  int
	}{
		{"arquivo que saiu na troca de versão", "/assets/Tela-velho.js", "no-store", "404 page not found\n", http.StatusNotFound},
		{"arquivo que existe", "/assets/Tela-novo.js", "", script, http.StatusOK},
		{"início do painel", "/", "no-store", page, http.StatusOK},
		{"rota do painel", "/compras", "no-store", page, http.StatusOK},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			w := httptest.NewRecorder()
			h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, c.path, nil))
			if w.Code != c.status || w.Body.String() != c.body {
				t.Errorf("%s = %d %q, esperado %d %q", c.path, w.Code, w.Body.String(), c.status, c.body)
			}
			if got := w.Header().Get("Cache-Control"); got != c.cache {
				t.Errorf("%s Cache-Control = %q, esperado %q", c.path, got, c.cache)
			}
		})
	}
}
