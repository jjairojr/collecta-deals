package cardimg

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"regexp"
	"testing"
	"time"

	"opdeals/internal/httpx"
	"opdeals/internal/logx"
)

// G1216: IsMissing is true only when the art does not exist.
func TestIsMissing(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/page-no-image":
			io.WriteString(w, "<html></html>")
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	c, err := httpx.New(5 * time.Second)
	if err != nil {
		t.Fatal(err)
	}
	st := NewStore(filepath.Join(t.TempDir(), "images.json"), c, logx.New(io.Discard), regexp.MustCompile(`//cdn\.example/[^"]+\.jpg`), true)

	_, err = st.Fetch(context.Background(), "S1", "001", srv.URL+"/page-no-image")
	if !errors.Is(err, ErrNoImage) || !IsMissing(err) {
		t.Errorf("page without image: err %v, IsMissing %v, want true", err, IsMissing(err))
	}
	_, err = st.Fetch(context.Background(), "S1", "002", srv.URL+"/page-404")
	if !IsMissing(err) {
		t.Errorf("card page 404: IsMissing false (err %v)", err)
	}
	_, err = st.FetchURL(context.Background(), srv.URL+"/img-404.jpg")
	if !IsMissing(err) {
		t.Errorf("image 404: IsMissing false (err %v)", err)
	}
	for _, e := range []error{context.DeadlineExceeded, fmt.Errorf("x: %w", httpx.ErrBlocked), errors.New("connection reset")} {
		if IsMissing(e) {
			t.Errorf("IsMissing(%v) = true, want false", e)
		}
	}
}
