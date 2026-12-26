// Package gateway implements the site-side VPN enrollment client. The gateway
// generates its own WireGuard key pair, exchanges a one-time token over HTTPS,
// stores a private WireGuard config and a relay route list, and never receives
// RouterOS credentials.
package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
	"github.com/tenvik/tenvik-keyd/services/network/internal/vpn"
)

const stateVersion = 1

type Route struct {
	RouteID    string `json:"routeId"`
	RouterID   string `json:"routerId"`
	ListenPort int    `json:"listenPort"`
	TargetHost string `json:"targetHost"`
	TargetPort int    `json:"targetPort"`
}

type EnrollResponse struct {
	PeerID                     string  `json:"peerId"`
	SiteID                     string  `json:"siteId"`
	OverlayAddress             string  `json:"overlayAddress"`
	OverlayCIDR                string  `json:"overlayCidr"`
	ServerOverlayAddress       string  `json:"serverOverlayAddress"`
	ServerPublicKey            string  `json:"serverPublicKey"`
	Endpoint                   string  `json:"endpoint"`
	PresharedKey               string  `json:"presharedKey"`
	PersistentKeepaliveSeconds int     `json:"persistentKeepaliveSeconds"`
	Routes                     []Route `json:"routes"`
}

type State struct {
	Version               int       `json:"version"`
	PeerID                string    `json:"peerId"`
	SiteID                string    `json:"siteId"`
	GatewayName           string    `json:"gatewayName"`
	ControlURL            string    `json:"controlUrl"`
	Interface             string    `json:"interface"`
	OverlayAddress        string    `json:"overlayAddress"`
	OverlayCIDR           string    `json:"overlayCidr"`
	ServerOverlayAddress  string    `json:"serverOverlayAddress"`
	Endpoint              string    `json:"endpoint"`
	ConfigPath            string    `json:"configPath"`
	Routes                []Route   `json:"routes"`
	EnrolledAt            time.Time `json:"enrolledAt"`
}

type EnrollOptions struct {
	ControlURL   string
	Token        string
	GatewayName  string
	Interface    string
	StateDir     string
	Apply        bool
	HTTPClient   *http.Client
	Runner       vpn.CommandRunner
	Now          func() time.Time
}

func StatePath(stateDir string) string {
	return filepath.Join(stateDir, "state.json")
}

func ConfigPath(stateDir, interfaceName string) string {
	return filepath.Join(stateDir, interfaceName+".conf")
}

func validControlURL(raw string) error {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return errors.New("control URL must be an absolute URL without credentials, query or fragment")
	}
	if parsed.Scheme == "https" {
		return nil
	}
	if parsed.Scheme == "http" {
		host := parsed.Hostname()
		if host == "localhost" {
			return nil
		}
		if ip, err := netip.ParseAddr(host); err == nil && ip.IsLoopback() {
			return nil
		}
	}
	return errors.New("control URL must use HTTPS (HTTP is allowed only for loopback testing)")
}

func privateLANHost(host string) bool {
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

func validateEnrollResponse(resp EnrollResponse) error {
	if resp.PeerID == "" || resp.SiteID == "" {
		return errors.New("enrollment response is missing peer or site identity")
	}
	if _, err := netip.ParseAddr(resp.OverlayAddress); err != nil {
		return errors.New("enrollment response has an invalid overlay address")
	}
	overlayCIDR, err := netip.ParsePrefix(resp.OverlayCIDR)
	if err != nil || !overlayCIDR.Addr().Is4() {
		return errors.New("enrollment response has an invalid overlay network")
	}
	if _, err := netip.ParseAddr(resp.ServerOverlayAddress); err != nil {
		return errors.New("enrollment response has an invalid server overlay address")
	}
	if !secure.ValidWireGuardPublicKey(resp.ServerPublicKey) {
		return errors.New("enrollment response has an invalid server public key")
	}
	if resp.PresharedKey == "" || len(resp.PresharedKey) != 44 {
		return errors.New("enrollment response has an invalid preshared key")
	}
	if _, _, err := splitEndpoint(resp.Endpoint); err != nil {
		return err
	}
	if len(resp.Routes) == 0 || len(resp.Routes) > vpn.RelayPorts {
		return errors.New("enrollment response has an invalid route count")
	}
	seenPorts := map[int]struct{}{}
	for _, route := range resp.Routes {
		if route.RouteID == "" || route.RouterID == "" {
			return errors.New("enrollment route is missing an identity")
		}
		if route.ListenPort < vpn.RelayPortMin || route.ListenPort > vpn.RelayPortMax {
			return errors.New("enrollment route port is outside the allowed relay range")
		}
		if _, exists := seenPorts[route.ListenPort]; exists {
			return errors.New("enrollment response has duplicate relay ports")
		}
		seenPorts[route.ListenPort] = struct{}{}
		if !privateLANHost(route.TargetHost) {
			return errors.New("enrollment route target must be a private LAN management address")
		}
		if route.TargetPort < 1 || route.TargetPort > 65535 {
			return errors.New("enrollment route target port is invalid")
		}
	}
	return nil
}

func splitEndpoint(endpoint string) (string, string, error) {
	host, port, err := net.SplitHostPort(endpoint)
	if err != nil || host == "" || port == "" {
		return "", "", errors.New("endpoint must be host:port")
	}
	return host, port, nil
}

func Enroll(ctx context.Context, opts EnrollOptions) (State, error) {
	controlURL := strings.TrimRight(strings.TrimSpace(opts.ControlURL), "/")
	if err := validControlURL(controlURL); err != nil {
		return State{}, err
	}
	if !secure.ValidEnrollmentToken(strings.TrimSpace(opts.Token)) {
		return State{}, errors.New("enrollment token has an invalid shape")
	}
	gatewayName := strings.TrimSpace(opts.GatewayName)
	if gatewayName == "" || len(gatewayName) > 128 {
		return State{}, errors.New("gateway name must be 1..128 characters")
	}
	if opts.Interface == "" {
		opts.Interface = "wg0"
	}
	if strings.ContainsAny(opts.Interface, " \t\r\n") || len(opts.Interface) > 15 {
		return State{}, errors.New("WireGuard interface name is invalid")
	}
	if strings.TrimSpace(opts.StateDir) == "" {
		return State{}, errors.New("state directory is required")
	}
	if _, err := os.Stat(StatePath(opts.StateDir)); err == nil {
		return State{}, errors.New("gateway state already exists; enroll once and keep the existing identity")
	}
	if _, err := os.Stat(ConfigPath(opts.StateDir, opts.Interface)); err == nil {
		return State{}, errors.New("WireGuard config already exists; refusing to overwrite it")
	}

	privateKey, publicKey, err := secure.NewWireGuardKeypair()
	if err != nil {
		return State{}, err
	}
	body, err := json.Marshal(map[string]string{
		"gatewayName": gatewayName,
		"publicKey":   publicKey,
	})
	if err != nil {
		return State{}, err
	}
	client := opts.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 30 * time.Second}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, controlURL+"/v1/site-vpn/enroll", bytes.NewReader(body))
	if err != nil {
		return State{}, err
	}
	req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(opts.Token))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	res, err := client.Do(req)
	if err != nil {
		return State{}, fmt.Errorf("enrollment request failed: %w", err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return State{}, err
	}
	if res.StatusCode != http.StatusCreated {
		message := strings.TrimSpace(string(raw))
		var errBody struct {
			Error string `json:"error"`
		}
		if json.Unmarshal(raw, &errBody) == nil && errBody.Error != "" {
			message = errBody.Error
		}
		if len(message) > 300 {
			message = message[:300]
		}
		return State{}, fmt.Errorf("enrollment was refused (HTTP %d): %s", res.StatusCode, message)
	}
	var enrollResp EnrollResponse
	if err := json.Unmarshal(raw, &enrollResp); err != nil {
		return State{}, errors.New("enrollment response is not valid JSON")
	}
	if err := validateEnrollResponse(enrollResp); err != nil {
		return State{}, err
	}
	overlayIP, _ := netip.ParseAddr(enrollResp.OverlayAddress)
	overlayCIDR, _ := netip.ParsePrefix(enrollResp.OverlayCIDR)
	configPath := ConfigPath(opts.StateDir, opts.Interface)
	configText, err := vpn.RenderGatewayConfig(vpn.GatewaySettings{
		Interface:       opts.Interface,
		PrivateKey:      privateKey,
		OverlayIP:       overlayIP,
		ServerPublicKey: enrollResp.ServerPublicKey,
		PresharedKey:    enrollResp.PresharedKey,
		Endpoint:        enrollResp.Endpoint,
		AllowedCIDR:     overlayCIDR,
	})
	if err != nil {
		return State{}, err
	}

	now := time.Now
	if opts.Now != nil {
		now = opts.Now
	}
	state := State{
		Version:              stateVersion,
		PeerID:               enrollResp.PeerID,
		SiteID:               enrollResp.SiteID,
		GatewayName:          gatewayName,
		ControlURL:           controlURL,
		Interface:            opts.Interface,
		OverlayAddress:       enrollResp.OverlayAddress,
		OverlayCIDR:          enrollResp.OverlayCIDR,
		ServerOverlayAddress: enrollResp.ServerOverlayAddress,
		Endpoint:             enrollResp.Endpoint,
		ConfigPath:           configPath,
		Routes:               enrollResp.Routes,
		EnrolledAt:           now().UTC(),
	}
	stateBytes, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return State{}, err
	}
	stateBytes = append(stateBytes, '\n')
	if err := vpn.WriteConfig0600(StatePath(opts.StateDir), string(stateBytes)); err != nil {
		return State{}, fmt.Errorf("write gateway state: %w", err)
	}
	if err := vpn.WriteConfig0600(configPath, configText); err != nil {
		_ = os.Remove(StatePath(opts.StateDir))
		return State{}, fmt.Errorf("write WireGuard config: %w", err)
	}
	if opts.Apply {
		if err := vpn.ApplyGatewayConfig(ctx, opts.Interface, configPath, opts.Runner); err != nil {
			return State{}, fmt.Errorf("gateway enrolled and files were saved, but applying WireGuard failed: %w", err)
		}
	}
	return state, nil
}

func LoadState(stateDir string) (State, error) {
	raw, err := os.ReadFile(StatePath(stateDir))
	if err != nil {
		return State{}, fmt.Errorf("read gateway state: %w", err)
	}
	var state State
	if err := json.Unmarshal(raw, &state); err != nil {
		return State{}, errors.New("gateway state is not valid JSON")
	}
	if state.Version != stateVersion {
		return State{}, errors.New("gateway state version is unsupported")
	}
	if state.PeerID == "" || state.OverlayAddress == "" || state.ServerOverlayAddress == "" || len(state.Routes) == 0 {
		return State{}, errors.New("gateway state is incomplete")
	}
	if _, err := netip.ParseAddr(state.OverlayAddress); err != nil {
		return State{}, errors.New("gateway state has an invalid overlay address")
	}
	if _, err := netip.ParseAddr(state.ServerOverlayAddress); err != nil {
		return State{}, errors.New("gateway state has an invalid server overlay address")
	}
	for _, route := range state.Routes {
		if route.ListenPort < vpn.RelayPortMin || route.ListenPort > vpn.RelayPortMax {
			return State{}, errors.New("gateway state has an invalid relay port")
		}
		if !privateLANHost(route.TargetHost) || route.TargetPort < 1 || route.TargetPort > 65535 {
			return State{}, errors.New("gateway state has an invalid route target")
		}
	}
	return state, nil
}
