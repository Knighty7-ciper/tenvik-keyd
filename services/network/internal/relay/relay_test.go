package relay

import (
	"context"
	"io"
	"net"
	"strconv"
	"sync/atomic"
	"testing"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/gateway"
)

func freeRelayPort(t *testing.T) int {
	t.Helper()
	for port := 25000; port < 25100; port++ {
		listener, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)))
		if err == nil {
			_ = listener.Close()
			return port
		}
	}
	t.Fatal("could not find a free relay port")
	return 0
}

func startEchoTarget(t *testing.T) (string, int, *atomic.Int32) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	var accepted atomic.Int32
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			accepted.Add(1)
			go func() {
				defer conn.Close()
				buf := make([]byte, 4)
				if _, err := io.ReadFull(conn, buf); err != nil {
					return
				}
				_, _ = conn.Write([]byte("pong"))
			}()
		}
	}()
	addr := listener.Addr().(*net.TCPAddr)
	return addr.IP.String(), addr.Port, &accepted
}

func TestRelayForwardsAllowedSourceToConfiguredTarget(t *testing.T) {
	host, targetPort, accepted := startEchoTarget(t)
	port := freeRelayPort(t)
	route := gateway.Route{
		RouteID: "route-1", RouterID: "router-1", ListenPort: port,
		TargetHost: host, TargetPort: targetPort,
	}
	server, err := New("127.0.0.1", "127.0.0.1", []gateway.Route{route}, nil)
	if err != nil {
		t.Fatal(err)
	}
	addr, ok := server.ListenAddr("route-1")
	if !ok {
		t.Fatal("relay did not record its listen address")
	}
	ctx, cancel := context.WithCancel(context.Background())
	serveDone := make(chan error, 1)
	go func() { serveDone <- server.Serve(ctx) }()
	defer func() {
		cancel()
		select {
		case <-serveDone:
		case <-time.After(3 * time.Second):
			t.Error("relay Serve did not stop")
		}
	}()

	conn, err := net.DialTimeout("tcp", addr.String(), 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(2 * time.Second))
	if _, err := conn.Write([]byte("ping")); err != nil {
		t.Fatal(err)
	}
	reply := make([]byte, 4)
	if _, err := io.ReadFull(conn, reply); err != nil {
		t.Fatal(err)
	}
	if string(reply) != "pong" {
		t.Fatalf("relay reply = %q", reply)
	}
	if accepted.Load() != 1 {
		t.Fatalf("target accepted %d connections, want 1", accepted.Load())
	}
}

func TestRelayRejectsSourceOutsideVPNServerIP(t *testing.T) {
	host, targetPort, accepted := startEchoTarget(t)
	port := freeRelayPort(t)
	route := gateway.Route{
		RouteID: "route-1", RouterID: "router-1", ListenPort: port,
		TargetHost: host, TargetPort: targetPort,
	}
	server, err := New("127.0.0.1", "127.0.0.2", []gateway.Route{route}, nil)
	if err != nil {
		t.Fatal(err)
	}
	addr, _ := server.ListenAddr("route-1")
	ctx, cancel := context.WithCancel(context.Background())
	serveDone := make(chan error, 1)
	go func() { serveDone <- server.Serve(ctx) }()
	defer func() {
		cancel()
		<-serveDone
	}()

	conn, err := net.DialTimeout("tcp", addr.String(), 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(2 * time.Second))
	buf := make([]byte, 1)
	if _, err := conn.Read(buf); err == nil {
		t.Fatal("connection from an unexpected source was not rejected")
	}
	time.Sleep(50 * time.Millisecond)
	if accepted.Load() != 0 {
		t.Fatalf("target accepted %d connections from a rejected source", accepted.Load())
	}
}

func TestRelayValidation(t *testing.T) {
	valid := gateway.Route{RouteID: "r", RouterID: "n", ListenPort: freeRelayPort(t), TargetHost: "192.168.50.1", TargetPort: 8728}
	if _, err := New("fd00::1", "100.64.0.1", []gateway.Route{valid}, nil); err == nil {
		t.Fatal("IPv6 overlay was accepted")
	}
	if _, err := New("127.0.0.1", "127.0.0.1", nil, nil); err == nil {
		t.Fatal("empty routes were accepted")
	}
	duplicate := valid
	duplicate.RouteID = "r2"
	if _, err := New("127.0.0.1", "127.0.0.1", []gateway.Route{valid, duplicate}, nil); err == nil {
		t.Fatal("duplicate listen ports were accepted")
	}
	publicTarget := valid
	publicTarget.ListenPort = valid.ListenPort + 1
	publicTarget.TargetHost = "8.8.8.8"
	if _, err := New("127.0.0.1", "127.0.0.1", []gateway.Route{publicTarget}, nil); err == nil {
		t.Fatal("public relay target was accepted")
	}
	badPort := valid
	badPort.ListenPort = 0
		if _, err := New("127.0.0.1", "127.0.0.1", []gateway.Route{badPort}, nil); err == nil {
		t.Fatal("listen port 0 was accepted")
	}
}
