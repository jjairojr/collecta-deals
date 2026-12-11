package main

import (
	"context"
	"errors"
	"net"
	"sync"
	"syscall"
	"time"

	"opdeals/internal/logx"
)

// portWait is how long to wait before trying a busy port again.
const portWait = time.Minute

// egress is the address every request leaves from. Cloudflare ties the clearance
// to it, so it is pinned; but when the machine loses it (the ISP changed the
// prefix), every dial would fail until a restart. Then, and only then, it is
// picked again: the clearance of the old address is lost anyway, and the scraper
// earns a new one on the next block.
type egress struct {
	mu   sync.Mutex
	ip   net.IP
	pick func() (net.IP, error) // nil: never picked again
	log  *logx.Logger
}

func (e *egress) current() net.IP {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.ip
}

func dialFrom(ip net.IP, network, target string) (net.Conn, error) {
	d := &net.Dialer{Timeout: 20 * time.Second}
	if ip != nil {
		d.LocalAddr = &net.TCPAddr{IP: ip}
	}
	return d.Dial(network, target)
}

func (e *egress) dial(network, target string) (net.Conn, error) {
	used := e.current()
	conn, err := dialFrom(used, network, target)
	if err == nil || used == nil || !errors.Is(err, syscall.EADDRNOTAVAIL) {
		return conn, err
	}
	next := e.replace(used)
	if next.Equal(used) {
		return nil, err
	}
	return dialFrom(next, network, target)
}

// replace picks a new address for one that is gone and returns the one to use.
// Concurrent dials that failed with the same address pick only once.
func (e *egress) replace(gone net.IP) net.IP {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.pick == nil || !e.ip.Equal(gone) {
		return e.ip
	}
	next, err := e.pick()
	if err != nil || next == nil || next.Equal(gone) {
		return e.ip
	}
	e.ip = next
	if e.log != nil {
		e.log.Printf("pinned address is gone; pinning egress to %s", next)
	}
	return next
}

// listenGateway waits for a busy port instead of exiting: launchd would start the
// program again every ten seconds, for days, while another copy holds it.
func listenGateway(ctx context.Context, addr string, wait time.Duration, hosts []string, network string, source *egress, log *logx.Logger) (*gateway, error) {
	warned := false
	for {
		gw, err := newGateway(addr, hosts, network, source, log)
		if err == nil || !errors.Is(err, syscall.EADDRINUSE) {
			return gw, err
		}
		if !warned && log != nil {
			log.Printf("%s is in use by another program; waiting for it (checking every %s)", addr, wait)
			warned = true
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(wait):
		}
	}
}
