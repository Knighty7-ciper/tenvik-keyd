package routergateway

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestGatewayVersionSupportsRouterOperations(t *testing.T) {
	cases := []struct {
		version string
		want    bool
	}{
		{"tenvik-router-gateway/1.0", false},
		{"1.0.0", false},
		{"", false},
		{"tenvik-router-gateway/1.1", true},
		{"tenvik-router-gateway/1.1.4", true},
		{"tenvik-router-gateway/1.2-beta", true},
		{"tenvik-router-gateway/2.0", true},
	}
	for _, tc := range cases {
		if got := gatewaySupportsRouterOperations(tc.version); got != tc.want {
			t.Errorf("gatewaySupportsRouterOperations(%q) = %v, want %v", tc.version, got, tc.want)
		}
	}
}

func TestOldGatewayRejectsRouterOperationJob(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"job": map[string]any{
				"id":        "op-1",
				"kind":      "router_operation",
				"operation": "hotspot_setup",
				"options":   map[string]any{},
				"router": map[string]any{
					"id":       "router-1",
					"host":     "192.168.88.1",
					"port":     8728,
					"username": "admin",
					"password": "secret",
				},
			},
		})
	}))
	defer server.Close()

	_, err := pollForCollectorJob(
		context.Background(),
		server.Client(),
		server.URL,
		"isc_test_token",
		"tenvik-router-gateway/1.0",
	)
	if err == nil {
		t.Fatal("old gateway accepted a router_operation job")
	}
}
