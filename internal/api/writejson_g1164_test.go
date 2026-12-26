package api

import (
	"bytes"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// G1164: a client that hangs up before the answer is written must not leave
// "superfluous response.WriteHeader" in the server log.

type lockedBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *lockedBuffer) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

// giveUpMidway runs h on a real server for a client that sends the request
// and hangs up (a reset, like a closed tab) before the answer is written. It
// returns what the server logged.
func giveUpMidway(t *testing.T, h http.HandlerFunc) string {
	t.Helper()
	logs := &lockedBuffer{}
	done := make(chan struct{})
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer close(done)
		select {
		case <-r.Context().Done():
		case <-time.After(5 * time.Second):
			t.Error("the server never saw the client hang up")
		}
		h(w, r)
	}))
	srv.Config.ErrorLog = log.New(logs, "", 0)
	srv.Start()
	defer srv.Close()

	conn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	fmt.Fprintf(conn, "GET /api/tracking/sold-by-snapshot?set=ALL HTTP/1.1\r\nHost: lab\r\n\r\n")
	time.Sleep(50 * time.Millisecond)
	conn.(*net.TCPConn).SetLinger(0)
	conn.Close()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("handler did not finish")
	}
	return logs.String()
}

func TestWriteJSONClientGoneNoSuperfluous(t *testing.T) {
	big := make([]string, 200_000)
	for i := range big {
		big[i] = strings.Repeat("x", 40)
	}
	logged := giveUpMidway(t, func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, big)
	})
	if strings.Contains(logged, "superfluous") {
		t.Fatalf("server log: %s", logged)
	}
}
