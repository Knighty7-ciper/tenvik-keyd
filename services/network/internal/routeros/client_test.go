package routeros

import (
	"bufio"
	"context"
	"crypto/md5"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"net"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

type fakeRouter struct {
	t        *testing.T
	listener net.Listener
	username string
	password string
	legacy   bool

	mu       sync.Mutex
	commands []string
	logins   [][]string
}

func startFakeRouter(t *testing.T, username, password string, legacy bool) *fakeRouter {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	router := &fakeRouter{t: t, listener: listener, username: username, password: password, legacy: legacy}
	go router.serve()
	t.Cleanup(func() { _ = listener.Close() })
	return router
}

func (f *fakeRouter) addr() string { return f.listener.Addr().String() }

func (f *fakeRouter) port() int {
	_, portText, err := net.SplitHostPort(f.addr())
	if err != nil {
		f.t.Fatal(err)
	}
	port, err := strconv.Atoi(portText)
	if err != nil {
		f.t.Fatal(err)
	}
	return port
}

func (f *fakeRouter) serve() {
	for {
		conn, err := f.listener.Accept()
		if err != nil {
			return
		}
		go f.handle(conn)
	}
}

func (f *fakeRouter) handle(conn net.Conn) {
	defer conn.Close()
	reader := bufio.NewReader(conn)
	for {
		words, err := readSentence(reader)
		if err != nil {
			return
		}
		if len(words) == 0 {
			continue
		}
		f.mu.Lock()
		f.commands = append(f.commands, words[0])
		f.mu.Unlock()
		switch words[0] {
		case "/login":
			f.handleLogin(conn, words)
		case "/system/resource/print":
			f.write(conn,
				[]string{"!re", "=version=6.47.9", "=board-name=hAP lite", "=uptime=1w2d3h4m5s", "=cpu-load=7", "=free-memory=12345", "=free-hdd-space=6789"},
				[]string{"!done"},
			)
		case "/system/identity/print":
			f.write(conn,
				[]string{"!re", "=name=lab-hAP-lite"},
				[]string{"!done"},
			)
		case "/interface/print":
			f.write(conn,
				[]string{"!re", "=name=ether1", "=type=ether", "=running=true", "=rx-byte=100", "=tx-byte=50"},
				[]string{"!re", "=name=bridge-hotspot", "=type=bridge", "=running=true", "=rx-byte=200", "=tx-byte=75"},
				[]string{"!done"},
			)
		case "/ip/hotspot/print":
			f.write(conn,
				[]string{"!re", "=name=hotspot1", "=interface=bridge-hotspot", "=profile=default"},
				[]string{"!done"},
			)
		case "/ip/hotspot/user/profile/print":
			f.write(conn,
				[]string{"!re", "=name=default"},
				[]string{"!re", "=name=1Mbps"},
				[]string{"!done"},
			)
		case "/ip/pool/print":
			f.write(conn,
				[]string{"!re", "=name=hs-pool-1"},
				[]string{"!done"},
			)
		case "/ip/hotspot/active/print":
			f.write(conn,
				[]string{"!re", "=user=alice", "=address=10.20.0.10", "=mac-address=AA:BB:CC:DD:EE:FF", "=bytes-in=10", "=bytes-out=20", "=uptime=1m", "=interface=bridge-hotspot"},
				[]string{"!done"},
			)
		case "/ip/dhcp-server/lease/print":
			f.write(conn,
				[]string{"!re", "=address=192.168.88.55", "=mac-address=11:22:33:44:55:66", "=host-name=laptop", "=status=bound"},
				[]string{"!done"},
			)
		case "/ppp/active/print":
			f.write(conn,
				[]string{"!re", "=name=bob", "=address=10.30.0.2", "=caller-id=AA:BB:CC:DD:EE:11", "=bytes-in=5", "=bytes-out=6", "=uptime=2m", "=interface=<pppoe-bob>"},
				[]string{"!done"},
			)
		case "/ip/neighbor/print":
			f.write(conn,
				[]string{"!re", "=address=192.168.88.55", "=mac-address=11:22:33:44:55:66", "=identity=switch-lab", "=platform=MikroTik", "=version=6.47.9"},
				[]string{"!done"},
			)
		case "/ip/arp/print":
			f.write(conn,
				[]string{"!re", "=address=192.168.88.77", "=mac-address=AA:BB:CC:DD:EE:77", "=interface=ether1"},
				[]string{"!done"},
			)
		case "/ip/address/print":
			f.write(conn,
				[]string{"!re", "=address=192.168.88.1/24", "=network=192.168.88.0", "=interface=ether1"},
				[]string{"!done"},
			)
		default:
			f.write(conn,
				[]string{"!trap", "=message=read_only_client_refused_command"},
				[]string{"!done"},
			)
		}
	}
}

func (f *fakeRouter) handleLogin(conn net.Conn, words []string) {
	f.mu.Lock()
	f.logins = append(f.logins, append([]string(nil), words...))
	f.mu.Unlock()
	args := map[string]string{}
	for _, word := range words[1:] {
		if parsed := parseAttributes([]string{word}); len(parsed) > 0 {
			for key, value := range parsed {
				args[key] = value
			}
		}
	}
	if f.legacy && args["response"] == "" {
		f.write(conn, []string{"!done", "=ret=00112233445566778899aabbccddeeff"})
		return
	}
	if f.legacy {
		challenge, _ := hex.DecodeString("00112233445566778899aabbccddeeff")
		h := md5.New()
		h.Write([]byte{0})
		h.Write([]byte(f.password))
		h.Write(challenge)
		expected := "00" + hex.EncodeToString(h.Sum(nil))
		if args["name"] == f.username && args["response"] == expected {
			f.write(conn, []string{"!done"})
			return
		}
		f.write(conn, []string{"!trap", "=message=invalid user name or password"}, []string{"!done"})
		return
	}
	if args["name"] == f.username && args["password"] == f.password {
		f.write(conn, []string{"!done"})
		return
	}
	f.write(conn, []string{"!trap", "=message=invalid user name or password (6)"}, []string{"!done"})
}

func (f *fakeRouter) write(conn net.Conn, sentences ...[]string) {
	for _, sentence := range sentences {
		if err := writeSentence(conn, sentence); err != nil {
			f.t.Logf("fake router write: %v", err)
			return
		}
	}
}

func (f *fakeRouter) recordedCommands() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.commands...)
}

func (f *fakeRouter) recordedLogins() [][]string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([][]string(nil), f.logins...)
}

func TestReadOnlyClientExecutesOnlyFixedReads(t *testing.T) {
	router := startFakeRouter(t, "readonly", "secret", false)
	client, err := NewClient(Options{
		Addr:           router.addr(),
		Username:       "readonly",
		Password:       "secret",
		Timeout:        2 * time.Second,
		AllowPlaintext: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	ctx := context.Background()
	if err := client.Connect(ctx); err != nil {
		t.Fatal(err)
	}
	resource, err := client.SystemResource(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if resource["version"] != "6.47.9" || resource["board-name"] != "hAP lite" || resource["cpu-load"] != "7" {
		t.Fatalf("unexpected resource row: %#v", resource)
	}
	identity, err := client.SystemIdentity(ctx)
	if err != nil || identity != "lab-hAP-lite" {
		t.Fatalf("identity = %q, %v", identity, err)
	}
	got := strings.Join(router.recordedCommands(), ",")
	want := "/login,/system/resource/print,/system/identity/print"
	if got != want {
		t.Fatalf("commands = %s, want %s", got, want)
	}
}

func TestWrongPasswordReturnsAuthError(t *testing.T) {
	router := startFakeRouter(t, "readonly", "correct", false)
	client, err := NewClient(Options{Addr: router.addr(), Username: "readonly", Password: "wrong", AllowPlaintext: true, Timeout: time.Second})
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	err = client.Connect(context.Background())
	var authErr *AuthError
	if !errors.As(err, &authErr) {
		t.Fatalf("Connect error = %v, want AuthError", err)
	}
	if !strings.Contains(authErr.Message, "invalid user name or password") {
		t.Fatalf("auth message = %q", authErr.Message)
	}
}

func TestLegacyChallengeLogin(t *testing.T) {
	router := startFakeRouter(t, "legacy", "legacy-secret", true)
	client, err := NewClient(Options{Addr: router.addr(), Username: "legacy", Password: "legacy-secret", AllowPlaintext: true, Timeout: time.Second})
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	if err := client.Connect(context.Background()); err != nil {
		t.Fatalf("legacy login failed: %v", err)
	}
	logins := router.recordedLogins()
	if len(logins) != 2 || !strings.HasPrefix(strings.Join(logins[1], " "), "/login =name=legacy =response=00") {
		t.Fatalf("legacy login exchange = %#v", logins)
	}
}

func TestNewClientPolicyValidation(t *testing.T) {
	base := Options{Addr: "127.0.0.1:8729", Username: "readonly", Password: "secret"}
	if _, err := NewClient(base); err == nil {
		t.Fatal("plaintext was accepted without an explicit opt-in")
	}
	withoutTLS := base
	withoutTLS.AllowPlaintext = true
	if _, err := NewClient(withoutTLS); err != nil {
		t.Fatalf("explicit plaintext opt-in rejected: %v", err)
	}
	withBadTLS := base
	withBadTLS.TLS = &tls.Config{InsecureSkipVerify: true, ServerName: "router"}
	if _, err := NewClient(withBadTLS); err == nil {
		t.Fatal("TLS without certificate verification was accepted")
	}
	withTLSNoName := base
	withTLSNoName.TLS = &tls.Config{}
	if _, err := NewClient(withTLSNoName); err == nil {
		t.Fatal("TLS without ServerName was accepted")
	}
	withTLS := base
	withTLS.TLS = &tls.Config{ServerName: "router"}
	if _, err := NewClient(withTLS); err != nil {
		t.Fatalf("valid TLS config rejected: %v", err)
	}
	noUser := withoutTLS
	noUser.Username = ""
	if _, err := NewClient(noUser); err == nil {
		t.Fatal("missing username was accepted")
	}
	badAddr := withoutTLS
	badAddr.Addr = "127.0.0.1"
	if _, err := NewClient(badAddr); err == nil {
		t.Fatal("address without port was accepted")
	}
}

func TestGatewayReadsFixedHotspotAndLiveState(t *testing.T) {
	router := startFakeRouter(t, "readonly", "secret", false)
	client, err := NewClient(Options{Addr: router.addr(), Username: "readonly", Password: "secret", Timeout: 2 * time.Second, AllowPlaintext: true})
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	ctx := context.Background()
	if err := client.Connect(ctx); err != nil {
		t.Fatal(err)
	}
	hotspot, err := client.ReadHotspotLive(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(hotspot.Interfaces) != 2 || hotspot.Interfaces[1].Name != "bridge-hotspot" || !hotspot.Interfaces[1].Running {
		t.Fatalf("interfaces = %#v", hotspot.Interfaces)
	}
	if len(hotspot.Servers) != 1 || hotspot.Servers[0].Name == nil || *hotspot.Servers[0].Name != "hotspot1" {
		t.Fatalf("servers = %#v", hotspot.Servers)
	}
	if len(hotspot.Profiles) != 2 || len(hotspot.Pools) != 1 || hotspot.ActiveSessions != 1 {
		t.Fatalf("hotspot state = %#v", hotspot)
	}
	live, err := client.ReadLive(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if live.IdentityName != "lab-hAP-lite" || live.Resource["board-name"] != "hAP lite" {
		t.Fatalf("live identity = %#v / %q", live.Resource, live.IdentityName)
	}
	if len(live.Leases) != 1 || len(live.PPPSessions) != 1 || len(live.HotspotUsers) != 1 {
		t.Fatalf("live rows = leases:%d ppp:%d hotspot:%d", len(live.Leases), len(live.PPPSessions), len(live.HotspotUsers))
	}
	if live.RxBytes != "300" || live.TxBytes != "125" {
		t.Fatalf("traffic = rx:%s tx:%s", live.RxBytes, live.TxBytes)
	}
}

func TestDiscoveryTablesFixedReads(t *testing.T) {
	router := startFakeRouter(t, "readonly", "secret", false)
	client, err := NewClient(Options{Addr: router.addr(), Username: "readonly", Password: "secret", Timeout: 2 * time.Second, AllowPlaintext: true})
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	ctx := context.Background()
	if err := client.Connect(ctx); err != nil {
		t.Fatal(err)
	}
	tables, err := client.ReadDiscoveryTables(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(tables.Neighbors) != 1 || tables.Neighbors[0]["identity"] != "switch-lab" {
		t.Fatalf("neighbors = %#v", tables.Neighbors)
	}
	if len(tables.ARP) != 1 || tables.ARP[0]["address"] != "192.168.88.77" {
		t.Fatalf("arp = %#v", tables.ARP)
	}
	if len(tables.Addresses) != 1 || tables.Addresses[0]["address"] != "192.168.88.1/24" {
		t.Fatalf("addresses = %#v", tables.Addresses)
	}
	if len(tables.Leases) != 1 || len(tables.Interfaces) != 2 {
		t.Fatalf("leases=%d interfaces=%d", len(tables.Leases), len(tables.Interfaces))
	}
}

func TestProbeApiIdentifiesRouterOsWithoutLogin(t *testing.T) {
	router := startFakeRouter(t, "readonly", "secret", false)
	if !ProbeAPI("127.0.0.1", router.port(), 500*time.Millisecond) {
		t.Fatal("RouterOS API fingerprint did not recognise the fake router")
	}
}

func TestParseRouterValues(t *testing.T) {
	uptime := ParseUptimeSeconds("1w2d3h4m5s")
	if uptime == nil || *uptime != 788645 {
		t.Fatalf("uptime = %v", uptime)
	}
	if ParseUptimeSeconds("") != nil || ParseUptimeSeconds("nonsense") != nil {
		t.Fatal("invalid uptime was parsed")
	}
	cpu := ParseInt(" 7 ")
	if cpu == nil || *cpu != 7 {
		t.Fatalf("cpu = %v", cpu)
	}
	if ParseInt("x") != nil || ParseInt("") != nil {
		t.Fatal("invalid integer was parsed")
	}
}
