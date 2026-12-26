package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
)

const gatewayTestToken = "tnv_vpn_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"

type enrollServerResult struct {
	requests int
}

func startEnrollServer(t *testing.T, mutate func(*EnrollResponse)) (*httptest.Server, *enrollServerResult) {
	t.Helper()
	serverPublic, _, err := secure.NewWireGuardKeypair()
	if err != nil {
		t.Fatal(err)
	}
	psk, err := secure.RandomKeyBase64()
	if err != nil {
		t.Fatal(err)
	}
	result := &enrollServerResult{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		result.requests++
		if r.Method != http.MethodPost || r.URL.Path != "/v1/site-vpn/enroll" {
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("Authorization") != "Bearer "+gatewayTestToken {
			http.Error(w, `{"error":"invalid_enrollment_token"}`, http.StatusUnauthorized)
			return
		}
		var body struct {
			GatewayName string `json:"gatewayName"`
			PublicKey   string `json:"publicKey"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.GatewayName != "site-a" || !secure.ValidWireGuardPublicKey(body.PublicKey) {
			http.Error(w, `{"error":"invalid_request"}`, http.StatusBadRequest)
			return
		}
		response := EnrollResponse{
			PeerID:                     "11111111-1111-4111-8111-111111111111",
			SiteID:                     "22222222-2222-4222-8222-222222222222",
			OverlayAddress:             "100.64.0.2",
			OverlayCIDR:                "100.64.0.0/16",
			ServerOverlayAddress:       "100.64.0.1",
			ServerPublicKey:            serverPublic,
			Endpoint:                   "vpn.example.com:51820",
			PresharedKey:               psk,
			PersistentKeepaliveSeconds: 25,
			Routes: []Route{{
				RouteID:    "33333333-3333-4333-8333-333333333333",
				RouterID:   "44444444-4444-4444-8444-444444444444",
				ListenPort: 20000,
				TargetHost: "192.168.50.1",
				TargetPort: 8728,
			}},
		}
		if mutate != nil {
			mutate(&response)
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(response)
	}))
	t.Cleanup(server.Close)
	return server, result
}

func TestEnrollSavesStateAndConfigWithoutRouterCredentials(t *testing.T) {
	server, result := startEnrollServer(t, nil)
	stateDir := filepath.Join(t.TempDir(), "gateway")
	fixedNow := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	state, err := Enroll(context.Background(), EnrollOptions{
		ControlURL:  server.URL,
		Token:       gatewayTestToken,
		GatewayName: "site-a",
		Interface:   "wg0",
		StateDir:    stateDir,
		Now:         func() time.Time { return fixedNow },
	})
	if err != nil {
		t.Fatal(err)
	}
	if result.requests != 1 {
		t.Fatalf("control-plane requests = %d, want 1", result.requests)
	}
	if state.PeerID != "11111111-1111-4111-8111-111111111111" || state.OverlayAddress != "100.64.0.2" || state.ServerOverlayAddress != "100.64.0.1" || state.Endpoint != "vpn.example.com:51820" {
		t.Fatalf("unexpected state: %+v", state)
	}
	if len(state.Routes) != 1 || state.Routes[0].ListenPort != 20000 || state.Routes[0].TargetHost != "192.168.50.1" {
		t.Fatalf("unexpected routes: %+v", state.Routes)
	}
	configBytes, err := os.ReadFile(state.ConfigPath)
	if err != nil {
		t.Fatal(err)
	}
	configText := string(configBytes)
	for _, want := range []string{
		"Address = 100.64.0.2/32", "Endpoint = vpn.example.com:51820",
		"AllowedIPs = 100.64.0.0/16", "PersistentKeepalive = 25",
		"PresharedKey = ", "PrivateKey = ",
	} {
		if !strings.Contains(configText, want) {
			t.Fatalf("config missing %q:\n%s", want, configText)
		}
	}
	if strings.Contains(configText, "router-secret") || strings.Contains(configText, "password") {
		t.Fatal("gateway config unexpectedly contains RouterOS credentials")
	}
	stateBytes, err := os.ReadFile(StatePath(stateDir))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(stateBytes), "password") || strings.Contains(string(stateBytes), "presharedKey") || strings.Contains(string(stateBytes), "privateKey") {
		t.Fatalf("gateway state unexpectedly contains secret fields:\n%s", stateBytes)
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(state.ConfigPath)
		if err != nil || info.Mode().Perm() != 0o600 {
			t.Fatalf("config mode = %v, %v", info, err)
		}
		info, err = os.Stat(StatePath(stateDir))
		if err != nil || info.Mode().Perm() != 0o600 {
			t.Fatalf("state mode = %v, %v", info, err)
		}
	}
	loaded, err := LoadState(stateDir)
	if err != nil {
		t.Fatal(err)
	}
	if loaded.PeerID != state.PeerID || loaded.OverlayAddress != state.OverlayAddress || len(loaded.Routes) != 1 {
		t.Fatalf("loaded state = %+v", loaded)
	}
	if _, err := Enroll(context.Background(), EnrollOptions{
		ControlURL: server.URL, Token: gatewayTestToken, GatewayName: "site-a", Interface: "wg0", StateDir: stateDir,
	}); err == nil || !strings.Contains(err.Error(), "already exists") {
		t.Fatalf("second enroll error = %v", err)
	}
	if result.requests != 1 {
		t.Fatalf("second enroll contacted control plane: requests = %d", result.requests)
	}
}

func TestEnrollRejectsPublicManagementTarget(t *testing.T) {
	server, _ := startEnrollServer(t, func(resp *EnrollResponse) {
		resp.Routes[0].TargetHost = "8.8.8.8"
	})
	stateDir := filepath.Join(t.TempDir(), "gateway")
	_, err := Enroll(context.Background(), EnrollOptions{
		ControlURL: server.URL, Token: gatewayTestToken, GatewayName: "site-a", StateDir: stateDir,
	})
	if err == nil || !strings.Contains(err.Error(), "private LAN") {
		t.Fatalf("Enroll error = %v", err)
	}
	if _, statErr := os.Stat(StatePath(stateDir)); !os.IsNotExist(statErr) {
		t.Fatal("state was written despite rejected response")
	}
}

func TestEnrollRejectsInsecureControlURL(t *testing.T) {
	for _, raw := range []string{
		"http://control.example.com",
		"https://user:pass@control.example.com",
		"https://control.example.com?x=1",
		"https://control.example.com#fragment",
		"ftp://control.example.com",
	} {
		if err := validControlURL(raw); err == nil {
			t.Fatalf("validControlURL(%q) succeeded", raw)
		}
	}
	for _, raw := range []string{"https://control.example.com", "http://localhost:8080", "http://127.0.0.1:8080", "http://[::1]:8080"} {
		if err := validControlURL(raw); err != nil {
			t.Fatalf("validControlURL(%q) = %v", raw, err)
		}
	}
}

func TestLoadStateRejectsTamperedTarget(t *testing.T) {
	stateDir := t.TempDir()
	state := State{
		Version:              stateVersion,
		PeerID:               "peer",
		OverlayAddress:       "100.64.0.2",
		ServerOverlayAddress: "100.64.0.1",
		Routes: []Route{{
			RouteID: "route", RouterID: "router", ListenPort: 20000, TargetHost: "8.8.8.8", TargetPort: 8728,
		}},
	}
	raw, _ := json.Marshal(state)
	if err := os.WriteFile(StatePath(stateDir), raw, 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := LoadState(stateDir); err == nil {
		t.Fatal("state with a public route target was accepted")
	}
}

type gatewayRunner struct {
	calls     []string
	wgShowErr error
}

func (r *gatewayRunner) Run(_ context.Context, name string, args []string, _ []byte) ([]byte, error) {
	r.calls = append(r.calls, name+" "+strings.Join(args, " "))
	if name == "wg" && len(args) > 0 && args[0] == "show" {
		if r.wgShowErr != nil {
			return []byte("not running"), r.wgShowErr
		}
		return []byte("wg0"), nil
	}
	return nil, nil
}

func TestEnrollApplyCallsWireGuardWithoutShell(t *testing.T) {
	server, _ := startEnrollServer(t, nil)
	stateDir := filepath.Join(t.TempDir(), "gateway")
	runner := &gatewayRunner{wgShowErr: errors.New("not running")}
	if _, err := Enroll(context.Background(), EnrollOptions{
		ControlURL: server.URL, Token: gatewayTestToken, GatewayName: "site-a", Interface: "wg0",
		StateDir: stateDir, Apply: true, Runner: runner,
	}); err != nil {
		t.Fatal(err)
	}
	if len(runner.calls) == 0 || runner.calls[len(runner.calls)-1] != "wg-quick up "+ConfigPath(stateDir, "wg0") {
		t.Fatalf("runner calls = %v", runner.calls)
	}
}
