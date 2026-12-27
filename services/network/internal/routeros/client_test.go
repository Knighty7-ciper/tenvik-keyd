package routeros

import (
	"bufio"
	"context"
	"crypto/md5"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"net"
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
