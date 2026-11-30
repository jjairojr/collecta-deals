package main

import (
	"context"
	"errors"
	"net"
	"sync"
	"syscall"
	"testing"
	"time"
)

// gone is an address this machine does not have (documentation range).
var gone = net.ParseIP("192.0.2.7")

func echoServer(t *testing.T) string {
	t.Helper()
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			c.Close()
		}
	}()
	return ln.Addr().String()
}

func TestEgressPicksAgainWhenTheAddressIsGone(t *testing.T) {
	target := echoServer(t)
	var mu sync.Mutex
	picks := 0
	e := &egress{ip: gone, pick: func() (net.IP, error) {
		mu.Lock()
		picks++
		mu.Unlock()
		return net.ParseIP("127.0.0.1"), nil
	}}
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			c, err := e.dial("tcp4", target)
			if err != nil {
				t.Errorf("dial: %v", err)
				return
			}
			c.Close()
		}()
	}
	wg.Wait()
	if picks != 1 || !e.current().Equal(net.ParseIP("127.0.0.1")) {
		t.Fatalf("picks = %d, ip = %v", picks, e.current())
	}
}

func TestEgressKeepsTheAddressOtherwise(t *testing.T) {
	target := echoServer(t)
	cases := map[string]*egress{
		"given by hand":    {ip: gone},
		"picker fails":     {ip: gone, pick: func() (net.IP, error) { return nil, errors.New("no route") }},
		"picker has none":  {ip: gone, pick: func() (net.IP, error) { return nil, nil }},
		"picker says same": {ip: gone, pick: func() (net.IP, error) { return gone, nil }},
	}
	for name, e := range cases {
		if _, err := e.dial("tcp4", target); !errors.Is(err, syscall.EADDRNOTAVAIL) || !e.current().Equal(gone) {
			t.Errorf("%s: %v %v", name, err, e.current())
		}
	}
	// Any other failure keeps the pin: the clearance is worth something.
	e := &egress{ip: net.ParseIP("127.0.0.1"), pick: func() (net.IP, error) { t.Error("picked again"); return nil, nil }}
	if _, err := e.dial("tcp4", "127.0.0.1:1"); err == nil {
		t.Fatal("nothing listens there")
	}
	if c, err := (&egress{}).dial("tcp4", target); err != nil {
		t.Fatalf("no pin: %v", err)
	} else {
		c.Close()
	}
}

func TestListenGatewayWaitsForABusyPort(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := ln.Addr().String()
	got := make(chan error, 1)
	go func() {
		gw, err := listenGateway(context.Background(), addr, 10*time.Millisecond, nil, "tcp4", nil, nil)
		if err == nil {
			gw.close()
		}
		got <- err
	}()
	select {
	case err := <-got:
		t.Fatalf("did not wait: %v", err)
	case <-time.After(100 * time.Millisecond):
	}
	ln.Close()
	select {
	case err := <-got:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("never took the port")
	}

	busy, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer busy.Close()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := listenGateway(ctx, busy.Addr().String(), time.Hour, nil, "tcp4", nil, nil); !errors.Is(err, context.Canceled) {
		t.Fatalf("stopping does not wait: %v", err)
	}
	if _, err := listenGateway(context.Background(), "not an address", time.Hour, nil, "tcp4", nil, nil); err == nil {
		t.Fatal("other errors still exit")
	}
}
