// tenvik-site-gateway enrolls a site gateway into the Go VPN control plane
// and runs the router relay on the gateway's WireGuard overlay address.
//
// It never asks for or stores RouterOS credentials.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"github.com/tenvik/tenvik-keyd/services/network/internal/gateway"
	"github.com/tenvik/tenvik-keyd/services/network/internal/relay"
)

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}
	var err error
	switch os.Args[1] {
	case "enroll":
		err = runEnroll(os.Args[2:])
	case "run":
		err = runRelay(os.Args[2:])
	case "help", "-h", "--help":
		usage()
		return
	default:
		usage()
		os.Exit(2)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "tenvik-site-gateway:", err)
		os.Exit(1)
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, `usage: tenvik-site-gateway <command> [flags]

commands:
  enroll    exchange a one-time token for a WireGuard peer config and relay routes
  run       run router relays on the gateway overlay address`)
}

func readTokenFile(path string) (string, error) {
	if strings.TrimSpace(path) == "" {
		return "", errors.New("-token-file is required; do not pass the token as a command-line value")
	}
	info, err := os.Stat(path)
	if err != nil {
		return "", fmt.Errorf("read token file: %w", err)
	}
	if info.Size() > 4096 {
		return "", errors.New("token file is too large")
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", fmt.Errorf("read token file: %w", err)
	}
	token := strings.TrimSpace(string(raw))
	if token == "" {
		return "", errors.New("token file is empty")
	}
	return token, nil
}

func runEnroll(args []string) error {
	flags := flag.NewFlagSet("enroll", flag.ContinueOnError)
	controlURL := flags.String("control-url", "", "Tenvik network control-plane base URL")
	tokenFile := flags.String("token-file", "", "file containing the one-time enrollment token")
	gatewayName := flags.String("gateway-name", "", "gateway name (default: hostname)")
	stateDir := flags.String("state-dir", "/var/lib/tenvik/site-gateway", "private state directory")
	interfaceName := flags.String("interface", "wg0", "WireGuard interface name")
	apply := flags.Bool("apply", false, "bring up the WireGuard interface with wg-quick or sync it with wg")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if strings.TrimSpace(*controlURL) == "" {
		return errors.New("-control-url is required")
	}
	if strings.TrimSpace(*gatewayName) == "" {
		hostname, err := os.Hostname()
		if err != nil || strings.TrimSpace(hostname) == "" {
			gatewayName = strPtr("site-gateway")
		} else {
			gatewayName = &hostname
		}
	}
	token, err := readTokenFile(*tokenFile)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	state, err := gateway.Enroll(ctx, gateway.EnrollOptions{
		ControlURL:  *controlURL,
		Token:       token,
		GatewayName: *gatewayName,
		Interface:   *interfaceName,
		StateDir:    *stateDir,
		Apply:       *apply,
	})
	if err != nil {
		return err
	}
	fmt.Fprintln(os.Stderr, "Gateway files contain a private WireGuard key and are saved with owner-only permissions.")
	return json.NewEncoder(os.Stdout).Encode(map[string]any{
		"peerId":         state.PeerID,
		"siteId":         state.SiteID,
		"overlayAddress": state.OverlayAddress,
		"interface":      state.Interface,
		"configPath":     state.ConfigPath,
		"routes":         state.Routes,
		"applied":        *apply,
	})
}

func strPtr(value string) *string { return &value }

func runRelay(args []string) error {
	flags := flag.NewFlagSet("run", flag.ContinueOnError)
	stateDir := flags.String("state-dir", "/var/lib/tenvik/site-gateway", "private state directory")
	if err := flags.Parse(args); err != nil {
		return err
	}
	state, err := gateway.LoadState(*stateDir)
	if err != nil {
		return err
	}
	logger := log.New(os.Stderr, "tenvik-site-gateway ", log.LstdFlags)
	server, err := relay.New(state.OverlayAddress, state.ServerOverlayAddress, state.Routes, logger)
	if err != nil {
		return fmt.Errorf("bind relay listeners on %s (is the WireGuard interface up?): %w", state.OverlayAddress, err)
	}
	logger.Printf("relay listening on %s for %d router route(s)", state.OverlayAddress, len(state.Routes))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	return server.Serve(ctx)
}
