package config

import (
	"net/netip"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
)

func clearConfigEnv(t *testing.T) {
	t.Helper()
	for _, key := range []string{
		"TENVIK_NETWORK_DATABASE_URL", "POSTGRES_URL_NON_POOLING", "DATABASE_URL",
		"APP_ENCRYPTION_KEY", "TENVIK_NETWORK_LISTEN_ADDR", "TENVIK_NETWORK_ADMIN_TOKEN",
		"TENVIK_NETWORK_TLS_CERT_FILE", "TENVIK_NETWORK_TLS_KEY_FILE",
		"TENVIK_NETWORK_ALLOW_INSECURE_HTTP", "TENVIK_NETWORK_PROBE_INTERVAL",
		"TENVIK_WIREGUARD_INTERFACE", "TENVIK_WIREGUARD_ENDPOINT", "TENVIK_WIREGUARD_CONFIG_PATH",
		"TENVIK_WIREGUARD_PRIVATE_KEY", "TENVIK_WIREGUARD_PRIVATE_KEY_FILE",
		"TENVIK_WIREGUARD_LISTEN_PORT", "TENVIK_VPN_OVERLAY_CIDR",
		"TENVIK_WIREGUARD_SERVER_ADDRESS", "TENVIK_WIREGUARD_APPLY",
	} {
		t.Setenv(key, "")
	}
}

func TestLoadBaseDefaultsAndValidation(t *testing.T) {
	clearConfigEnv(t)
	t.Setenv("TENVIK_NETWORK_DATABASE_URL", "postgresql://user:pass@127.0.0.1:5432/db")
	t.Setenv("APP_ENCRYPTION_KEY", "0000000000000000000000000000000000000000000000000000000000000000")
	base, err := LoadBase()
	if err != nil {
		t.Fatal(err)
	}
	if base.ListenAddr != "127.0.0.1:8085" || base.ProbeInterval != 5*time.Minute || base.AdminToken != "" || base.AllowInsecureHTTP {
		t.Fatalf("unexpected base defaults: %+v", base)
	}

	t.Setenv("TENVIK_NETWORK_ADMIN_TOKEN", "too-short")
	if _, err := LoadBase(); err == nil {
		t.Fatal("short admin token was accepted")
	}
	t.Setenv("TENVIK_NETWORK_ADMIN_TOKEN", "0123456789abcdef0123456789abcdef")
	t.Setenv("TENVIK_NETWORK_LISTEN_ADDR", "0.0.0.0:8085")
	if _, err := LoadBase(); err == nil {
		t.Fatal("non-loopback plaintext listener was accepted")
	}
	t.Setenv("TENVIK_NETWORK_ALLOW_INSECURE_HTTP", "true")
	if _, err := LoadBase(); err != nil {
		t.Fatalf("explicit insecure HTTP opt-in rejected: %v", err)
	}
	t.Setenv("TENVIK_NETWORK_ALLOW_INSECURE_HTTP", "not-a-bool")
	if _, err := LoadBase(); err == nil {
		t.Fatal("invalid boolean was accepted")
	}
	t.Setenv("TENVIK_NETWORK_ALLOW_INSECURE_HTTP", "false")
	t.Setenv("TENVIK_NETWORK_LISTEN_ADDR", "127.0.0.1:8443")
	t.Setenv("TENVIK_NETWORK_TLS_CERT_FILE", "/tmp/cert.pem")
	if _, err := LoadBase(); err == nil {
		t.Fatal("TLS cert without key was accepted")
	}
	t.Setenv("TENVIK_NETWORK_TLS_KEY_FILE", "/tmp/key.pem")
	if _, err := LoadBase(); err != nil {
		t.Fatalf("TLS pair rejected: %v", err)
	}
	t.Setenv("TENVIK_NETWORK_PROBE_INTERVAL", "10s")
	if _, err := LoadBase(); err == nil {
		t.Fatal("too-frequent probe interval was accepted")
	}
	t.Setenv("TENVIK_NETWORK_PROBE_INTERVAL", "30s")
	base, err = LoadBase()
	if err != nil || base.ProbeInterval != 30*time.Second {
		t.Fatalf("probe interval = %v, %v", base.ProbeInterval, err)
	}
}

func TestLoadWireGuardDefaultsAndValidation(t *testing.T) {
	clearConfigEnv(t)
	privateKey, publicKey, err := secure.NewWireGuardKeypair()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("TENVIK_WIREGUARD_ENDPOINT", "vpn.example.com:51820")
	t.Setenv("TENVIK_WIREGUARD_PRIVATE_KEY", privateKey)
	wg, err := LoadWireGuard()
	if err != nil {
		t.Fatal(err)
	}
	if wg.PrivateKey != privateKey || wg.PublicKey != publicKey || wg.InterfaceName != "wg0" ||
		wg.ListenPort != 51820 || wg.ServerAddress != netip.MustParseAddr("100.64.0.1") ||
		wg.OverlayCIDR != netip.MustParsePrefix("100.64.0.0/16") || wg.Apply {
		t.Fatalf("unexpected WireGuard config: %+v", wg)
	}

	t.Setenv("TENVIK_WIREGUARD_ENDPOINT", "not-host-port")
	if _, err := LoadWireGuard(); err == nil {
		t.Fatal("invalid endpoint was accepted")
	}
	t.Setenv("TENVIK_WIREGUARD_ENDPOINT", "vpn.example.com:70000")
	if _, err := LoadWireGuard(); err == nil {
		t.Fatal("out-of-range endpoint port was accepted")
	}
	t.Setenv("TENVIK_WIREGUARD_ENDPOINT", "vpn.example.com:51820")
	t.Setenv("TENVIK_VPN_OVERLAY_CIDR", "100.64.0.0/32")
	if _, err := LoadWireGuard(); err == nil {
		t.Fatal("overlay CIDR larger than /30 was accepted")
	}
	t.Setenv("TENVIK_VPN_OVERLAY_CIDR", "100.64.0.1/16")
	if _, err := LoadWireGuard(); err == nil {
		t.Fatal("non-canonical overlay CIDR was accepted")
	}
	t.Setenv("TENVIK_VPN_OVERLAY_CIDR", "100.64.0.0/16")
	t.Setenv("TENVIK_WIREGUARD_SERVER_ADDRESS", "100.65.0.1")
	if _, err := LoadWireGuard(); err == nil {
		t.Fatal("server address outside overlay was accepted")
	}
	t.Setenv("TENVIK_WIREGUARD_SERVER_ADDRESS", "100.64.0.1")
	t.Setenv("TENVIK_WIREGUARD_APPLY", "true")
	if _, err := LoadWireGuard(); err == nil {
		t.Fatal("apply without config path was accepted")
	}
	t.Setenv("TENVIK_WIREGUARD_CONFIG_PATH", "/tmp/wg0.conf")
	t.Setenv("TENVIK_WIREGUARD_INTERFACE", "bad interface")
	if _, err := LoadWireGuard(); err == nil {
		t.Fatal("invalid interface name was accepted")
	}
	t.Setenv("TENVIK_WIREGUARD_INTERFACE", "wg0")
	if _, err := LoadWireGuard(); err != nil {
		t.Fatalf("valid apply config rejected: %v", err)
	}

	t.Setenv("TENVIK_WIREGUARD_PRIVATE_KEY", "")
	keyPath := filepath.Join(t.TempDir(), "private.key")
	if err := os.WriteFile(keyPath, []byte(privateKey+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("TENVIK_WIREGUARD_PRIVATE_KEY_FILE", keyPath)
	wg, err = LoadWireGuard()
	if err != nil || wg.PrivateKey != privateKey {
		t.Fatalf("private key file = %+v, %v", wg, err)
	}
	t.Setenv("TENVIK_WIREGUARD_PRIVATE_KEY_FILE", "")
	t.Setenv("TENVIK_WIREGUARD_PRIVATE_KEY", "c2hvcnQ=")
	if _, err := LoadWireGuard(); err == nil {
		t.Fatal("short private key was accepted")
	}
}
