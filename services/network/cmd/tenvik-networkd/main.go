// tenvik-networkd is the Go network control plane and read-only router worker.
//
// Commands:
//
//	serve             run HTTPS control-plane API and WireGuard config loop
//	worker [-once]    probe enrolled routers through site VPN relays
//	create-enrollment create a one-time site VPN token (admin CLI)
//	revoke-peer       revoke a site VPN peer (admin CLI)
//	wireguard-sync    render and optionally apply the WireGuard server config
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/config"
	"github.com/tenvik/tenvik-keyd/services/network/internal/enrollment"
	"github.com/tenvik/tenvik-keyd/services/network/internal/httpapi"
	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
	"github.com/tenvik/tenvik-keyd/services/network/internal/store"
	"github.com/tenvik/tenvik-keyd/services/network/internal/worker"
)

const defaultOverlayCIDR = "100.64.0.0/16"

type stringList []string

func (s *stringList) String() string { return strings.Join(*s, ",") }

func (s *stringList) Set(value string) error {
	value = strings.TrimSpace(value)
	if value != "" {
		*s = append(*s, value)
	}
	return nil
}

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}
	var err error
	switch os.Args[1] {
	case "serve":
		err = runServe(os.Args[2:])
	case "worker":
		err = runWorker(os.Args[2:])
	case "create-enrollment":
		err = runCreateEnrollment(os.Args[2:])
	case "revoke-peer":
		err = runRevokePeer(os.Args[2:])
	case "wireguard-sync":
		err = runWireGuardSync(os.Args[2:])
	case "help", "-h", "--help":
		usage()
		return
	default:
		usage()
		os.Exit(2)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "tenvik-networkd:", err)
		os.Exit(1)
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, `usage: tenvik-networkd <command> [flags]

commands:
  serve                       run the control-plane HTTP(S) API and WireGuard sync loop
  worker [-once]              run the read-only RouterOS probe worker
  create-enrollment           create a one-time site VPN enrollment token
  revoke-peer                 revoke an active site VPN peer
  wireguard-sync              render and apply the server WireGuard configuration`)
}

func defaultOverlay() netip.Prefix {
	raw := strings.TrimSpace(os.Getenv("TENVIK_VPN_OVERLAY_CIDR"))
	if raw == "" {
		raw = defaultOverlayCIDR
	}
	prefix, err := netip.ParsePrefix(raw)
	if err == nil && prefix.Addr().Is4() && prefix == prefix.Masked() {
		return prefix
	}
	return netip.MustParsePrefix(defaultOverlayCIDR)
}

func newBox(base config.Base) (*secure.Box, error) {
	return secure.NewBox(base.EncryptionKey)
}

func runServe(args []string) error {
	flags := flag.NewFlagSet("serve", flag.ContinueOnError)
	if err := flags.Parse(args); err != nil {
		return err
	}
	base, err := config.LoadBase()
	if err != nil {
		return err
	}
	wg, err := config.LoadWireGuard()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	logger := log.New(os.Stderr, "tenvik-networkd ", log.LstdFlags)
	db, err := store.Open(ctx, store.Options{
		DatabaseURL:   base.DatabaseURL,
		OverlayCIDR:   wg.OverlayCIDR,
		ServerAddress: wg.ServerAddress,
	})
	if err != nil {
		return err
	}
	defer db.Close()
	box, err := newBox(base)
	if err != nil {
		return err
	}
	service, err := enrollment.New(enrollment.Options{
		Repository: db,
		Box:        box,
		WireGuard:  wg,
		Logger:     logger,
	})
	if err != nil {
		return err
	}
	go service.RunWireGuardSyncLoop(ctx, 15*time.Second)

	handler := httpapi.New(service, base.AdminToken, logger)
	server := &http.Server{
		Addr:              base.ListenAddr,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	serveErr := make(chan error, 1)
	go func() {
		logger.Printf("listening on %s (wireguard config path set=%t, apply=%t)", base.ListenAddr, wg.ConfigPath != "", wg.Apply)
		var err error
		if base.TLSCertFile != "" {
			err = server.ListenAndServeTLS(base.TLSCertFile, base.TLSKeyFile)
		} else {
			err = server.ListenAndServe()
		}
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			serveErr <- err
			return
		}
		serveErr <- nil
	}()

	select {
	case err := <-serveErr:
		return err
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		return server.Shutdown(shutdownCtx)
	}
}

func runWorker(args []string) error {
	flags := flag.NewFlagSet("worker", flag.ContinueOnError)
	once := flags.Bool("once", false, "run one probe tick and exit")
	if err := flags.Parse(args); err != nil {
		return err
	}
	base, err := config.LoadBase()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	db, err := store.Open(ctx, store.Options{
		DatabaseURL: base.DatabaseURL,
		OverlayCIDR: defaultOverlay(),
	})
	if err != nil {
		return err
	}
	defer db.Close()
	box, err := newBox(base)
	if err != nil {
		return err
	}
	logger := log.New(os.Stderr, "tenvik-networkd-worker ", log.LstdFlags)
	probeWorker, err := worker.New(worker.Options{
		Repository: db,
		Box:        box,
		Logger:     logger,
		Interval:   base.ProbeInterval,
	})
	if err != nil {
		return err
	}
	if *once {
		summary, err := probeWorker.Tick(ctx)
		if err != nil {
			return err
		}
		output, err := json.MarshalIndent(summary, "", "  ")
		if err != nil {
			return err
		}
		fmt.Println(string(output))
		return nil
	}
	probeWorker.Run(ctx)
	return nil
}

func runCreateEnrollment(args []string) error {
	flags := flag.NewFlagSet("create-enrollment", flag.ContinueOnError)
	tenantID := flags.String("tenant", "", "tenant UUID")
	siteID := flags.String("site", "", "site UUID")
	name := flags.String("name", "site-vpn-gateway", "gateway name")
	ttl := flags.Duration("ttl", 15*time.Minute, "token lifetime (1m..24h)")
	var routers stringList
	flags.Var(&routers, "router", "router (NAS device) UUID; repeat for each router")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if strings.TrimSpace(*tenantID) == "" || strings.TrimSpace(*siteID) == "" || len(routers) == 0 {
		return errors.New("-tenant, -site and at least one -router are required")
	}
	base, err := config.LoadBase()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	db, err := store.Open(ctx, store.Options{
		DatabaseURL: base.DatabaseURL,
		OverlayCIDR: defaultOverlay(),
	})
	if err != nil {
		return err
	}
	defer db.Close()
	box, err := newBox(base)
	if err != nil {
		return err
	}
	service, err := enrollment.New(enrollment.Options{Repository: db, Box: box})
	if err != nil {
		return err
	}
	created, token, err := service.CreateEnrollmentToken(ctx, *tenantID, *siteID, *name, routers, *ttl)
	if err != nil {
		return err
	}
	fmt.Fprintln(os.Stderr, "This token is shown once. Give it to the site gateway over a secure channel.")
	return json.NewEncoder(os.Stdout).Encode(map[string]any{
		"enrollment": map[string]any{
			"id":        created.ID,
			"token":     token,
			"siteId":    created.SiteID,
			"name":      created.Name,
			"routerIds": created.RouterIDs,
			"expiresAt": created.ExpiresAt,
		},
	})
}

func runRevokePeer(args []string) error {
	flags := flag.NewFlagSet("revoke-peer", flag.ContinueOnError)
	tenantID := flags.String("tenant", "", "tenant UUID")
	peerID := flags.String("peer", "", "VPN peer UUID")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if strings.TrimSpace(*tenantID) == "" || strings.TrimSpace(*peerID) == "" {
		return errors.New("-tenant and -peer are required")
	}
	base, err := config.LoadBase()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	db, err := store.Open(ctx, store.Options{
		DatabaseURL: base.DatabaseURL,
		OverlayCIDR: defaultOverlay(),
	})
	if err != nil {
		return err
	}
	defer db.Close()
	box, err := newBox(base)
	if err != nil {
		return err
	}
	service, err := enrollment.New(enrollment.Options{Repository: db, Box: box})
	if err != nil {
		return err
	}
	revoked, err := service.Revoke(ctx, *tenantID, *peerID)
	if err != nil {
		return err
	}
	fmt.Fprintln(os.Stderr, "Peer revoked in the database. Run the running service or 'wireguard-sync' to remove it from WireGuard.")
	return json.NewEncoder(os.Stdout).Encode(revoked)
}

func runWireGuardSync(args []string) error {
	flags := flag.NewFlagSet("wireguard-sync", flag.ContinueOnError)
	if err := flags.Parse(args); err != nil {
		return err
	}
	base, err := config.LoadBase()
	if err != nil {
		return err
	}
	wg, err := config.LoadWireGuard()
	if err != nil {
		return err
	}
	if wg.ConfigPath == "" {
		return errors.New("TENVIK_WIREGUARD_CONFIG_PATH is required for wireguard-sync")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	db, err := store.Open(ctx, store.Options{
		DatabaseURL:   base.DatabaseURL,
		OverlayCIDR:   wg.OverlayCIDR,
		ServerAddress: wg.ServerAddress,
	})
	if err != nil {
		return err
	}
	defer db.Close()
	box, err := newBox(base)
	if err != nil {
		return err
	}
	service, err := enrollment.New(enrollment.Options{
		Repository: db,
		Box:        box,
		WireGuard:  wg,
	})
	if err != nil {
		return err
	}
	if err := service.SyncWireGuard(ctx); err != nil {
		return err
	}
	fmt.Println("WireGuard configuration synced.")
	return nil
}
