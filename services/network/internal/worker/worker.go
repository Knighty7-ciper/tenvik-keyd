// Package worker runs the read-only RouterOS probe over enrolled site VPN
// relays. A router that is still bound to an existing Windows connector is
// skipped so connector ownership remains authoritative until an operator moves
// it explicitly.
package worker

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"log"
	"net"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/model"
	"github.com/tenvik/tenvik-keyd/services/network/internal/routeros"
	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
)

type Repository interface {
	ListTenantIDs(ctx context.Context) ([]string, error)
	ListProbeTargets(ctx context.Context, tenantID string) ([]model.ProbeTarget, error)
	RecordProbe(ctx context.Context, record model.ProbeRecord) error
}

type Options struct {
	Repository Repository
	Box        *secure.Box
	Logger     *log.Logger
	Interval   time.Duration
	Timeout    time.Duration
	Env        func(string) string
	Now        func() time.Time
}

type Worker struct {
	repo     Repository
	box      *secure.Box
	logger   *log.Logger
	interval time.Duration
	timeout  time.Duration
	env      func(string) string
	now      func() time.Time
}

type Summary struct {
	Tenants   int
	Probed    int
	Healthy   int
	Unhealthy int
	Skipped   int
	Errors    []string
}

func New(opts Options) (*Worker, error) {
	if opts.Repository == nil || opts.Box == nil {
		return nil, errors.New("repository and encryption box are required")
	}
	logger := opts.Logger
	if logger == nil {
		logger = log.Default()
	}
	env := opts.Env
	if env == nil {
		env = os.Getenv
	}
	now := opts.Now
	if now == nil {
		now = time.Now
	}
	interval := opts.Interval
	if interval <= 0 {
		interval = 5 * time.Minute
	}
	timeout := opts.Timeout
	if timeout <= 0 {
		timeout = 8 * time.Second
	}
	return &Worker{
		repo:     opts.Repository,
		box:      opts.Box,
		logger:   logger,
		interval: interval,
		timeout:  timeout,
		env:      env,
		now:      now,
	}, nil
}

func (w *Worker) Run(ctx context.Context) {
	if summary, err := w.Tick(ctx); err != nil {
		w.logger.Printf("probe tick failed: %v", err)
	} else {
		w.logger.Printf("probe tick: tenants=%d probed=%d healthy=%d unhealthy=%d skipped=%d",
			summary.Tenants, summary.Probed, summary.Healthy, summary.Unhealthy, summary.Skipped)
	}
	ticker := time.NewTicker(w.interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if summary, err := w.Tick(ctx); err != nil {
				w.logger.Printf("probe tick failed: %v", err)
			} else {
				w.logger.Printf("probe tick: tenants=%d probed=%d healthy=%d unhealthy=%d skipped=%d",
					summary.Tenants, summary.Probed, summary.Healthy, summary.Unhealthy, summary.Skipped)
			}
		}
	}
}

func (w *Worker) Tick(ctx context.Context) (Summary, error) {
	tenants, err := w.repo.ListTenantIDs(ctx)
	if err != nil {
		return Summary{}, err
	}
	summary := Summary{Tenants: len(tenants)}
	for _, tenantID := range tenants {
		if ctx.Err() != nil {
			return summary, ctx.Err()
		}
		targets, err := w.repo.ListProbeTargets(ctx, tenantID)
		if err != nil {
			message := "list probe targets for tenant " + tenantID + ": " + err.Error()
			w.logger.Printf("%s", message)
			summary.Errors = append(summary.Errors, message)
			continue
		}
		for _, target := range targets {
			if ctx.Err() != nil {
				return summary, ctx.Err()
			}
			if target.ConnectorBound {
				summary.Skipped++
				w.logger.Printf("router %s is connector-bound; VPN probe skipped", target.Name)
				continue
			}
			if !target.RouterIsActive {
				continue
			}
			summary.Probed++
			record := w.probe(ctx, target)
			if record.OK {
				summary.Healthy++
			} else {
				summary.Unhealthy++
				w.logger.Printf("router %s probe failed: %s", target.Name, record.HealthError)
			}
			if err := w.repo.RecordProbe(ctx, record); err != nil {
				message := "record probe for router " + target.Name + ": " + err.Error()
				w.logger.Printf("%s", message)
				summary.Errors = append(summary.Errors, message)
			}
		}
	}
	return summary, nil
}

func (w *Worker) probe(ctx context.Context, target model.ProbeTarget) model.ProbeRecord {
	checkedAt := w.now().UTC()
	record := model.ProbeRecord{
		TenantID:     target.TenantID,
		NasDeviceID:  target.NasDeviceID,
		HealthStatus: "unknown",
		CheckedAt:    checkedAt,
	}
	recordError := func(message string) model.ProbeRecord {
		record.OK = false
		record.HealthError = truncate(message, 800)
		return record
	}

	username := target.RouterUsername
	storedPassword := target.RouterPassword
	if username == "" && storedPassword == "" {
		username = w.env("ROUTEROS_USER")
	}
	if storedPassword == "" && target.RouterUsername == "" {
		storedPassword = w.env("ROUTEROS_PASSWORD")
	}
	if username == "" || storedPassword == "" {
		return recordError("no RouterOS credentials are configured for this router")
	}
	password, err := w.box.ReadCredential(target.TenantID, "router_password", storedPassword)
	if err != nil {
		return recordError("the stored RouterOS password could not be decrypted")
	}
	if password == "" {
		return recordError("no RouterOS credentials are configured for this router")
	}

	tlsConfig, allowPlaintext, err := w.transport(target)
	if err != nil {
		return recordError(err.Error())
	}
	addr := net.JoinHostPort(target.OverlayIP, strconv.Itoa(target.OverlayPort))
	client, err := routeros.NewClient(routeros.Options{
		Addr:           addr,
		Username:       username,
		Password:       password,
		Timeout:        w.timeout,
		TLS:            tlsConfig,
		AllowPlaintext: allowPlaintext,
	})
	if err != nil {
		return recordError(err.Error())
	}
	defer client.Close()

	probeCtx, cancel := context.WithTimeout(ctx, w.timeout*2)
	defer cancel()
	if err := client.Connect(probeCtx); err != nil {
		record.HealthStatus = failureHealthStatus(err)
		return recordError(err.Error())
	}
	resource, err := client.SystemResource(probeCtx)
	if err != nil {
		record.HealthStatus = failureHealthStatus(err)
		return recordError(err.Error())
	}
	identity, err := client.SystemIdentity(probeCtx)
	if err != nil {
		record.HealthStatus = failureHealthStatus(err)
		return recordError(err.Error())
	}

	record.OK = true
	record.HealthStatus = "online"
	record.HealthError = ""
	record.CPU = routeros.ParseInt(resource["cpu-load"])
	record.Memory = routeros.ParseInt(resource["free-memory"])
	record.FreeDiskKb = routeros.ParseInt(resource["free-hdd-space"])
	record.UptimeSeconds = routeros.ParseUptimeSeconds(resource["uptime"])
	record.Version = strings.TrimSpace(resource["version"])
	record.Model = strings.TrimSpace(resource["board-name"])
	if record.Model == "" {
		record.Model = strings.TrimSpace(resource["platform"])
	}
	record.RouterIdentity = strings.TrimSpace(identity)
	return record
}

func failureHealthStatus(err error) string {
	var authErr *routeros.AuthError
	var configErr *routeros.ConfigError
	if errors.As(err, &authErr) || errors.As(err, &configErr) {
		return "unknown"
	}
	return "offline"
}

func (w *Worker) transport(target model.ProbeTarget) (*tls.Config, bool, error) {
	useTLS := target.APIPort == 8729
	if raw := strings.TrimSpace(w.env("ROUTEROS_API_TLS")); raw != "" {
		parsed, err := strconv.ParseBool(raw)
		if err != nil {
			return nil, false, &routeros.ConfigError{Message: "ROUTEROS_API_TLS must be true or false"}
		}
		useTLS = parsed
	}
	if useTLS {
		ca := strings.TrimSpace(w.env("ROUTEROS_API_CA"))
		if ca == "" {
			return nil, false, &routeros.ConfigError{Message: "RouterOS API-SSL is enabled but ROUTEROS_API_CA is not configured"}
		}
		pool := x509.NewCertPool()
		pemBytes := []byte(ca)
		if !strings.Contains(ca, "BEGIN CERTIFICATE") {
			raw, err := os.ReadFile(ca)
			if err != nil {
				return nil, false, &routeros.ConfigError{Message: "could not read ROUTEROS_API_CA certificate file"}
			}
			pemBytes = raw
		}
		if !pool.AppendCertsFromPEM(pemBytes) {
			return nil, false, &routeros.ConfigError{Message: "ROUTEROS_API_CA does not contain a valid PEM certificate"}
		}
		return &tls.Config{
			RootCAs:    pool,
			ServerName: target.RouterHost,
			MinVersion: tls.VersionTLS12,
		}, false, nil
	}
	if raw := strings.TrimSpace(w.env("ROUTEROS_API_ALLOW_PLAINTEXT")); raw != "" {
		allowed, err := strconv.ParseBool(raw)
		if err == nil && allowed {
			return nil, true, nil
		}
	}
	return nil, false, &routeros.ConfigError{Message: "Plaintext RouterOS API is disabled; use API-SSL with a trusted CA or explicitly opt in for the WireGuard overlay"}
}

func truncate(value string, max int) string {
	if len(value) <= max {
		return value
	}
	return value[:max]
}
