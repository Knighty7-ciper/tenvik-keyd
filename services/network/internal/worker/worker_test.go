package worker

import (
	"bufio"
	"context"
	"io"
	"net"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/model"
	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
)

const workerTestKey = "0000000000000000000000000000000000000000000000000000000000000000"

type fakeRepo struct {
	tenants []string
	targets map[string][]model.ProbeTarget
	records []model.ProbeRecord
}

func (f *fakeRepo) ListTenantIDs(context.Context) ([]string, error) {
	return append([]string(nil), f.tenants...), nil
}

func (f *fakeRepo) ListProbeTargets(_ context.Context, tenantID string) ([]model.ProbeTarget, error) {
	return append([]model.ProbeTarget(nil), f.targets[tenantID]...), nil
}

func (f *fakeRepo) RecordProbe(_ context.Context, record model.ProbeRecord) error {
	f.records = append(f.records, record)
	return nil
}

func writeTestSentence(conn net.Conn, words ...string) error {
	var payload []byte
	for _, word := range words {
		length := len(word)
		if length < 0x80 {
			payload = append(payload, byte(length))
		} else {
			payload = append(payload, byte(length>>8)|0x80, byte(length))
		}
		payload = append(payload, word...)
	}
	payload = append(payload, 0)
	_, err := conn.Write(payload)
	return err
}

func readTestSentence(reader *bufio.Reader) ([]string, error) {
	var words []string
	for {
		first, err := reader.ReadByte()
		if err != nil {
			return nil, err
		}
		var length int
		if first&0x80 == 0 {
			length = int(first)
		} else {
			second, err := reader.ReadByte()
			if err != nil {
				return nil, err
			}
			length = int(first&0x3f)<<8 | int(second)
		}
		if length == 0 {
			if len(words) == 0 {
				continue
			}
			return words, nil
		}
		buf := make([]byte, length)
		if _, err := io.ReadFull(reader, buf); err != nil {
			return nil, err
		}
		words = append(words, string(buf))
	}
}

type fakeRouterServer struct {
	t        *testing.T
	listener net.Listener

	mu          sync.Mutex
	commands    []string
	connections int
	username    string
	password    string
}

func startWorkerFakeRouter(t *testing.T, username, password string) *fakeRouterServer {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	server := &fakeRouterServer{t: t, listener: listener, username: username, password: password}
	go server.serve()
	t.Cleanup(func() { _ = listener.Close() })
	return server
}

func (s *fakeRouterServer) port() int {
	return s.listener.Addr().(*net.TCPAddr).Port
}

func (s *fakeRouterServer) serve() {
	for {
		conn, err := s.listener.Accept()
		if err != nil {
			return
		}
		go s.handle(conn)
	}
}

func (s *fakeRouterServer) handle(conn net.Conn) {
	defer conn.Close()
	s.mu.Lock()
	s.connections++
	s.mu.Unlock()
	reader := bufio.NewReader(conn)
	for {
		words, err := readTestSentence(reader)
		if err != nil || len(words) == 0 {
			return
		}
		s.mu.Lock()
		s.commands = append(s.commands, words[0])
		s.mu.Unlock()
		switch words[0] {
		case "/login":
			name, password := "", ""
			for _, word := range words[1:] {
				if strings.HasPrefix(word, "=name=") {
					name = strings.TrimPrefix(word, "=name=")
				}
				if strings.HasPrefix(word, "=password=") {
					password = strings.TrimPrefix(word, "=password=")
				}
			}
			if name == s.username && password == s.password {
				_ = writeTestSentence(conn, "!done")
			} else {
				_ = writeTestSentence(conn, "!trap", "=message=invalid user name or password")
				_ = writeTestSentence(conn, "!done")
			}
		case "/system/resource/print":
			_ = writeTestSentence(conn, "!re", "=version=6.47.9", "=board-name=hAP lite", "=uptime=1w2d3h4m5s", "=cpu-load=7", "=free-memory=12345", "=free-hdd-space=6789")
			_ = writeTestSentence(conn, "!done")
		case "/system/identity/print":
			_ = writeTestSentence(conn, "!re", "=name=lab-hAP-lite")
			_ = writeTestSentence(conn, "!done")
		default:
			_ = writeTestSentence(conn, "!trap", "=message=unexpected_command")
			_ = writeTestSentence(conn, "!done")
		}
	}
}

func (s *fakeRouterServer) snapshot() (connections int, commands []string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.connections, append([]string(nil), s.commands...)
}

func TestWorkerReadsEnrolledRouterAndSkipsConnectorBound(t *testing.T) {
	router := startWorkerFakeRouter(t, "readonly", "router-secret")
	tenantID := "11111111-1111-4111-8111-111111111111"
	box, err := secure.NewBox(workerTestKey)
	if err != nil {
		t.Fatal(err)
	}
	encrypted, err := box.Encrypt("router-secret", secure.SecretContext(tenantID, "router_password"))
	if err != nil {
		t.Fatal(err)
	}
	repo := &fakeRepo{
		tenants: []string{tenantID},
		targets: map[string][]model.ProbeTarget{
			tenantID: {
				{
					TenantID:       tenantID,
					NasDeviceID:    "22222222-2222-4222-8222-222222222222",
					Name:           "lab-router",
					OverlayIP:      "127.0.0.1",
					OverlayPort:    router.port(),
					RouterHost:     "192.168.50.1",
					APIPort:        8728,
					RouterUsername: "readonly",
					RouterPassword: encrypted,
					RouterIsActive: true,
				},
				{
					TenantID:       tenantID,
					NasDeviceID:    "33333333-3333-4333-8333-333333333333",
					Name:           "existing-connector-router",
					OverlayIP:      "127.0.0.1",
					OverlayPort:    router.port(),
					RouterUsername: "readonly",
					RouterPassword: encrypted,
					ConnectorBound: true,
					RouterIsActive: true,
				},
				{
					TenantID:       tenantID,
					NasDeviceID:    "44444444-4444-4444-8444-444444444444",
					Name:           "inactive-router",
					OverlayIP:      "127.0.0.1",
					OverlayPort:    router.port(),
					RouterUsername: "readonly",
					RouterPassword: encrypted,
					RouterIsActive: false,
				},
			},
		},
	}
	env := map[string]string{"ROUTEROS_API_ALLOW_PLAINTEXT": "true"}
	probeWorker, err := New(Options{
		Repository: repo,
		Box:        box,
		Env:        func(key string) string { return env[key] },
		Timeout:    time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	summary, err := probeWorker.Tick(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if summary.Tenants != 1 || summary.Probed != 1 || summary.Healthy != 1 || summary.Unhealthy != 0 || summary.Skipped != 1 {
		t.Fatalf("unexpected summary: %+v", summary)
	}
	if len(repo.records) != 1 {
		t.Fatalf("recorded %d probes, want 1", len(repo.records))
	}
	record := repo.records[0]
	if !record.OK || record.HealthStatus != "online" || record.HealthError != "" {
		t.Fatalf("unexpected health record: %+v", record)
	}
	if record.Version != "6.47.9" || record.Model != "hAP lite" || record.RouterIdentity != "lab-hAP-lite" {
		t.Fatalf("unexpected router details: %+v", record)
	}
	if record.CPU == nil || *record.CPU != 7 || record.Memory == nil || *record.Memory != 12345 || record.FreeDiskKb == nil || *record.FreeDiskKb != 6789 {
		t.Fatalf("unexpected numeric readings: %+v", record)
	}
	if record.UptimeSeconds == nil || *record.UptimeSeconds != 788645 {
		t.Fatalf("uptime = %v", record.UptimeSeconds)
	}
	connections, commands := router.snapshot()
	if connections != 1 {
		t.Fatalf("router connections = %d, want 1 (connector-bound and inactive routers must not be contacted)", connections)
	}
	wantCommands := "/login,/system/resource/print,/system/identity/print"
	if strings.Join(commands, ",") != wantCommands {
		t.Fatalf("commands = %v, want %s", commands, wantCommands)
	}
}

func TestWorkerRecordsAuthFailureAsUnknown(t *testing.T) {
	router := startWorkerFakeRouter(t, "readonly", "correct-password")
	tenantID := "11111111-1111-4111-8111-111111111111"
	box, err := secure.NewBox(workerTestKey)
	if err != nil {
		t.Fatal(err)
	}
	encrypted, err := box.Encrypt("wrong-password", secure.SecretContext(tenantID, "router_password"))
	if err != nil {
		t.Fatal(err)
	}
	repo := &fakeRepo{
		tenants: []string{tenantID},
		targets: map[string][]model.ProbeTarget{tenantID: {{
			TenantID:       tenantID,
			NasDeviceID:    "22222222-2222-4222-8222-222222222222",
			Name:           "lab-router",
			OverlayIP:      "127.0.0.1",
			OverlayPort:    router.port(),
			APIPort:        8728,
			RouterUsername: "readonly",
			RouterPassword: encrypted,
			RouterIsActive: true,
		}}},
	}
	probeWorker, err := New(Options{
		Repository: repo,
		Box:        box,
		Env: func(key string) string {
			if key == "ROUTEROS_API_ALLOW_PLAINTEXT" {
				return "true"
			}
			return ""
		},
		Timeout: time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	summary, err := probeWorker.Tick(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if summary.Unhealthy != 1 || summary.Healthy != 0 || len(repo.records) != 1 {
		t.Fatalf("unexpected summary/records: %+v / %#v", summary, repo.records)
	}
	record := repo.records[0]
	if record.OK || record.HealthStatus != "unknown" || !strings.Contains(record.HealthError, "login failed") {
		t.Fatalf("unexpected auth failure record: %+v", record)
	}
}

func TestWorkerRefusesPlaintextWithoutOptIn(t *testing.T) {
	router := startWorkerFakeRouter(t, "readonly", "router-secret")
	tenantID := "11111111-1111-4111-8111-111111111111"
	box, err := secure.NewBox(workerTestKey)
	if err != nil {
		t.Fatal(err)
	}
	encrypted, err := box.Encrypt("router-secret", secure.SecretContext(tenantID, "router_password"))
	if err != nil {
		t.Fatal(err)
	}
	repo := &fakeRepo{
		tenants: []string{tenantID},
		targets: map[string][]model.ProbeTarget{tenantID: {{
			TenantID:       tenantID,
			NasDeviceID:    "22222222-2222-4222-8222-222222222222",
			Name:           "lab-router",
			OverlayIP:      "127.0.0.1",
			OverlayPort:    router.port(),
			APIPort:        8728,
			RouterUsername: "readonly",
			RouterPassword: encrypted,
			RouterIsActive: true,
		}}},
	}
	probeWorker, err := New(Options{
		Repository: repo,
		Box:        box,
		Env:        func(string) string { return "" },
		Timeout:    time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	summary, err := probeWorker.Tick(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if summary.Unhealthy != 1 || len(repo.records) != 1 {
		t.Fatalf("unexpected summary/records: %+v / %#v", summary, repo.records)
	}
	record := repo.records[0]
	if record.OK || record.HealthStatus != "unknown" || !strings.Contains(record.HealthError, "Plaintext RouterOS API is disabled") {
		t.Fatalf("unexpected policy failure record: %+v", record)
	}
	connections, _ := router.snapshot()
	if connections != 0 {
		t.Fatalf("router was contacted %d time(s) despite disabled plaintext policy", connections)
	}
}

func TestWorkerMissingCredentialsDoesNotContactRouter(t *testing.T) {
	tenantID := "11111111-1111-4111-8111-111111111111"
	box, err := secure.NewBox(workerTestKey)
	if err != nil {
		t.Fatal(err)
	}
	repo := &fakeRepo{
		tenants: []string{tenantID},
		targets: map[string][]model.ProbeTarget{tenantID: {{
			TenantID:       tenantID,
			NasDeviceID:    "22222222-2222-4222-8222-222222222222",
			Name:           "unconfigured-router",
			OverlayIP:      "127.0.0.1",
			OverlayPort:    20000,
			APIPort:        8728,
			RouterIsActive: true,
		}}},
	}
	probeWorker, err := New(Options{
		Repository: repo,
		Box:        box,
		Env:        func(string) string { return "" },
		Timeout:    time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	summary, err := probeWorker.Tick(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if summary.Unhealthy != 1 || len(repo.records) != 1 {
		t.Fatalf("unexpected summary/records: %+v / %#v", summary, repo.records)
	}
	if !strings.Contains(repo.records[0].HealthError, "no RouterOS credentials") {
		t.Fatalf("unexpected record: %+v", repo.records[0])
	}
}

func TestWorkerRejectsTLSWithoutTrustedCA(t *testing.T) {
	tenantID := "11111111-1111-4111-8111-111111111111"
	box, err := secure.NewBox(workerTestKey)
	if err != nil {
		t.Fatal(err)
	}
	encrypted, err := box.Encrypt("router-secret", secure.SecretContext(tenantID, "router_password"))
	if err != nil {
		t.Fatal(err)
	}
	repo := &fakeRepo{
		tenants: []string{tenantID},
		targets: map[string][]model.ProbeTarget{tenantID: {{
			TenantID:       tenantID,
			NasDeviceID:    "22222222-2222-4222-8222-222222222222",
			Name:           "tls-router",
			OverlayIP:      "127.0.0.1",
			OverlayPort:    20000,
			RouterHost:     "192.168.50.1",
			APIPort:        8729,
			RouterUsername: "readonly",
			RouterPassword: encrypted,
			RouterIsActive: true,
		}}},
	}
	probeWorker, err := New(Options{
		Repository: repo,
		Box:        box,
		Env:        func(string) string { return "" },
		Timeout:    time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	summary, err := probeWorker.Tick(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if summary.Unhealthy != 1 || !strings.Contains(repo.records[0].HealthError, "ROUTEROS_API_CA") {
		t.Fatalf("unexpected summary/records: %+v / %#v", summary, repo.records)
	}
}
