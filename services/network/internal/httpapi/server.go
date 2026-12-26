// Package httpapi exposes the Go network control-plane endpoints:
// one-time VPN enrollment for site gateways and token-authenticated admin
// operations for creating enrollment tokens and revoking peers.
package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/enrollment"
	"github.com/tenvik/tenvik-keyd/services/network/internal/model"
	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
)

type EnrollmentService interface {
	CreateEnrollmentToken(ctx context.Context, tenantID, siteID, name string, routerIDs []string, ttl time.Duration) (model.EnrollmentToken, string, error)
	Enroll(ctx context.Context, token, gatewayName, publicKey string) (enrollment.EnrollResponse, error)
	Revoke(ctx context.Context, tenantID, peerID string) (model.RevokedPeer, error)
}

type Server struct {
	service    EnrollmentService
	adminToken string
	logger     *log.Logger
}

func New(service EnrollmentService, adminToken string, logger *log.Logger) http.Handler {
	if logger == nil {
		logger = log.Default()
	}
	s := &Server{service: service, adminToken: strings.TrimSpace(adminToken), logger: logger}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", s.health)
	mux.HandleFunc("POST /v1/site-vpn/enroll", s.enroll)
	mux.HandleFunc("POST /v1/admin/tenants/{tenantId}/site-vpn/enrollments", s.createEnrollment)
	mux.HandleFunc("POST /v1/admin/tenants/{tenantId}/site-vpn/peers/{peerId}/revoke", s.revokePeer)
	return s.middleware(mux)
}

func (s *Server) middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		defer func() {
			if recovered := recover(); recovered != nil {
				s.logger.Printf("panic while serving %s %s", r.Method, r.URL.Path)
				writeError(w, http.StatusInternalServerError, "internal_error", "The request could not be completed.")
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func (s *Server) health(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "service": "tenvik-networkd"})
}

type enrollRequest struct {
	GatewayName string `json:"gatewayName"`
	PublicKey   string `json:"publicKey"`
}

func (s *Server) enroll(w http.ResponseWriter, r *http.Request) {
	token, ok := bearerToken(r)
	if !ok || !secure.ValidEnrollmentToken(token) {
		writeError(w, http.StatusUnauthorized, "invalid_enrollment_token", "The enrollment token is invalid, expired, used or revoked.")
		return
	}
	var req enrollRequest
	if err := decodeStrictJSON(w, r, 16<<10, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "Send a JSON object with gatewayName and publicKey.")
		return
	}
	response, err := s.service.Enroll(r.Context(), token, req.GatewayName, req.PublicKey)
	if err != nil {
		s.writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, response)
}

type createEnrollmentRequest struct {
	SiteID           string   `json:"siteId"`
	Name             string   `json:"name"`
	RouterIDs        []string `json:"routerIds"`
	ExpiresInMinutes int      `json:"expiresInMinutes"`
}

type enrollmentResponse struct {
	ID          string    `json:"id"`
	Token       string    `json:"token"`
	SiteID      string    `json:"siteId"`
	Name        string    `json:"name"`
	RouterIDs   []string  `json:"routerIds"`
	ExpiresAt   time.Time `json:"expiresAt"`
}

func (s *Server) createEnrollment(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeAdmin(r) {
		writeError(w, http.StatusUnauthorized, "unauthorised", "A valid admin token is required.")
		return
	}
	var req createEnrollmentRequest
	if err := decodeStrictJSON(w, r, 64<<10, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "Send a JSON object with siteId, name, routerIds and expiresInMinutes.")
		return
	}
	ttl := time.Duration(req.ExpiresInMinutes) * time.Minute
	if req.ExpiresInMinutes == 0 {
		ttl = 15 * time.Minute
	}
	created, token, err := s.service.CreateEnrollmentToken(
		r.Context(), r.PathValue("tenantId"), req.SiteID, req.Name, req.RouterIDs, ttl,
	)
	if err != nil {
		s.writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"enrollment": enrollmentResponse{
			ID:        created.ID,
			Token:     token,
			SiteID:    created.SiteID,
			Name:      created.Name,
			RouterIDs: created.RouterIDs,
			ExpiresAt: created.ExpiresAt,
		},
	})
}

func (s *Server) revokePeer(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeAdmin(r) {
		writeError(w, http.StatusUnauthorized, "unauthorised", "A valid admin token is required.")
		return
	}
	revoked, err := s.service.Revoke(r.Context(), r.PathValue("tenantId"), r.PathValue("peerId"))
	if err != nil {
		s.writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, revoked)
}

func (s *Server) authorizeAdmin(r *http.Request) bool {
	if s.adminToken == "" {
		return false
	}
	token, ok := bearerToken(r)
	if !ok {
		return false
	}
	return secure.ConstantTimeEqual(token, s.adminToken)
}

func (s *Server) writeServiceError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, model.ErrTokenUnavailable):
		writeError(w, http.StatusUnauthorized, "invalid_enrollment_token", "The enrollment token is invalid, expired, used or revoked.")
	case errors.Is(err, model.ErrInvalid):
		writeError(w, http.StatusBadRequest, "invalid_request", "One or more request values are invalid.")
	case errors.Is(err, model.ErrConnectorBound):
		writeError(w, http.StatusConflict, "router_connector_bound", "A selected router is still bound to an existing connector. Revoke or move that connector first.")
	case errors.Is(err, model.ErrConflict):
		writeError(w, http.StatusConflict, "conflict", "The site or router already has an active VPN enrollment.")
	case errors.Is(err, model.ErrPrivateManagement):
		writeError(w, http.StatusBadRequest, "router_management_address_not_private", "Each enrolled router must have a private or link-local management IP address.")
	case errors.Is(err, model.ErrOverlayExhausted):
		writeError(w, http.StatusServiceUnavailable, "overlay_pool_exhausted", "No VPN overlay address is available.")
	case errors.Is(err, model.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", "The requested record was not found.")
	case errors.Is(err, context.DeadlineExceeded):
		writeError(w, http.StatusGatewayTimeout, "timeout", "The request timed out.")
	default:
		s.logger.Printf("control-plane request failed: %v", err)
		writeError(w, http.StatusInternalServerError, "internal_error", "The request could not be completed.")
	}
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
