package routergateway

import (
	"bytes"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"net"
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

func mndpTLV(typ uint16, value []byte) []byte {
	out := make([]byte, 4+len(value))
	binary.BigEndian.PutUint16(out[0:2], typ)
	binary.BigEndian.PutUint16(out[2:4], uint16(len(value)))
	copy(out[4:], value)
	return out
}

func TestParseMNDPResponse(t *testing.T) {
	packet := []byte{0, 0, 0, 1}
	packet = append(packet, mndpTLV(1, []byte{0x2c, 0xc8, 0x1b, 0xa1, 0x45, 0x37})...)
	packet = append(packet, mndpTLV(5, []byte("hAP lite"))...)
	packet = append(packet, mndpTLV(7, []byte("6.47.9 (stable)"))...)
	packet = append(packet, mndpTLV(8, []byte("MikroTik"))...)
	packet = append(packet, mndpTLV(12, []byte("RB941-2nD"))...)
	packet = append(packet, mndpTLV(17, []byte{192, 168, 88, 1})...)

	record, ok := parseMNDP(packet)
	if !ok {
		t.Fatal("valid MNDP packet was rejected")
	}
	if record.mac != "2C:C8:1B:A1:45:37" {
		t.Fatalf("mac = %q", record.mac)
	}
	if record.identity != "hAP lite" || record.version != "6.47.9 (stable)" {
		t.Fatalf("identity/version = %q / %q", record.identity, record.version)
	}
	if record.board != "RB941-2nD" || record.ipv4 != "192.168.88.1" {
		t.Fatalf("board/ipv4 = %q / %q", record.board, record.ipv4)
	}
}

func TestParseCapturedMNDPResponse(t *testing.T) {
	raw, err := hex.DecodeString("000000ab000100062cc81ba14537000500084d696b726f54696b00070012362e34372e3920286c6f6e672d7465726d29000800084d696b726f54696b000a0004ea250000000b0009454e5a452d48363959000c000952423934312d326e44000e00010000100006657468657232")
	if err != nil {
		t.Fatal(err)
	}
	record, ok := parseMNDP(raw)
	if !ok {
		t.Fatal("captured MNDP response was rejected")
	}
	if record.mac != "2C:C8:1B:A1:45:37" || record.board != "RB941-2nD" {
		t.Fatalf("mac/board = %q / %q", record.mac, record.board)
	}
	if record.version != "6.47.9 (long-term)" || record.ipv4 != "" {
		t.Fatalf("version/ipv4 = %q / %q", record.version, record.ipv4)
	}
}

func TestMNDPRouterWithoutIPv4UsesMAC(t *testing.T) {
	record := mndpRecord{
		mac:      "2C:C8:1B:A1:45:37",
		identity: "hAP lite",
		version:  "6.47.9",
		board:    "RB941-2nD",
	}
	router := routerFromMNDP(record, &net.UDPAddr{IP: net.IPv4zero})
	if router.Host != "" {
		t.Fatalf("host = %q, want empty for MAC-only device", router.Host)
	}
	if router.MACAddress == nil || *router.MACAddress != "2C:C8:1B:A1:45:37" {
		t.Fatalf("mac = %#v", router.MACAddress)
	}
	if router.Fingerprint != "mndp" {
		t.Fatalf("fingerprint = %q", router.Fingerprint)
	}
}

func TestMergeTCPAndMNDPFindings(t *testing.T) {
	mac := "2C:C8:1B:A1:45:37"
	model := "RB941-2nD"
	tcp := []DiscoveredRouter{{
		Host:        "192.168.88.1",
		Port:        8728,
		Fingerprint: "routeros-api",
		OpenPorts:   []int{8728, 80},
	}}
	mndp := []DiscoveredRouter{{
		Host:        "192.168.88.1",
		MACAddress:  &mac,
		Model:       &model,
		Fingerprint: "mndp",
		OpenPorts:   []int{},
	}}
	merged := mergeDiscoveredRouters(tcp, mndp)
	if len(merged) != 1 {
		t.Fatalf("merged = %d, want 1", len(merged))
	}
	if merged[0].Fingerprint != "routeros-api" || merged[0].Port != 8728 {
		t.Fatalf("tcp fingerprint was lost: %#v", merged[0])
	}
	if merged[0].MACAddress == nil || *merged[0].MACAddress != mac {
		t.Fatalf("mndp mac was lost: %#v", merged[0].MACAddress)
	}
}

func TestWirelessInterfacesAreSkippedForMNDP(t *testing.T) {
	for _, name := range []string{"Wi-Fi", "WLAN", "Wireless LAN adapter Wi-Fi"} {
		if !isWirelessInterface(name) {
			t.Fatalf("wireless interface %q was accepted", name)
		}
	}
	if isWirelessInterface("Ethernet") || isWirelessInterface("Local Area Connection") {
		t.Fatal("wired interface was treated as wireless")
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
