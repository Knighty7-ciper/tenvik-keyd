package routergateway

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/routeros"
	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
)

type Options struct {
	Token           string
	Logger          *log.Logger
	RouterTimeout   time.Duration
	DiscoverTimeout time.Duration
	Env             func(string) string
}

type Gateway struct {
	token           string
	logger          *log.Logger
	routerTimeout   time.Duration
	discoverTimeout time.Duration
	env             func(string) string
}

func New(opts Options) *Gateway {
	logger := opts.Logger
	if logger == nil {
		logger = log.Default()
	}
	env := opts.Env
	if env == nil {
		env = os.Getenv
	}
	routerTimeout := opts.RouterTimeout
	if routerTimeout <= 0 {
		routerTimeout = 12 * time.Second
	}
	discoverTimeout := opts.DiscoverTimeout
	if discoverTimeout <= 0 {
		discoverTimeout = 45 * time.Second
	}
	return &Gateway{
		token:           strings.TrimSpace(opts.Token),
		logger:          logger,
		routerTimeout:   routerTimeout,
		discoverTimeout: discoverTimeout,
		env:             env,
	}
}

func (g *Gateway) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", g.health)
	mux.HandleFunc("POST /v1/discover", g.authorized(g.discover))
	mux.HandleFunc("POST /v1/router/read", g.authorized(g.readRouter))
	return g.middleware(mux)
}

func (g *Gateway) middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		defer func() {
			if recovered := recover(); recovered != nil {
				g.logger.Printf("panic while serving %s %s", r.Method, r.URL.Path)
				writeError(w, http.StatusInternalServerError, "internal_error", "The request could not be completed.")
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func (g *Gateway) authorized(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token, ok := bearerToken(r)
		if !ok || g.token == "" || !secure.ConstantTimeEqual(token, g.token) {
			writeError(w, http.StatusUnauthorized, "unauthorised", "A valid router gateway token is required.")
			return
		}
		next(w, r)
	}
}

func (g *Gateway) health(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "service": "tenvik-router-gateway"})
}

type discoverRequest struct {
	Range string `json:"range"`
}

func (g *Gateway) discover(w http.ResponseWriter, r *http.Request) {
	var req discoverRequest
	if err := decodeStrictJSON(w, r, 16<<10, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "Send a JSON object with a private range.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), g.discoverTimeout)
	defer cancel()
	result, err := ScanPrivateRange(ctx, req.Range)
	if err != nil {
		status := http.StatusBadRequest
		code := "invalid_range"
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
			status = http.StatusGatewayTimeout
			code = "discovery_timeout"
		}
		writeError(w, status, code, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

type routerReadRequest struct {
	Host      string `json:"host"`
	Port      int    `json:"port"`
	Username  string `json:"username"`
	Password  string `json:"password"`
	Operation string `json:"operation"`
}

func (g *Gateway) readRouter(w http.ResponseWriter, r *http.Request) {
	var req routerReadRequest
	if err := decodeStrictJSON(w, r, 16<<10, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "Send host, port, username, password and operation.")
		return
	}
	req.Host = strings.TrimSpace(req.Host)
	req.Username = strings.TrimSpace(req.Username)
	req.Operation = strings.TrimSpace(req.Operation)
	if !allowedRouterHost(req.Host) {
		writeError(w, http.StatusBadRequest, "invalid_host", "Router host must be a private LAN address or local hostname.")
		return
	}
	if req.Port < 1 || req.Port > 65535 {
		writeError(w, http.StatusBadRequest, "invalid_port", "Router port must be between 1 and 65535.")
		return
	}
	if req.Username == "" {
		writeError(w, http.StatusBadRequest, "missing_username", "RouterOS username is required.")
		return
	}
	switch req.Operation {
	case "system", "hotspot_live", "live", "discovery_tables":
	default:
		writeError(w, http.StatusBadRequest, "unsupported_operation", "Operation must be system, hotspot_live, live or discovery_tables.")
		return
	}

	tlsConfig, allowPlaintext, err := g.routerTransport(req.Host, req.Port)
	if err != nil {
		writeError(w, http.StatusBadRequest, "router_transport_config", err.Error())
		return
	}
	client, err := routeros.NewClient(routeros.Options{
		Addr:           net.JoinHostPort(req.Host, strconv.Itoa(req.Port)),
		Username:       req.Username,
		Password:       req.Password,
		Timeout:        g.routerTimeout,
		TLS:            tlsConfig,
		AllowPlaintext: allowPlaintext,
	})
	if err != nil {
		writeError(w, http.StatusBadRequest, "router_config", err.Error())
		return
	}
	defer client.Close()

	ctx, cancel := context.WithTimeout(r.Context(), g.routerTimeout)
	defer cancel()
	if err := client.Connect(ctx); err != nil {
		writeError(w, http.StatusBadGateway, "router_unreachable", err.Error())
		return
	}

	switch req.Operation {
	case "system":
		resource, err := client.SystemResource(ctx)
		if err != nil {
			writeError(w, http.StatusBadGateway, "router_read_failed", err.Error())
			return
		}
		identity, _ := client.SystemIdentity(ctx)
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":        true,
			"operation": req.Operation,
			"data": map[string]any{
				"resource": resource,
				"identity": identity,
			},
		})
	case "hotspot_live":
		state, err := client.ReadHotspotLive(ctx)
		if err != nil {
			writeError(w, http.StatusBadGateway, "router_read_failed", err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":        true,
			"operation": req.Operation,
			"data":      state,
		})
	case "live":
		state, err := client.ReadLive(ctx)
		if err != nil {
			writeError(w, http.StatusBadGateway, "router_read_failed", err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":        true,
			"operation": req.Operation,
			"data":      state,
		})
	case "discovery_tables":
		tables, err := client.ReadDiscoveryTables(ctx)
		if err != nil {
			writeError(w, http.StatusBadGateway, "router_read_failed", err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":        true,
			"operation": req.Operation,
			"data":      tables,
		})
	}
}

func (g *Gateway) routerTransport(host string, port int) (*tls.Config, bool, error) {
	if port != 8729 {
		// This service is a LAN-side bridge. Credentials travel from the
		// platform to this service over its protected tunnel; the router leg
		// is the operator's local Ethernet or Wi-Fi.
		return nil, true, nil
	}
	ca := strings.TrimSpace(g.env("ROUTEROS_API_CA"))
	if ca == "" {
		return nil, false, errors.New("API-SSL on port 8729 requires ROUTEROS_API_CA on the router gateway")
	}
	var pemData []byte
	if strings.Contains(ca, "-----BEGIN") {
		pemData = []byte(ca)
	} else {
		data, err := os.ReadFile(ca)
		if err != nil {
			return nil, false, errors.New("ROUTEROS_API_CA could not be read")
		}
		pemData = data
	}
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(pemData) {
		return nil, false, errors.New("ROUTEROS_API_CA is not a valid PEM certificate")
	}
	return &tls.Config{ServerName: host, RootCAs: pool, MinVersion: tls.VersionTLS12}, false, nil
}

func allowedRouterHost(host string) bool {
	if host == "" || strings.ContainsAny(host, " \t\r\n/:@") {
		return false
	}
	if ip := net.ParseIP(host); ip != nil {
		if v4 := ip.To4(); v4 != nil {
			return isPrivateIPv4(v4)
		}
		return ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsPrivate()
	}
	return true
}

func bearerToken(r *http.Request) (string, bool) {
	header := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(header) < 8 || !strings.EqualFold(header[:7], "Bearer ") {
		return "", false
	}
	token := strings.TrimSpace(header[7:])
	if token == "" {
		return "", false
	}
	return token, true
}

func decodeStrictJSON(w http.ResponseWriter, r *http.Request, limit int64, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(dst); err != nil {
		return err
	}
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) {
		return errors.New("request body must contain one JSON object")
	}
	return nil
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]string{"error": code, "message": message})
}
