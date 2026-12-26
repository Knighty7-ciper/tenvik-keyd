// Package config loads the Go network service settings from the environment.
package config

import (
	"encoding/base64"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
)

var interfacePattern = regexp.MustCompile(`^[A-Za-z0-9_.-]{1,15}$`)

type Base struct {
	DatabaseURL      string
	EncryptionKey    string
	ListenAddr       string
	AdminToken       string
	TLSCertFile      string
	TLSKeyFile       string
	AllowInsecureHTTP bool
	ProbeInterval    time.Duration
}

type WireGuard struct {
	PrivateKey       string
	PublicKey        string
	ListenPort       int
	Endpoint         string
	InterfaceName    string
	ServerAddress    netip.Addr
	OverlayCIDR      netip.Prefix
	ConfigPath       string
	Apply            bool
}

func env(keys ...string) string {
	for _, key := range keys {
		if value := strings.TrimSpace(os.Getenv(key)); value != "" {
			return value
		}
	}
	return ""
}

func envBool(key string) (bool, error) {
	value := strings.TrimSpace(os.Getenv(key))
	if value == "" {
		return false, nil
	}
	parsed, err := strconv.ParseBool(value)
	if err != nil {
		return false, fmt.Errorf("%s must be true or false", key)
	}
	return parsed, nil
}

func LoadBase() (Base, error) {
	base := Base{
		DatabaseURL:       env("TENVIK_NETWORK_DATABASE_URL", "POSTGRES_URL_NON_POOLING", "DATABASE_URL"),
		EncryptionKey:     strings.TrimSpace(os.Getenv("APP_ENCRYPTION_KEY")),
		ListenAddr:        env("TENVIK_NETWORK_LISTEN_ADDR"),
		AdminToken:        strings.TrimSpace(os.Getenv("TENVIK_NETWORK_ADMIN_TOKEN")),
		TLSCertFile:       env("TENVIK_NETWORK_TLS_CERT_FILE"),
		TLSKeyFile:        env("TENVIK_NETWORK_TLS_KEY_FILE"),
		ProbeInterval:     5 * time.Minute,
	}
	if base.ListenAddr == "" {
		base.ListenAddr = "127.0.0.1:8085"
	}
	if base.DatabaseURL == "" {
		return Base{}, errors.New("TENVIK_NETWORK_DATABASE_URL, POSTGRES_URL_NON_POOLING or DATABASE_URL is required")
	}
	if base.EncryptionKey == "" {
		return Base{}, errors.New("APP_ENCRYPTION_KEY is required")
	}
	if base.AdminToken != "" && len(base.AdminToken) < 32 {
		return Base{}, errors.New("TENVIK_NETWORK_ADMIN_TOKEN must be at least 32 characters")
	}
	if (base.TLSCertFile == "") != (base.TLSKeyFile == "") {
		return Base{}, errors.New("TENVIK_NETWORK_TLS_CERT_FILE and TENVIK_NETWORK_TLS_KEY_FILE must be set together")
	}
	allowHTTP, err := envBool("TENVIK_NETWORK_ALLOW_INSECURE_HTTP")
	if err != nil {
		return Base{}, err
	}
	base.AllowInsecureHTTP = allowHTTP
	if !base.hasTLS() && !base.AllowInsecureHTTP && !isLoopbackListen(base.ListenAddr) {
		return Base{}, errors.New("the control plane must use TLS or listen on loopback behind a TLS reverse proxy")
	}
	if value := env("TENVIK_NETWORK_PROBE_INTERVAL"); value != "" {
		interval, err := time.ParseDuration(value)
		if err != nil || interval < 15*time.Second || interval > time.Hour {
			return Base{}, errors.New("TENVIK_NETWORK_PROBE_INTERVAL must be between 15s and 1h")
		}
		base.ProbeInterval = interval
	}
	return base, nil
}

func (b Base) hasTLS() bool {
	return b.TLSCertFile != "" && b.TLSKeyFile != ""
}

func isLoopbackListen(addr string) bool {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return false
	}
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip, err := netip.ParseAddr(host)
	return err == nil && ip.IsLoopback()
}

func LoadWireGuard() (WireGuard, error) {
	cfg := WireGuard{
		InterfaceName: env("TENVIK_WIREGUARD_INTERFACE"),
		Endpoint:      env("TENVIK_WIREGUARD_ENDPOINT"),
		ConfigPath:    env("TENVIK_WIREGUARD_CONFIG_PATH"),
	}
	if cfg.InterfaceName == "" {
		cfg.InterfaceName = "wg0"
	}
	if !interfacePattern.MatchString(cfg.InterfaceName) {
		return WireGuard{}, errors.New("TENVIK_WIREGUARD_INTERFACE is not a valid interface name")
	}
	if cfg.Endpoint == "" {
		return WireGuard{}, errors.New("TENVIK_WIREGUARD_ENDPOINT is required (host:port)")
	}
	host, portText, err := net.SplitHostPort(cfg.Endpoint)
	if err != nil || host == "" {
		return WireGuard{}, errors.New("TENVIK_WIREGUARD_ENDPOINT must be host:port")
	}
	port, err := strconv.Atoi(portText)
	if err != nil || port < 1 || port > 65535 {
		return WireGuard{}, errors.New("TENVIK_WIREGUARD_ENDPOINT port is invalid")
	}

	privateKey := env("TENVIK_WIREGUARD_PRIVATE_KEY")
	if privateKey == "" {
		if path := env("TENVIK_WIREGUARD_PRIVATE_KEY_FILE"); path != "" {
			raw, readErr := os.ReadFile(path)
			if readErr != nil {
				return WireGuard{}, fmt.Errorf("could not read TENVIK_WIREGUARD_PRIVATE_KEY_FILE: %w", readErr)
			}
			privateKey = strings.TrimSpace(string(raw))
		}
	}
	if privateKey == "" {
		return WireGuard{}, errors.New("TENVIK_WIREGUARD_PRIVATE_KEY or TENVIK_WIREGUARD_PRIVATE_KEY_FILE is required")
	}
	if _, err := base64.StdEncoding.Strict().DecodeString(privateKey); err != nil {
		return WireGuard{}, errors.New("TENVIK_WIREGUARD_PRIVATE_KEY must be base64")
	}
	publicKey, err := secure.WireGuardPublicKey(privateKey)
	if err != nil {
		return WireGuard{}, err
	}
	cfg.PrivateKey = privateKey
	cfg.PublicKey = publicKey

	cfg.ListenPort = 51820
	if value := env("TENVIK_WIREGUARD_LISTEN_PORT"); value != "" {
		parsed, parseErr := strconv.Atoi(value)
		if parseErr != nil || parsed < 1 || parsed > 65535 {
			return WireGuard{}, errors.New("TENVIK_WIREGUARD_LISTEN_PORT is invalid")
		}
		cfg.ListenPort = parsed
	}

	overlayText := env("TENVIK_VPN_OVERLAY_CIDR")
	if overlayText == "" {
		overlayText = "100.64.0.0/16"
	}
	overlay, err := netip.ParsePrefix(overlayText)
	if err != nil || !overlay.Addr().Is4() || overlay != overlay.Masked() || overlay.Bits() > 30 {
		return WireGuard{}, errors.New("TENVIK_VPN_OVERLAY_CIDR must be a canonical IPv4 CIDR of /30 or larger")
	}
	cfg.OverlayCIDR = overlay

	serverText := env("TENVIK_WIREGUARD_SERVER_ADDRESS")
	if serverText == "" {
		serverText = "100.64.0.1"
	}
	serverRaw, err := netip.ParseAddr(serverText)
	if err != nil || !serverRaw.Is4() {
		return WireGuard{}, errors.New("TENVIK_WIREGUARD_SERVER_ADDRESS must be an IPv4 address")
	}
	server := netip.PrefixFrom(serverRaw, 32)
	if !overlay.Contains(serverRaw) || serverRaw == overlay.Addr() || serverRaw == lastAddress(overlay) {
		return WireGuard{}, errors.New("TENVIK_WIREGUARD_SERVER_ADDRESS must be a usable address inside TENVIK_VPN_OVERLAY_CIDR")
	}
	cfg.ServerAddress = server.Addr()

	apply, err := envBool("TENVIK_WIREGUARD_APPLY")
	if err != nil {
		return WireGuard{}, err
	}
	cfg.Apply = apply
	if cfg.Apply && cfg.ConfigPath == "" {
		return WireGuard{}, errors.New("TENVIK_WIREGUARD_APPLY=true requires TENVIK_WIREGUARD_CONFIG_PATH")
	}
	return cfg, nil
}

func lastAddress(prefix netip.Prefix) netip.Addr {
	base := prefix.Masked().Addr().As4()
	value := uint32(base[0])<<24 | uint32(base[1])<<16 | uint32(base[2])<<8 | uint32(base[3])
	hostBits := uint(32 - prefix.Bits())
	if hostBits == 32 {
		return netip.AddrFrom4([4]byte{255, 255, 255, 255})
	}
	mask := uint32(1)<<hostBits - 1
	value |= mask
	return netip.AddrFrom4([4]byte{byte(value >> 24), byte(value >> 16), byte(value >> 8), byte(value)})
}
