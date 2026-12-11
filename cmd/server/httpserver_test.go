package main

import (
	"bufio"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"
)

const testHeaderTimeout = 200 * time.Millisecond

func startServer(t *testing.T, handler http.Handler) string {
	t.Helper()
	srv := newHTTPServer("", handler)
	if srv.ReadHeaderTimeout != headerTimeout {
		t.Fatalf("ReadHeaderTimeout = %s, want %s", srv.ReadHeaderTimeout, headerTimeout)
	}
	srv.ReadHeaderTimeout = testHeaderTimeout
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go srv.Serve(ln)
	t.Cleanup(func() { srv.Close() })
	return ln.Addr().String()
}

func dial(t *testing.T, addr string) net.Conn {
	t.Helper()
	conn, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	conn.SetDeadline(time.Now().Add(10 * testHeaderTimeout))
	return conn
}

func TestSlowHeaderIsCut(t *testing.T) {
	called := false
	addr := startServer(t, http.HandlerFunc(func(http.ResponseWriter, *http.Request) { called = true }))
	conn := dial(t, addr)

	fmt.Fprint(conn, "GET / HTTP/1.1\r\nHost: painel\r\nX-Lento: ")
	// O servidor tem que fechar a conexão; se ela seguir aberta, a leitura estoura o prazo.
	if _, err := io.ReadAll(conn); err != nil {
		t.Fatalf("connection still open past the header timeout: %v", err)
	}
	if called {
		t.Fatal("handler ran without a complete header")
	}
}

func TestSlowBodyIsNotCut(t *testing.T) {
	addr := startServer(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		fmt.Fprint(w, len(body))
	}))
	conn := dial(t, addr)

	const chunks = 5
	fmt.Fprintf(conn, "POST /foto HTTP/1.1\r\nHost: painel\r\nConnection: close\r\nContent-Length: %d\r\n\r\n", chunks*4)
	for range chunks {
		time.Sleep(testHeaderTimeout / 2)
		fmt.Fprint(conn, "foto")
	}
	if got := readBody(t, conn); got != fmt.Sprint(chunks*4) {
		t.Fatalf("body = %q, want %d bytes received", got, chunks*4)
	}
}

func TestSlowResponseIsNotCut(t *testing.T) {
	addr := startServer(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		time.Sleep(3 * testHeaderTimeout)
		fmt.Fprint(w, strings.Repeat("x", 10))
	}))
	conn := dial(t, addr)

	fmt.Fprint(conn, "GET /lenta HTTP/1.1\r\nHost: painel\r\nConnection: close\r\n\r\n")
	if got := readBody(t, conn); got != strings.Repeat("x", 10) {
		t.Fatalf("body = %q, want the whole slow response", got)
	}
}

func readBody(t *testing.T, conn net.Conn) string {
	t.Helper()
	res, err := http.ReadResponse(bufio.NewReader(conn), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status %d: %s", res.StatusCode, body)
	}
	return string(body)
}
