package httpx

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// G1216: IsNotFound separates "does not exist" (404, 410) from a failing
// origin, so /api/card-image can answer 404 only for missing art.
func TestIsNotFound(t *testing.T) {
	for code, want := range map[int]bool{
		http.StatusNotFound:            true,
		http.StatusGone:                true,
		http.StatusInternalServerError: false,
		http.StatusBadGateway:          false,
		http.StatusForbidden:           false,
	} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(code) }))
		c, err := New(5 * time.Second)
		if err != nil {
			t.Fatal(err)
		}
		c.retries = 1
		_, err = c.Get(context.Background(), srv.URL)
		srv.Close()
		if err == nil {
			t.Fatalf("%d: no error", code)
		}
		if got := IsNotFound(err); got != want {
			t.Errorf("%d: IsNotFound = %v, want %v (err %v)", code, got, want, err)
		}
	}
	for _, err := range []error{nil, context.DeadlineExceeded, errors.New("status 404")} {
		if IsNotFound(err) {
			t.Errorf("IsNotFound(%v) = true, want false: only a real 404/410 answer counts", err)
		}
	}
}
