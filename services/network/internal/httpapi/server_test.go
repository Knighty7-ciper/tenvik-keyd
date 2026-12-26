package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/enrollment"
	"github.com/tenvik/tenvik-keyd/services/network/internal/model"
)

const (
	apiTestToken  = "tnv_vpn_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
	apiAdminToken = "test-admin-token-that-is-long-and-not-logged"
)

type fakeService struct {
	createCalls  int
	createTenant string
	createSite   string
	createName   string
	createIDs    []string
	createTTL    time.Duration
	createErr    error

	enrollCalls  int
	enrollToken  string
	enrollName   string
	enrollKey    string
	enrollErr    error
	enrollResult enrollment.EnrollResponse

	revokeCalls  int
	revokeTenant string
	revokePeer   string
	revokeErr    error
	revokeResult model.RevokedPeer
}

func (f *fakeService) CreateEnrollmentToken(_ context.Context, tenantID, siteID, name string, routerIDs []string, ttl time.Duration) (model.EnrollmentToken, string, error) {
	f.createCalls++
	f.createTenant = tenantID
	f.createSite = siteID
	f.createName = name
	f.createIDs = append([]string(nil), routerIDs...)
	f.createTTL = ttl
	if f.createErr != nil {
		return model.EnrollmentToken{}, "", f.createErr
	}
	return model.EnrollmentToken{
		ID: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", TenantID: tenantID, SiteID: siteID,
		Name: name, RouterIDs: routerIDs, ExpiresAt: time.Date(2026, 12, 26, 13, 0, 0, 0, time.UTC),
	}, apiTestToken, nil
}

func (f *fakeService) Enroll(_ context.Context, token, gatewayName, publicKey string) (enrollment.EnrollResponse, error) {
	f.enrollCalls++
	f.enrollToken = token
	f.enrollName = gatewayName
	f.enrollKey = publicKey
	if f.enrollErr != nil {
		return enrollment.EnrollResponse{}, f.enrollErr
	}
	if f.enrollResult.PeerID != "" {
		return f.enrollResult, nil
	}
	return enrollment.EnrollResponse{
		PeerID: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", SiteID: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
		OverlayAddress: "100.64.0.2", OverlayCIDR: "100.64.0.0/16", ServerOverlayAddress: "100.64.0.1",
		ServerPublicKey: "server-public-key", Endpoint: "vpn.example.com:51820", PresharedKey: "psk",
		PersistentKeepaliveSeconds: 25,
		Routes:                     []model.EnrollmentRoute{{RouteID: "route", RouterID: "router", ListenPort: 20000, TargetHost: "192.168.50.1", TargetPort: 8728}},
	}, nil
}

func (f *fakeService) Revoke(_ context.Context, tenantID, peerID string) (model.RevokedPeer, error) {
	f.revokeCalls++
	f.revokeTenant = tenantID
	f.revokePeer = peerID
	if f.revokeErr != nil {
		return model.RevokedPeer{}, f.revokeErr
	}
	if f.revokeResult.PeerID != "" {
		return f.revokeResult, nil
	}
	return model.RevokedPeer{PeerID: peerID, Status: "revoked", RevokedAt: time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)}, nil
}

func newTestHandler(service EnrollmentService) http.Handler {
	logger := log.New(io.Discard, "", 0)
	return New(service, apiAdminToken, logger)
}

func requestJSON(t *testing.T, handler http.Handler, method, path, body, token string) *httptest.ResponseRecorder {
	t.Helper()
	var reader io.Reader
	if body != "" {
		reader = strings.NewReader(body)
	}
	req := httptest.NewRequest(method, path, reader)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func decodeErrorCode(t *testing.T, rec *httptest.ResponseRecorder) string {
	t.Helper()
	var body struct {
		Error string `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode error body %q: %v", rec.Body.String(), err)
	}
	return body.Error
}

func TestHealth(t *testing.T) {
	handler := newTestHandler(&fakeService{})
	rec := requestJSON(t, handler, http.MethodGet, "/healthz", "", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	if rec.Header().Get("Cache-Control") != "no-store" || rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("missing security headers: %v", rec.Header())
	}
	if !strings.Contains(rec.Body.String(), `"ok":true`) {
		t.Fatalf("body = %s", rec.Body.String())
	}
}

func TestEnrollRequiresBearerTokenAndValidBody(t *testing.T) {
	service := &fakeService{}
	handler := newTestHandler(service)
	for _, token := range []string{"", "wrong", "tnv_vpn_short"} {
		rec := requestJSON(t, handler, http.MethodPost, "/v1/site-vpn/enroll", `{"gatewayName":"site-a","publicKey":"key"}`, token)
		if rec.Code != http.StatusUnauthorized || decodeErrorCode(t, rec) != "invalid_enrollment_token" {
			t.Fatalf("token %q: status=%d body=%s", token, rec.Code, rec.Body.String())
		}
	}
	if service.enrollCalls != 0 {
		t.Fatal("service was called for an invalid token")
	}
	rec := requestJSON(t, handler, http.MethodPost, "/v1/site-vpn/enroll", `{"gatewayName":"site-a","publicKey":"key","extra":true}`, apiTestToken)
	if rec.Code != http.StatusBadRequest || decodeErrorCode(t, rec) != "invalid_request" {
		t.Fatalf("unknown field: status=%d body=%s", rec.Code, rec.Body.String())
	}
	if service.enrollCalls != 0 {
		t.Fatal("service was called for invalid JSON")
	}
}

func TestEnrollSuccessAndErrorMapping(t *testing.T) {
	service := &fakeService{}
	handler := newTestHandler(service)
	rec := requestJSON(t, handler, http.MethodPost, "/v1/site-vpn/enroll", `{"gatewayName":"site-a","publicKey":"gateway-public-key"}`, apiTestToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d body=%s", rec.Code, rec.Body.String())
	}
	if service.enrollCalls != 1 || service.enrollToken != apiTestToken || service.enrollName != "site-a" || service.enrollKey != "gateway-public-key" {
		t.Fatalf("service calls/input = %d %q %q %q", service.enrollCalls, service.enrollToken, service.enrollName, service.enrollKey)
	}
	var response map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if response["overlayAddress"] != "100.64.0.2" || response["endpoint"] != "vpn.example.com:51820" {
		t.Fatalf("response = %v", response)
	}

	cases := []struct {
		err    error
		status int
		code   string
	}{
		{model.ErrTokenUnavailable, http.StatusUnauthorized, "invalid_enrollment_token"},
		{model.ErrConnectorBound, http.StatusConflict, "router_connector_bound"},
		{model.ErrInvalid, http.StatusBadRequest, "invalid_request"},
		{model.ErrConflict, http.StatusConflict, "conflict"},
		{model.ErrPrivateManagement, http.StatusBadRequest, "router_management_address_not_private"},
		{model.ErrOverlayExhausted, http.StatusServiceUnavailable, "overlay_pool_exhausted"},
	}
	for _, tc := range cases {
		service.enrollErr = tc.err
		rec := requestJSON(t, handler, http.MethodPost, "/v1/site-vpn/enroll", `{"gatewayName":"site-a","publicKey":"gateway-public-key"}`, apiTestToken)
		if rec.Code != tc.status || decodeErrorCode(t, rec) != tc.code {
			t.Fatalf("error %v: status=%d body=%s, want %d %s", tc.err, rec.Code, rec.Body.String(), tc.status, tc.code)
		}
	}
}

func TestAdminCreateEnrollmentRequiresAdminToken(t *testing.T) {
	service := &fakeService{}
	handler := newTestHandler(service)
	tenantID := "11111111-1111-4111-8111-111111111111"
	path := "/v1/admin/tenants/" + tenantID + "/site-vpn/enrollments"
	body := `{"siteId":"22222222-2222-4222-8222-222222222222","name":"site-a","routerIds":["33333333-3333-4333-8333-333333333333"],"expiresInMinutes":20}`
	for _, token := range []string{"", "wrong-admin-token", apiTestToken} {
		rec := requestJSON(t, handler, http.MethodPost, path, body, token)
		if rec.Code != http.StatusUnauthorized || decodeErrorCode(t, rec) != "unauthorised" {
			t.Fatalf("token %q: status=%d body=%s", token, rec.Code, rec.Body.String())
		}
	}
	if service.createCalls != 0 {
		t.Fatal("service was called without a valid admin token")
	}
	rec := requestJSON(t, handler, http.MethodPost, path, body, apiAdminToken)
	if rec.Code != http.StatusCreated {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
	if service.createCalls != 1 || service.createTenant != tenantID || service.createSite != "22222222-2222-4222-8222-222222222222" ||
		service.createName != "site-a" || len(service.createIDs) != 1 || service.createTTL != 20*time.Minute {
		t.Fatalf("service input = %+v", service)
	}
	var response struct {
		Enrollment struct {
			ID        string    `json:"id"`
			Token     string    `json:"token"`
			SiteID    string    `json:"siteId"`
			ExpiresAt time.Time `json:"expiresAt"`
		} `json:"enrollment"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if response.Enrollment.Token != apiTestToken || response.Enrollment.ID == "" || response.Enrollment.SiteID == "" || response.Enrollment.ExpiresAt.IsZero() {
		t.Fatalf("response = %+v", response)
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("token response is cacheable")
	}

	rec = requestJSON(t, handler, http.MethodPost, path, `{"siteId":"x","name":"site-a","routerIds":[],"unknown":1}`, apiAdminToken)
	if rec.Code != http.StatusBadRequest || service.createCalls != 1 {
		t.Fatalf("unknown field accepted: status=%d calls=%d", rec.Code, service.createCalls)
	}
}

func TestAdminCreateEnrollmentDefaultTTLAndErrorMapping(t *testing.T) {
	service := &fakeService{}
	handler := newTestHandler(service)
	path := "/v1/admin/tenants/11111111-1111-4111-8111-111111111111/site-vpn/enrollments"
	body := `{"siteId":"22222222-2222-4222-8222-222222222222","name":"site-a","routerIds":["33333333-3333-4333-8333-333333333333"]}`
	rec := requestJSON(t, handler, http.MethodPost, path, body, apiAdminToken)
	if rec.Code != http.StatusCreated || service.createTTL != 15*time.Minute {
		t.Fatalf("status=%d ttl=%v body=%s", rec.Code, service.createTTL, rec.Body.String())
	}
	service.createErr = model.ErrConnectorBound
	rec = requestJSON(t, handler, http.MethodPost, path, body, apiAdminToken)
	if rec.Code != http.StatusConflict || decodeErrorCode(t, rec) != "router_connector_bound" {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
}

func TestAdminRevokePeer(t *testing.T) {
	service := &fakeService{}
	handler := newTestHandler(service)
	tenantID := "11111111-1111-4111-8111-111111111111"
	peerID := "55555555-5555-4555-8555-555555555555"
	path := "/v1/admin/tenants/" + tenantID + "/site-vpn/peers/" + peerID + "/revoke"
	rec := requestJSON(t, handler, http.MethodPost, path, "", "")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("missing admin token status = %d", rec.Code)
	}
	rec = requestJSON(t, handler, http.MethodPost, path, "", apiAdminToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
	if service.revokeCalls != 1 || service.revokeTenant != tenantID || service.revokePeer != peerID {
		t.Fatalf("revoke input = %s %s", service.revokeTenant, service.revokePeer)
	}
	if !strings.Contains(rec.Body.String(), `"status":"revoked"`) {
		t.Fatalf("body=%s", rec.Body.String())
	}
	service.revokeErr = model.ErrNotFound
	rec = requestJSON(t, handler, http.MethodPost, path, "", apiAdminToken)
	if rec.Code != http.StatusNotFound || decodeErrorCode(t, rec) != "not_found" {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
}

func TestDisabledAdminEndpointsRejectAll(t *testing.T) {
	handler := New(&fakeService{}, "", log.New(io.Discard, "", 0))
	path := "/v1/admin/tenants/11111111-1111-4111-8111-111111111111/site-vpn/enrollments"
	rec := requestJSON(t, handler, http.MethodPost, path, `{"siteId":"x","name":"x","routerIds":[]}`, "any-token")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
}

func TestOversizedBodyRejected(t *testing.T) {
	handler := newTestHandler(&fakeService{})
	big := bytes.Repeat([]byte("a"), 70<<10)
	body := `{"siteId":"x","name":"` + string(big) + `","routerIds":[]}`
	rec := requestJSON(t, handler, http.MethodPost, "/v1/admin/tenants/11111111-1111-4111-8111-111111111111/site-vpn/enrollments", body, apiAdminToken)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
}
