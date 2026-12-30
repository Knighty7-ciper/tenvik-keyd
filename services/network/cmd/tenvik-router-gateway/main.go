// tenvik-router-gateway runs on the operator's LAN and gives the hosted
// Tenvik platform a protected path to private MikroTik routers.
//
// It exposes discovery and fixed read-only RouterOS operations. It never
// accepts arbitrary RouterOS command words and never opens a listening socket
// on the public internet. Run it on a site machine and publish it only through
// an existing VPN or private tunnel.
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/routergateway"
)

func main() {
	logger := log.New(os.Stderr, "tenvik-router-gateway ", log.LstdFlags)
	listenAddr := strings.TrimSpace(os.Getenv("TENVIK_ROUTER_GATEWAY_LISTEN_ADDR"))
	if listenAddr == "" {
		listenAddr = "127.0.0.1:8790"
	}
	token := strings.TrimSpace(os.Getenv("TENVIK_ROUTER_GATEWAY_TOKEN"))
	if len(token) < 32 {
		logger.Fatal("TENVIK_ROUTER_GATEWAY_TOKEN must be set and at least 32 characters")
	}

	gateway := routergateway.New(routergateway.Options{
		Token:  token,
		Logger: logger,
	})
	server := &http.Server{
		Addr:              listenAddr,
		Handler:           gateway.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       20 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	certFile := strings.TrimSpace(os.Getenv("TENVIK_ROUTER_GATEWAY_TLS_CERT_FILE"))
	keyFile := strings.TrimSpace(os.Getenv("TENVIK_ROUTER_GATEWAY_TLS_KEY_FILE"))
	if (certFile == "") != (keyFile == "") {
		logger.Fatal("set both TENVIK_ROUTER_GATEWAY_TLS_CERT_FILE and TENVIK_ROUTER_GATEWAY_TLS_KEY_FILE, or neither")
	}

	errCh := make(chan error, 1)
	go func() {
		logger.Printf("listening on %s (TLS=%t)", listenAddr, certFile != "")
		var err error
		if certFile != "" {
			err = server.ListenAndServeTLS(certFile, keyFile)
		} else {
			err = server.ListenAndServe()
		}
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
			return
		}
		errCh <- nil
	}()

	select {
	case err := <-errCh:
		if err != nil {
			logger.Fatal(err)
		}
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdownCtx)
	}
}
