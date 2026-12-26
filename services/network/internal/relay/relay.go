// Package relay is the site gateway TCP relay. It listens only on the
// gateway's WireGuard overlay address, accepts connections only from the
// Tenvik VPN edge address, and dials only the router management targets saved
// by enrollment.
package relay

import (
	"context"
	"errors"
	"io"
	"log"
	"net"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/gateway"
)

type Server struct {
	overlayIP       netip.Addr
	allowedClientIP netip.Addr
	routes          []gateway.Route
	logger          *log.Logger
	listeners       []net.Listener
	listenAddrs     map[string]netip.AddrPort
}

func isPrivateLANHost(host string) bool {
	addr, err := netip.ParseAddr(strings.TrimSpace(host))
	if err != nil {
		return false
	}
	if addr.Is4In6() {
		addr = addr.Unmap()
	}
	if addr.IsPrivate() || addr.IsLoopback() || addr.IsLinkLocalUnicast() {
		return true
	}
	if addr.Is4() {
		b := addr.As4()
		return b[0] == 100 && b[1] >= 64 && b[1] <= 127
	}
	return false
}

func New(overlayIP, allowedClientIP string, routes []gateway.Route, logger *log.Logger) (*Server, error) {
	overlay, err := netip.ParseAddr(strings.TrimSpace(overlayIP))
	if err != nil || !overlay.Is4() {
		return nil, errors.New("relay overlay address must be IPv4")
	}
	allowed, err := netip.ParseAddr(strings.TrimSpace(allowedClientIP))
	if err != nil || !allowed.Is4() {
		return nil, errors.New("relay allowed client address must be IPv4")
	}
	if len(routes) == 0 {
		return nil, errors.New("relay needs at least one route")
	}
	if logger == nil {
		logger = log.Default()
	}
	s := &Server{
		overlayIP:       overlay,
		allowedClientIP: allowed,
		routes:          append([]gateway.Route(nil), routes...),
		logger:          logger,
		listenAddrs:     make(map[string]netip.AddrPort, len(routes)),
	}
	seenPorts := map[int]struct{}{}
	for _, route := range routes {
		if _, exists := seenPorts[route.ListenPort]; exists {
			s.closeListeners()
			return nil, errors.New("relay routes contain a duplicate listen port")
		}
		seenPorts[route.ListenPort] = struct{}{}
		if route.ListenPort < 1 || route.ListenPort > 65535 {
			s.closeListeners()
			return nil, errors.New("relay listen port is invalid")
		}
		if !isPrivateLANHost(route.TargetHost) || route.TargetPort < 1 || route.TargetPort > 65535 {
			s.closeListeners()
			return nil, errors.New("relay target must be a private LAN host and valid port")
		}
		addr := net.JoinHostPort(overlay.String(), strconv.Itoa(route.ListenPort))
		listener, err := net.Listen("tcp", addr)
		if err != nil {
			s.closeListeners()
			return nil, err
		}
		s.listeners = append(s.listeners, listener)
		tcpAddr, _ := listener.Addr().(*net.TCPAddr)
		if tcpAddr != nil {
			s.listenAddrs[route.RouteID] = tcpAddr.AddrPort()
		}
	}
	return s, nil
}

func (s *Server) closeListeners() {
	for _, listener := range s.listeners {
		_ = listener.Close()
	}
}

// ListenAddr returns the bound address for a route, useful for tests and
// diagnostics when the relay binds a concrete overlay address and port.
func (s *Server) ListenAddr(routeID string) (netip.AddrPort, bool) {
	addr, ok := s.listenAddrs[routeID]
	return addr, ok
}

func (s *Server) Serve(ctx context.Context) error {
	var wg sync.WaitGroup
	for index, listener := range s.listeners {
		route := s.routes[index]
		wg.Add(1)
		go func(listener net.Listener, route gateway.Route) {
			defer wg.Done()
			for {
				conn, err := listener.Accept()
				if err != nil {
					if ctx.Err() != nil || errors.Is(err, net.ErrClosed) {
						return
					}
					s.logger.Printf("relay accept failed for route %s: %v", route.RouteID, err)
					return
				}
				if !s.allowedSource(conn.RemoteAddr()) {
					_ = conn.Close()
					s.logger.Printf("relay rejected a connection from outside the Tenvik VPN edge")
					continue
				}
				go s.handle(ctx, conn, route)
			}
		}(listener, route)
	}
	<-ctx.Done()
	s.closeListeners()
	wg.Wait()
	return nil
}

func (s *Server) allowedSource(addr net.Addr) bool {
	tcpAddr, ok := addr.(*net.TCPAddr)
	if !ok || tcpAddr.IP == nil {
		return false
	}
	ip, ok := netip.AddrFromSlice(tcpAddr.IP)
	if !ok {
		return false
	}
	if ip.Is4In6() {
		ip = ip.Unmap()
	}
	return ip == s.allowedClientIP
}

func (s *Server) handle(ctx context.Context, conn net.Conn, route gateway.Route) {
	defer conn.Close()
	target := net.JoinHostPort(route.TargetHost, strconv.Itoa(route.TargetPort))
	dialer := net.Dialer{Timeout: 5 * time.Second}
	upstream, err := dialer.DialContext(ctx, "tcp", target)
	if err != nil {
		s.logger.Printf("relay could not reach router %s: %v", route.RouterID, err)
		return
	}
	defer upstream.Close()

	go func() {
		_, _ = io.Copy(upstream, conn)
		if tcp, ok := upstream.(*net.TCPConn); ok {
			_ = tcp.CloseWrite()
		}
	}()
	_, _ = io.Copy(conn, upstream)
	if tcp, ok := conn.(*net.TCPConn); ok {
		_ = tcp.CloseWrite()
	}
}
