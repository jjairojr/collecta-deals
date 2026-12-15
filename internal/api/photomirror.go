package api

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// G530: a seller can paste a product photo from any store (eBay, GEM, Central…)
// and the catalog used to hand that address straight to the buyer's browser. The
// photo then loaded from a site we do not control: slow, without our WebP resize,
// and gone the day that store moves the file. photoMirror copies each such photo
// once into the item-photos folder and the catalog points at the copy. The ledger
// keeps the original address: the copy is a cache, never a data change.

// photoMirrorSkip lists hosts the storefront's /foto route already proxies and
// resizes (storefront/lib/photo.ts EXTERNAL_PHOTO_HOSTS): copying them would only
// spend disk on photos that are fine today.
var photoMirrorSkip = map[string]bool{
	"repositorio.sbrauble.com": true,
	"http2.mlstatic.com":       true,
}

// photoMirrorRetry is how long a failed copy waits before the catalog tries it
// again, so a dead link costs one request per hour, not one per catalog read.
const photoMirrorRetry = time.Hour

const photoMirrorTimeout = 20 * time.Second

type photoMirror struct {
	mu     sync.Mutex
	copies map[string]string    // original URL -> /api/item-photos/<file>
	tried  map[string]time.Time // original URL -> last failed or running attempt
	client *http.Client         // nil = default client with photoMirrorTimeout
}

// mirrorFileBase names the copy of raw. The hash keeps one file per address
// across restarts, so a copy made before a deploy is found again after it.
func mirrorFileBase(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return "ext-" + hex.EncodeToString(sum[:8])
}

// mirrorCandidate reports whether raw is an outside photo worth copying.
func mirrorCandidate(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host == "" {
		return false
	}
	return !photoMirrorSkip[u.Hostname()]
}

// mirroredPhotoURL returns our copy of an outside photo when there is one. When
// there is not, it returns raw unchanged and starts the copy in the background:
// the next catalog read (the site revalidates every minute) gets our address.
// Relative URLs, our own photos and proxied hosts come back untouched.
func (s *Server) mirroredPhotoURL(raw string) string {
	if s.PhotoDir == "" || !mirrorCandidate(raw) {
		return raw
	}
	m := &s.photoMirror
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.copies == nil {
		m.copies = map[string]string{}
		m.tried = map[string]time.Time{}
	}
	if own, ok := m.copies[raw]; ok {
		return own
	}
	base := mirrorFileBase(raw)
	for _, ext := range []string{".jpg", ".png", ".webp"} {
		if _, err := os.Stat(filepath.Join(s.PhotoDir, base+ext)); err == nil {
			own := itemPhotosPath + base + ext
			m.copies[raw] = own
			return own
		}
	}
	if last, ok := m.tried[raw]; ok && time.Since(last) < photoMirrorRetry {
		return raw
	}
	m.tried[raw] = time.Now()
	s.goBackground(func() { s.copyOutsidePhoto(raw, base) }, func(r any) {
		fmt.Fprintf(os.Stderr, "photo mirror panic: %v\n", r)
	})
	return raw
}

// copyOutsidePhoto downloads raw and saves it as base+ext in PhotoDir. It keeps
// the same limits as an upload: 10 MB, jpeg, png or webp. The file is written
// under a temporary name and renamed, so a half-written copy is never served.
func (s *Server) copyOutsidePhoto(raw, base string) {
	own, err := s.fetchOutsidePhoto(raw, base)
	m := &s.photoMirror
	m.mu.Lock()
	defer m.mu.Unlock()
	if err != nil {
		fmt.Fprintf(os.Stderr, "photo mirror: %s: %v\n", raw, err)
		return
	}
	m.copies[raw] = own
	delete(m.tried, raw)
}

var errMirrorNotImage = errors.New("not a jpeg, png or webp")

func (s *Server) fetchOutsidePhoto(raw, base string) (string, error) {
	client := s.photoMirror.client
	if client == nil {
		client = &http.Client{Timeout: photoMirrorTimeout}
	}
	ctx, cancel := context.WithTimeout(context.Background(), photoMirrorTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, raw, nil)
	if err != nil {
		return "", err
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxPhotoBytes+1))
	if err != nil {
		return "", err
	}
	if len(body) > maxPhotoBytes {
		return "", errors.New("photo larger than 10 MB")
	}
	ext, ok := photoExt[http.DetectContentType(body)]
	if !ok {
		return "", errMirrorNotImage
	}
	name := base + ext
	tmp, err := os.CreateTemp(s.PhotoDir, ".mirror-*")
	if err != nil {
		return "", err
	}
	if _, err := tmp.Write(body); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return "", err
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmp.Name())
		return "", err
	}
	if err := os.Chmod(tmp.Name(), 0o644); err != nil {
		os.Remove(tmp.Name())
		return "", err
	}
	if err := os.Rename(tmp.Name(), filepath.Join(s.PhotoDir, name)); err != nil {
		os.Remove(tmp.Name())
		return "", err
	}
	return itemPhotosPath + name, nil
}
