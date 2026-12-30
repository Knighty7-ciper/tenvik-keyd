package routergateway

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestExpandPrivateRange(t *testing.T) {
	hosts, canonical, err := expandPrivateRange("192.168.88.0/30")
	if err != nil {
		t.Fatal(err)
	}
	if canonical != "192.168.88.0/30" || len(hosts) != 2 || hosts[0] != "192.168.88.1" || hosts[1] != "192.168.88.2" {
		t.Fatalf("range = %q hosts = %#v", canonical, hosts)
	}

	hosts, canonical, err = expandPrivateRange("192.168.88.1-3")
	if err != nil {
		t.Fatal(err)
	}
	if canonical != "192.168.88.1-3" || len(hosts) != 3 || hosts[2] != "192.168.88.3" {
		t.Fatalf("last-octet range = %q hosts = %#v", canonical, hosts)
	}

	hosts, _, err = expandPrivateRange("192.168.88.10")
	if err != nil || len(hosts) != 1 || hosts[0] != "192.168.88.10" {
		t.Fatalf("single host = %#v, %v", hosts, err)
	}

	hosts, canonical, err = expandPrivateRange("192.168.88.10/32")
	if err != nil || canonical != "192.168.88.10/32" || len(hosts) != 1 || hosts[0] != "192.168.88.10" {
		t.Fatalf("/32 range = %q hosts = %#v, %v", canonical, hosts, err)
	}

	hosts, _, err = expandPrivateRange("192.168.88.10/31")
	if err != nil || len(hosts) != 2 || hosts[0] != "192.168.88.10" || hosts[1] != "192.168.88.11" {
		t.Fatalf("/31 range = %#v, %v", hosts, err)
	}
}

func TestExpandPrivateRangeRefusesPublicAndLargeScopes(t *testing.T) {
	for _, input := range []string{"8.8.8.0/24", "172.15.0.0/24", "192.168.0.0/16", "192.168.1.1-300", "", "example.com"} {
		if _, _, err := expandPrivateRange(input); err == nil {
			t.Fatalf("input %q was accepted", input)
		}
	}
}

func TestGatewayRequiresBearerToken(t *testing.T) {
	gateway := New(Options{Token: "router-gateway-token-that-is-long-enough"})
	request := httptest.NewRequest(http.MethodPost, "/v1/discover", bytes.NewBufferString(`{"range":"192.168.88.0/24"}`))
	response := httptest.NewRecorder()
	gateway.Handler().ServeHTTP(response, request)
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", response.Code)
	}
}

func TestGatewayHealthAndValidation(t *testing.T) {
	token := "router-gateway-token-that-is-long-enough"
	gateway := New(Options{Token: token})
	handler := gateway.Handler()

	health := httptest.NewRecorder()
	handler.ServeHTTP(health, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	if health.Code != http.StatusOK {
		t.Fatalf("health status = %d", health.Code)
	}

	request := httptest.NewRequest(http.MethodPost, "/v1/router/read", bytes.NewBufferString(`{"host":"8.8.8.8","port":8728,"username":"admin","password":"x","operation":"system"}`))
	request.Header.Set("Authorization", "Bearer "+token)
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	if response.Code != http.StatusBadRequest {
		t.Fatalf("public host status = %d, want 400", response.Code)
	}

	request = httptest.NewRequest(http.MethodPost, "/v1/router/read", bytes.NewBufferString(`{"host":"192.168.88.10","port":8728,"username":"admin","password":"x","operation":"write_everything"}`))
	request.Header.Set("Authorization", "Bearer "+token)
	response = httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	if response.Code != http.StatusBadRequest {
		t.Fatalf("unsupported operation status = %d, want 400", response.Code)
	}
	var body map[string]string
	_ = json.Unmarshal(response.Body.Bytes(), &body)
	if body["error"] != "unsupported_operation" {
		t.Fatalf("error = %q", body["error"])
	}
}
