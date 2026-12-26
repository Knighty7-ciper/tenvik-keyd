package vpn

import (
	"context"
	"errors"
	"net/netip"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
)

func TestAddressForOffset(t *testing.T) {
	prefix := netip.MustParsePrefix("100.64.0.0/16")
	address, err := AddressForOffset(prefix, 2)
	if err != nil || address.String() != "100.64.0.2" {
		t.Fatalf("offset 2 = %s, %v", address, err)
	}
	address, err = AddressForOffset(prefix, 65534)
	if err != nil || address.String() != "100.64.255.254" {
		t.Fatalf("offset 65534 = %s, %v", address, err)
	}
	for _, offset := range []int64{0, -1, 65535, 65536} {
		if _, err := AddressForOffset(prefix, offset); err == nil {
			t.Fatalf("offset %d was accepted", offset)
		}
	}
	if _, err := AddressForOffset(netip.MustParsePrefix("fd00::/64"), 2); err == nil {
		t.Fatal("IPv6 prefix was accepted")
	}
	if _, err := AddressForOffset(netip.MustParsePrefix("10.0.0.0/31"), 1); err == nil {
		t.Fatal("/31 prefix was accepted")
	}
}

func TestRelayPortRange(t *testing.T) {
	first, err := RelayPort(0)
	if err != nil || first != RelayPortMin {
		t.Fatalf("first port = %d, %v", first, err)
	}
	last, err := RelayPort(RelayPorts - 1)
	if err != nil || last != RelayPortMax {
		t.Fatalf("last port = %d, %v", last, err)
	}
	for _, index := range []int{-1, RelayPorts, RelayPorts + 10} {
		if _, err := RelayPort(index); err == nil {
			t.Fatalf("index %d was accepted", index)
		}
	}
}

func TestRenderServerAndGatewayConfig(t *testing.T) {
	serverPrivate, serverPublic, err := secure.NewWireGuardKeypair()
	if err != nil {
		t.Fatal(err)
	}
	gatewayPrivate, gatewayPublic, err := secure.NewWireGuardKeypair()
	if err != nil {
		t.Fatal(err)
	}
	psk, err := secure.RandomKeyBase64()
	if err != nil {
		t.Fatal(err)
	}
	serverConfig, err := RenderServerConfig(ServerSettings{
		Interface:  "wg0",
		Address:    netip.MustParseAddr("100.64.0.1"),
		ListenPort: 51820,
		PrivateKey: serverPrivate,
		Peers: []ServerPeer{{
			PublicKey:    gatewayPublic,
			PresharedKey: psk,
			AllowedIP:    "100.64.0.2",
			Comment:      "site-1\nPostUp = bad",
		}},
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"[Interface]", "Address = 100.64.0.1/32", "ListenPort = 51820",
		"PrivateKey = " + serverPrivate, "PublicKey = " + gatewayPublic,
		"PresharedKey = " + psk, "AllowedIPs = 100.64.0.2/32",
		"# site-1_PostUp _ bad",
	} {
		if !strings.Contains(serverConfig, want) {
			t.Fatalf("server config missing %q:\n%s", want, serverConfig)
		}
	}
	if strings.Count(serverConfig, "[Peer]") != 1 || strings.Contains(serverConfig, "\nPostUp") {
		t.Fatalf("comment injected configuration:\n%s", serverConfig)
	}

	gatewayConfig, err := RenderGatewayConfig(GatewaySettings{
		Interface:       "wg0",
		PrivateKey:      gatewayPrivate,
		OverlayIP:       netip.MustParseAddr("100.64.0.2"),
		ServerPublicKey: serverPublic,
		PresharedKey:    psk,
		Endpoint:        "vpn.example.com:51820",
		AllowedCIDR:     netip.MustParsePrefix("100.64.0.0/16"),
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"PrivateKey = " + gatewayPrivate, "Address = 100.64.0.2/32",
		"PublicKey = " + serverPublic, "PresharedKey = " + psk,
		"Endpoint = vpn.example.com:51820", "AllowedIPs = 100.64.0.0/16",
		"PersistentKeepalive = 25", "MTU = 1420",
	} {
		if !strings.Contains(gatewayConfig, want) {
			t.Fatalf("gateway config missing %q:\n%s", want, gatewayConfig)
		}
	}

	if _, err := RenderGatewayConfig(GatewaySettings{
		Interface:       "wg0",
		PrivateKey:      gatewayPrivate,
		OverlayIP:       netip.MustParseAddr("100.64.0.2"),
		ServerPublicKey: serverPublic,
		PresharedKey:    psk,
		Endpoint:        "vpn.example.com:51820\nPostUp = bad",
		AllowedCIDR:     netip.MustParsePrefix("100.64.0.0/16"),
	}); err == nil {
		t.Fatal("endpoint with a newline was accepted")
	}
	if _, err := RenderGatewayConfig(GatewaySettings{
		Interface:       "wg0",
		PrivateKey:      gatewayPrivate,
		OverlayIP:       netip.MustParseAddr("100.64.0.2"),
		ServerPublicKey: serverPublic,
		PresharedKey:    psk,
		Endpoint:        "[2001:db8::1]:51820",
		AllowedCIDR:     netip.MustParsePrefix("100.64.0.0/16"),
	}); err != nil {
		t.Fatalf("IPv6 endpoint was rejected: %v", err)
	}
}

func TestWriteConfig0600(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "nested", "wg0.conf")
	if err := WriteConfig0600(path, "secret-config\n"); err != nil {
		t.Fatal(err)
	}
	content, err := os.ReadFile(path)
	if err != nil || string(content) != "secret-config\n" {
		t.Fatalf("content = %q, %v", content, err)
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		if info.Mode().Perm() != 0o600 {
			t.Fatalf("mode = %o, want 600", info.Mode().Perm())
		}
	}
	if err := WriteConfig0600(path, "replacement\n"); err != nil {
		t.Fatal(err)
	}
	content, err = os.ReadFile(path)
	if err != nil || string(content) != "replacement\n" {
		t.Fatalf("replacement content = %q, %v", content, err)
	}
}

type recordedCall struct {
	name  string
	args  []string
	stdin string
}

type fakeRunner struct {
	calls     []recordedCall
	wgShowErr error
	stripOut  []byte
	runErr    map[string]error
}

func (f *fakeRunner) Run(_ context.Context, name string, args []string, stdin []byte) ([]byte, error) {
	call := recordedCall{name: name, args: append([]string(nil), args...), stdin: string(stdin)}
	f.calls = append(f.calls, call)
	key := name + " " + strings.Join(args, " ")
	if err, ok := f.runErr[key]; ok {
		return []byte("failed"), err
	}
	if name == "wg" && len(args) > 0 && args[0] == "show" {
		if f.wgShowErr != nil {
			return []byte("interface not found"), f.wgShowErr
		}
		return []byte("wg0"), nil
	}
	if name == "wg-quick" && len(args) > 0 && args[0] == "strip" {
		return f.stripOut, nil
	}
	return nil, nil
}

func TestApplyServerConfigStartsStoppedInterface(t *testing.T) {
	runner := &fakeRunner{wgShowErr: errors.New("not running")}
	if err := ApplyServerConfig(context.Background(), "wg0", "/etc/wireguard/wg0.conf", runner); err != nil {
		t.Fatal(err)
	}
	if len(runner.calls) != 2 || runner.calls[1].name != "wg-quick" || runner.calls[1].args[0] != "up" {
		t.Fatalf("unexpected calls: %#v", runner.calls)
	}
}

func TestApplyServerConfigSyncsRunningInterface(t *testing.T) {
	runner := &fakeRunner{stripOut: []byte("[Interface]\nPrivateKey=hidden\n")}
	if err := ApplyServerConfig(context.Background(), "wg0", "/etc/wireguard/wg0.conf", runner); err != nil {
		t.Fatal(err)
	}
	if len(runner.calls) != 3 {
		t.Fatalf("unexpected calls: %#v", runner.calls)
	}
	if runner.calls[1].name != "wg-quick" || runner.calls[1].args[0] != "strip" {
		t.Fatalf("second call = %#v", runner.calls[1])
	}
	sync := runner.calls[2]
	if sync.name != "wg" || strings.Join(sync.args, " ") != "syncconf wg0" || !strings.Contains(sync.stdin, "PrivateKey=hidden") {
		t.Fatalf("sync call = %#v", sync)
	}
}
