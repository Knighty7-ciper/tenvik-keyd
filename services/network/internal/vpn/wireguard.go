// Package vpn owns the WireGuard configuration and overlay address rules.
package vpn

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
)

const (
	RelayPortMin = 20000
	RelayPortMax = 29999
	RelayPorts   = RelayPortMax - RelayPortMin + 1
)

// AddressForOffset maps a positive sequence ordinal into the overlay CIDR.
// The network address and broadcast address are never allocated.
func AddressForOffset(prefix netip.Prefix, offset int64) (netip.Addr, error) {
	if !prefix.IsValid() || !prefix.Addr().Is4() {
		return netip.Addr{}, errors.New("overlay CIDR must be IPv4")
	}
	hostBits := 32 - prefix.Bits()
	if hostBits <= 1 {
		return netip.Addr{}, errors.New("overlay CIDR must contain usable host addresses")
	}
	maxHost := int64(1)<<hostBits - 1 // broadcast offset
	if offset <= 0 || offset >= maxHost {
		return netip.Addr{}, errors.New("overlay address pool is exhausted")
	}
	base := prefix.Masked().Addr().As4()
	network := uint32(base[0])<<24 | uint32(base[1])<<16 | uint32(base[2])<<8 | uint32(base[3])
	value := uint64(network) + uint64(offset)
	if value > 0xffffffff {
		return netip.Addr{}, errors.New("overlay address is outside IPv4")
	}
	v := uint32(value)
	return netip.AddrFrom4([4]byte{byte(v >> 24), byte(v >> 16), byte(v >> 8), byte(v)}), nil
}

func RelayPort(index int) (int, error) {
	if index < 0 || index >= RelayPorts {
		return 0, errors.New("too many routers in one site enrollment")
	}
	return RelayPortMin + index, nil
}

func validKey(value string) bool {
	if len(value) != 44 {
		return false
	}
	raw, err := base64.StdEncoding.Strict().DecodeString(value)
	return err == nil && len(raw) == 32
}

func safeComment(value string) string {
	value = strings.TrimSpace(value)
	mapped := strings.Map(func(r rune) rune {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9':
			return r
		case r == ' ', r == '.', r == '_', r == '-':
			return r
		default:
			return '_'
		}
	}, value)
	if len(mapped) > 200 {
		mapped = mapped[:200]
	}
	if mapped == "" {
		return "peer"
	}
	return mapped
}

func validEndpoint(endpoint string) bool {
	if strings.ContainsAny(endpoint, " \t\r\n") {
		return false
	}
	host, portText, err := net.SplitHostPort(endpoint)
	if err != nil || host == "" {
		return false
	}
	port, err := strconv.Atoi(portText)
	return err == nil && port >= 1 && port <= 65535
}

type ServerPeer struct {
	PublicKey    string
	PresharedKey string
	AllowedIP    string
	Comment      string
}

type ServerSettings struct {
	Interface  string
	Address    netip.Addr
	ListenPort int
	PrivateKey string
	Peers      []ServerPeer
}

func RenderServerConfig(settings ServerSettings) (string, error) {
	if settings.Interface == "" || strings.ContainsAny(settings.Interface, " \t\r\n") {
		return "", errors.New("WireGuard interface name is invalid")
	}
	if !settings.Address.IsValid() || !settings.Address.Is4() {
		return "", errors.New("WireGuard server address must be IPv4")
	}
	if settings.ListenPort < 1 || settings.ListenPort > 65535 {
		return "", errors.New("WireGuard listen port is invalid")
	}
	if _, err := secure.WireGuardPublicKey(settings.PrivateKey); err != nil {
		return "", errors.New("WireGuard server private key is invalid")
	}
	var b strings.Builder
	b.WriteString("# Managed by tenvik-networkd. Do not edit by hand.\n")
	b.WriteString("[Interface]\n")
	b.WriteString("Address = " + settings.Address.String() + "/32\n")
	b.WriteString(fmt.Sprintf("ListenPort = %d\n", settings.ListenPort))
	b.WriteString("PrivateKey = " + settings.PrivateKey + "\n")
	for _, peer := range settings.Peers {
		if !secure.ValidWireGuardPublicKey(peer.PublicKey) {
			return "", errors.New("a WireGuard peer has an invalid public key")
		}
		if !validKey(peer.PresharedKey) {
			return "", errors.New("a WireGuard peer has an invalid preshared key")
		}
		allowed, err := netip.ParseAddr(peer.AllowedIP)
		if err != nil || !allowed.Is4() {
			return "", errors.New("a WireGuard peer has an invalid overlay address")
		}
		b.WriteString("\n[Peer]\n")
		b.WriteString("# " + safeComment(peer.Comment) + "\n")
		b.WriteString("PublicKey = " + peer.PublicKey + "\n")
		b.WriteString("PresharedKey = " + peer.PresharedKey + "\n")
		b.WriteString("AllowedIPs = " + allowed.String() + "/32\n")
	}
	return b.String(), nil
}

type GatewaySettings struct {
	Interface       string
	PrivateKey      string
	OverlayIP       netip.Addr
	ServerPublicKey string
	PresharedKey    string
	Endpoint        string
	AllowedCIDR     netip.Prefix
}

func RenderGatewayConfig(settings GatewaySettings) (string, error) {
	if settings.Interface == "" || strings.ContainsAny(settings.Interface, " \t\r\n") {
		return "", errors.New("WireGuard interface name is invalid")
	}
	if _, err := secure.WireGuardPublicKey(settings.PrivateKey); err != nil {
		return "", errors.New("WireGuard private key is invalid")
	}
	if !settings.OverlayIP.IsValid() || !settings.OverlayIP.Is4() {
		return "", errors.New("gateway overlay address must be IPv4")
	}
	if !secure.ValidWireGuardPublicKey(settings.ServerPublicKey) || !validKey(settings.PresharedKey) {
		return "", errors.New("gateway peer key is invalid")
	}
	if !validEndpoint(settings.Endpoint) {
		return "", errors.New("gateway endpoint must be host:port")
	}
	if !settings.AllowedCIDR.IsValid() || !settings.AllowedCIDR.Addr().Is4() {
		return "", errors.New("gateway allowed CIDR must be IPv4")
	}
	var b strings.Builder
	b.WriteString("# Managed by tenvik-site-gateway. Do not edit by hand.\n")
	b.WriteString("[Interface]\n")
	b.WriteString("PrivateKey = " + settings.PrivateKey + "\n")
	b.WriteString("Address = " + settings.OverlayIP.String() + "/32\n")
	b.WriteString("MTU = 1420\n\n")
	b.WriteString("[Peer]\n")
	b.WriteString("PublicKey = " + settings.ServerPublicKey + "\n")
	b.WriteString("PresharedKey = " + settings.PresharedKey + "\n")
	b.WriteString("Endpoint = " + settings.Endpoint + "\n")
	b.WriteString("AllowedIPs = " + settings.AllowedCIDR.String() + "\n")
	b.WriteString("PersistentKeepalive = 25\n")
	return b.String(), nil
}

// WriteConfig0600 writes a WireGuard or gateway state file with owner-only
// permissions using a same-directory temporary file and rename.
func WriteConfig0600(path, content string) error {
	if path == "" {
		return errors.New("file path is empty")
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".tenvik-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	cleanup := func() {
		_ = tmp.Close()
		_ = os.Remove(tmpName)
	}
	if err := tmp.Chmod(0o600); err != nil {
		cleanup()
		return err
	}
	if _, err := tmp.WriteString(content); err != nil {
		cleanup()
		return err
	}
	if err := tmp.Sync(); err != nil {
		cleanup()
		return err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpName)
		return err
	}
	if runtime.GOOS == "windows" {
		_ = os.Remove(path)
	}
	if err := os.Rename(tmpName, path); err != nil {
		_ = os.Remove(tmpName)
		return err
	}
	return nil
}

type CommandRunner interface {
	Run(ctx context.Context, name string, args []string, stdin []byte) ([]byte, error)
}

type OSRunner struct {
	Timeout time.Duration
}

func (r OSRunner) Run(ctx context.Context, name string, args []string, stdin []byte) ([]byte, error) {
	if r.Timeout > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, r.Timeout)
		defer cancel()
	}
	cmd := exec.CommandContext(ctx, name, args...)
	if stdin != nil {
		cmd.Stdin = strings.NewReader(string(stdin))
	}
	return cmd.CombinedOutput()
}

// ApplyServerConfig loads the rendered config into a running interface, or
// brings the interface up with wg-quick when it is not running yet. It never
// uses a shell.
func ApplyServerConfig(ctx context.Context, interfaceName, configPath string, runner CommandRunner) error {
	if runner == nil {
		runner = OSRunner{Timeout: 20 * time.Second}
	}
	if _, err := runner.Run(ctx, "wg", []string{"show", interfaceName}, nil); err == nil {
		stripped, err := runner.Run(ctx, "wg-quick", []string{"strip", configPath}, nil)
		if err != nil {
			return fmt.Errorf("wg-quick strip failed: %w", err)
		}
		if out, err := runner.Run(ctx, "wg", []string{"syncconf", interfaceName}, stripped); err != nil {
			return fmt.Errorf("wg syncconf failed: %s: %w", strings.TrimSpace(string(out)), err)
		}
		return nil
	}
	if out, err := runner.Run(ctx, "wg-quick", []string{"up", configPath}, nil); err != nil {
		return fmt.Errorf("wg-quick up failed: %s: %w", strings.TrimSpace(string(out)), err)
	}
	return nil
}

func ApplyGatewayConfig(ctx context.Context, interfaceName, configPath string, runner CommandRunner) error {
	return ApplyServerConfig(ctx, interfaceName, configPath, runner)
}
