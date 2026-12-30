// Package routergateway is the LAN-side bridge for Tenvik.
//
// A hosted platform cannot open a TCP socket to a private MikroTik address.
// This service runs on the operator's own network, where the router is
// reachable, and exposes a small bearer-protected HTTP API for discovery and
// fixed read-only RouterOS reads. Expose it to the platform through an
// existing VPN or private tunnel; never expose it directly to the internet.
package routergateway

import (
	"bufio"
	"context"
	"crypto/tls"
	"encoding/binary"
	"errors"
	"fmt"
	"net"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/routeros"
)

const (
	maxDiscoveryHosts = 254
	discoveryWorkers  = 48
)

var (
	ErrInvalidRange = errors.New("range must be a private IPv4 CIDR of /24 or smaller, a private host address, or a last-octet range")
	modelPattern    = regexp.MustCompile(`modelName\s*=\s*['"]([^'"]+)['"]`)
	versionPattern  = regexp.MustCompile(`(?i)RouterOS[_\\s]?version\s*=\s*['"]([^'"]+)['"]`)
	mikrotikPattern = regexp.MustCompile(`(?i)mikrotik|routeros`)
)

// DiscoveredRouter is one router-like device found by a LAN sweep.
type DiscoveredRouter struct {
	Host        string  `json:"host"`
	MACAddress  *string `json:"macAddress,omitempty"`
	Port        int     `json:"port"`
	Model       *string `json:"model"`
	Version     *string `json:"version"`
	Identity    *string `json:"identity"`
	Fingerprint string  `json:"fingerprint"`
	OpenPorts   []int   `json:"openPorts"`
}

// DiscoveryResult is returned by POST /v1/discover.
type DiscoveryResult struct {
	Range          string             `json:"range"`
	HostsChecked   int                `json:"hostsChecked"`
	OpenHosts      int                `json:"openHosts"`
	ReachableHosts []string           `json:"reachableHosts"`
	Routers        []DiscoveredRouter `json:"routers"`
	DurationMs     int64              `json:"durationMs"`
}

type hostProbeResult struct {
	host      string
	openPorts []int
	router    *DiscoveredRouter
	reachable bool
}

var scannedPorts = []int{8728, 8729, 80, 443, 8291}

// ScanPrivateRange sweeps a private range for RouterOS devices.
func ScanPrivateRange(ctx context.Context, input string) (DiscoveryResult, error) {
	started := time.Now()
	hosts, canonical, err := expandPrivateRange(input)
	if err != nil {
		return DiscoveryResult{}, err
	}

	result := DiscoveryResult{
		Range:          canonical,
		HostsChecked:   len(hosts),
		ReachableHosts: []string{},
		Routers:        []DiscoveredRouter{},
	}

	jobs := make(chan string)
	results := make(chan hostProbeResult, len(hosts))
	var wg sync.WaitGroup

	for i := 0; i < discoveryWorkers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for host := range jobs {
				if ctx.Err() != nil {
					return
				}
				results <- probeDiscoveredHost(ctx, host)
			}
		}()
	}
	go func() {
		for _, host := range hosts {
			select {
			case <-ctx.Done():
				close(jobs)
				return
			case jobs <- host:
			}
		}
		close(jobs)
	}()
	go func() {
		wg.Wait()
		close(results)
	}()

	for probe := range results {
		if probe.reachable {
			result.OpenHosts++
			result.ReachableHosts = append(result.ReachableHosts, probe.host)
		}
		if probe.router != nil {
			result.Routers = append(result.Routers, *probe.router)
		}
	}

	// MNDP finds MikroTiks that have no IPv4 address or whose TCP ports are
	// filtered. It is restricted to the wired interface whose subnet contains
	// the requested range, so Wi-Fi is never used for router discovery.
	if len(hosts) > 0 {
		mndp := discoverMNDP(ctx, hosts[0])
		result.Routers = mergeDiscoveredRouters(result.Routers, mndp)
	}

	sort.Strings(result.ReachableHosts)
	sort.Slice(result.Routers, func(i, j int) bool {
		if result.Routers[i].Host == result.Routers[j].Host {
			return valueOrEmpty(result.Routers[i].MACAddress) < valueOrEmpty(result.Routers[j].MACAddress)
		}
		return result.Routers[i].Host < result.Routers[j].Host
	})
	result.DurationMs = time.Since(started).Milliseconds()
	return result, nil
}

func probeDiscoveredHost(ctx context.Context, host string) hostProbeResult {
	probe := hostProbeResult{host: host, openPorts: []int{}}
	if ctx.Err() != nil {
		return probe
	}

	portResults := make(chan int, len(scannedPorts))
	var wg sync.WaitGroup
	for _, port := range scannedPorts {
		wg.Add(1)
		go func(port int) {
			defer wg.Done()
			if probeTCP(host, port, 900*time.Millisecond) {
				portResults <- port
			}
		}(port)
	}
	wg.Wait()
	close(portResults)

	for port := range portResults {
		probe.openPorts = append(probe.openPorts, port)
	}
	if len(probe.openPorts) == 0 {
		return probe
	}
	sort.Ints(probe.openPorts)
	probe.reachable = true

	open := make(map[int]bool, len(probe.openPorts))
	for _, port := range probe.openPorts {
		open[port] = true
	}

	fingerprint := ""
	apiPort := 0
	for _, port := range []int{8728, 8729} {
		if !open[port] {
			continue
		}
		if routeros.ProbeAPI(host, port, 1200*time.Millisecond) {
			fingerprint = "routeros-api"
			apiPort = port
			break
		}
	}

	var model, version *string
	if fingerprint == "" {
		for _, port := range []int{443, 80} {
			if !open[port] {
				continue
			}
			identity := probeWebIdentity(host, port, 1200*time.Millisecond)
			if identity.isMikrotik {
				fingerprint = "mikrotik-web"
				apiPort = 8728
				model = identity.model
				version = identity.version
				break
			}
		}
	}

	if fingerprint == "" {
		return probe
	}

	if model == nil {
		for _, port := range []int{443, 80} {
			if !open[port] {
				continue
			}
			identity := probeWebIdentity(host, port, 1200*time.Millisecond)
			if identity.isMikrotik {
				model = identity.model
				version = identity.version
				break
			}
		}
	}

	probe.router = &DiscoveredRouter{
		Host:        host,
		Port:        apiPort,
		Model:       model,
		Version:     version,
		Fingerprint: fingerprint,
		OpenPorts:   probe.openPorts,
	}
	return probe
}

func probeTCP(host string, port int, timeout time.Duration) bool {
	conn, err := net.DialTimeout("tcp", net.JoinHostPort(host, strconv.Itoa(port)), timeout)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

type webIdentity struct {
	model      *string
	version    *string
	isMikrotik bool
}

func probeWebIdentity(host string, port int, timeout time.Duration) webIdentity {
	addr := net.JoinHostPort(host, strconv.Itoa(port))
	raw, err := net.DialTimeout("tcp", addr, timeout)
	if err != nil {
		return webIdentity{}
	}
	defer raw.Close()
	_ = raw.SetDeadline(time.Now().Add(timeout))

	conn := net.Conn(raw)
	if port == 443 {
		// Fingerprinting only; no credentials are sent during discovery.
		tlsConn := tls.Client(raw, &tls.Config{InsecureSkipVerify: true, ServerName: host}) // #nosec G402 -- public identity probe only
		if err := tlsConn.Handshake(); err != nil {
			return webIdentity{}
		}
		conn = tlsConn
	}
	if _, err := fmt.Fprintf(conn, "GET / HTTP/1.0\r\nHost: %s\r\nUser-Agent: Tenvik-Discovery\r\n\r\n", host); err != nil {
		return webIdentity{}
	}

	reader := bufio.NewReaderSize(conn, 4096)
	buffer := make([]byte, 0, 8192)
	for len(buffer) < 64*1024 {
		chunk := make([]byte, 4096)
		n, err := reader.Read(chunk)
		if n > 0 {
			buffer = append(buffer, chunk[:n]...)
			text := string(buffer)
			model := modelPattern.FindStringSubmatch(text)
			version := versionPattern.FindStringSubmatch(text)
			if len(model) > 1 || len(version) > 1 || mikrotikPattern.MatchString(text) {
				identity := webIdentity{isMikrotik: true}
				if len(model) > 1 {
					value := strings.TrimSpace(model[1])
					if value != "" {
						identity.model = &value
					}
				}
				if len(version) > 1 {
					value := strings.TrimSpace(version[1])
					if value != "" {
						identity.version = &value
					}
				}
				return identity
			}
		}
		if err != nil {
			break
		}
	}
	return webIdentity{}
}

func expandPrivateRange(input string) ([]string, string, error) {
	text := strings.TrimSpace(input)
	if text == "" {
		return nil, "", ErrInvalidRange
	}

	if strings.Contains(text, "/") {
		parts := strings.Split(text, "/")
		if len(parts) != 2 {
			return nil, "", ErrInvalidRange
		}
		baseIP := net.ParseIP(strings.TrimSpace(parts[0])).To4()
		prefix, err := strconv.Atoi(strings.TrimSpace(parts[1]))
		if baseIP == nil || err != nil || prefix < 24 || prefix > 32 || !isPrivateIPv4(baseIP) {
			return nil, "", ErrInvalidRange
		}
		base := uint32(baseIP[0])<<24 | uint32(baseIP[1])<<16 | uint32(baseIP[2])<<8 | uint32(baseIP[3])
		size := uint32(1) << (32 - prefix)
		network := base & ^(size - 1)
		hosts := make([]string, 0, size)
		switch size {
		case 1:
			hosts = append(hosts, uint32ToIPv4(network))
		case 2:
			// /31 is a two-host point-to-point block.
			hosts = append(hosts, uint32ToIPv4(network), uint32ToIPv4(network+1))
		default:
			for offset := uint32(1); offset < size-1; offset++ {
				hosts = append(hosts, uint32ToIPv4(network+offset))
			}
		}
		if len(hosts) == 0 || len(hosts) > maxDiscoveryHosts {
			return nil, "", ErrInvalidRange
		}
		return hosts, fmt.Sprintf("%s/%d", uint32ToIPv4(network), prefix), nil
	}

	if strings.HasSuffix(text, ".") {
		parts := strings.Split(text, ".")
		if len(parts) != 4 || parts[3] != "" {
			return nil, "", ErrInvalidRange
		}
		sample := net.ParseIP(text + "1").To4()
		if sample == nil || !isPrivateIPv4(sample) {
			return nil, "", ErrInvalidRange
		}
		hosts := make([]string, 0, 254)
		for last := 1; last <= 254; last++ {
			hosts = append(hosts, fmt.Sprintf("%s%d", text, last))
		}
		return hosts, text + "1-254", nil
	}

	if strings.Contains(text, "-") {
		lastDash := strings.LastIndex(text, "-")
		leftParts := strings.Split(text[:lastDash], ".")
		if len(leftParts) != 4 {
			return nil, "", ErrInvalidRange
		}
		from, err1 := strconv.Atoi(leftParts[3])
		rightParts := strings.Split(text[lastDash+1:], ".")
		toText := rightParts[len(rightParts)-1]
		to, err2 := strconv.Atoi(toText)
		if err1 != nil || err2 != nil || from < 1 || to > 254 || from > to {
			return nil, "", ErrInvalidRange
		}
		basePrefix := strings.Join(leftParts[:3], ".")
		// If the right side is a full address, its network part must match.
		if len(rightParts) == 4 {
			if strings.Join(rightParts[:3], ".") != basePrefix {
				return nil, "", ErrInvalidRange
			}
		}
		sample := net.ParseIP(fmt.Sprintf("%s.%d", basePrefix, from)).To4()
		if sample == nil || !isPrivateIPv4(sample) {
			return nil, "", ErrInvalidRange
		}
		hosts := make([]string, 0, to-from+1)
		for last := from; last <= to; last++ {
			hosts = append(hosts, fmt.Sprintf("%s.%d", basePrefix, last))
		}
		return hosts, fmt.Sprintf("%s.%d-%d", basePrefix, from, to), nil
	}

	ip := net.ParseIP(text).To4()
	if ip == nil || !isPrivateIPv4(ip) {
		return nil, "", ErrInvalidRange
	}
	return []string{ip.String()}, ip.String(), nil
}

func isPrivateIPv4(ip net.IP) bool {
	if len(ip) != 4 {
		return false
	}
	a, b := ip[0], ip[1]
	return a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168)
}

func uint32ToIPv4(value uint32) string {
	return fmt.Sprintf("%d.%d.%d.%d", byte(value>>24), byte(value>>16), byte(value>>8), byte(value))
}

var mndpQuery = []byte{0, 0, 0, 0}

type mndpRecord struct {
	mac      string
	identity string
	version  string
	platform string
	board    string
	ipv4     string
}

// discoverMNDP broadcasts the MNDP query on the wired interface whose subnet
// contains the scanned address. A router with no IPv4 address still answers
// on its MAC address, so this finds devices that a TCP port scan cannot see.
func discoverMNDP(ctx context.Context, sampleHost string) []DiscoveredRouter {
	target := net.ParseIP(strings.TrimSpace(sampleHost)).To4()
	if target == nil || !isPrivateIPv4(target) {
		return nil
	}
	interfaces, err := net.Interfaces()
	if err != nil {
		return nil
	}

	type localNetwork struct {
		ip      net.IP
		network *net.IPNet
	}
	var matches []localNetwork
	for _, iface := range interfaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		if isWirelessInterface(iface.Name) {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, addr := range addrs {
			ipnet, ok := addr.(*net.IPNet)
			if !ok || ipnet.IP.To4() == nil {
				continue
			}
			if ipnet.Contains(target) {
				matches = append(matches, localNetwork{ip: ipnet.IP.To4(), network: ipnet})
			}
		}
	}
	if len(matches) == 0 {
		return nil
	}

	found := map[string]DiscoveredRouter{}
	for _, local := range matches {
		if ctx.Err() != nil {
			break
		}
		// Bind port 5678 on the wired interface. MNDP uses 5678 as both source
		// and destination; an ephemeral source port is dropped by host firewalls
		// and some RouterOS versions.
		conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: local.ip, Port: 5678})
		if err != nil {
			continue
		}
		deadline := time.Now().Add(1600 * time.Millisecond)
		if ctxDeadline, ok := ctx.Deadline(); ok && ctxDeadline.Before(deadline) {
			deadline = ctxDeadline
		}
		_ = conn.SetDeadline(deadline)

		destinations := []*net.UDPAddr{{IP: net.IPv4bcast, Port: 5678}}
		if broadcast := broadcastFor(local.network); broadcast != nil {
			destinations = append([]*net.UDPAddr{{IP: broadcast, Port: 5678}}, destinations...)
		}
		for _, destination := range destinations {
			_, _ = conn.WriteToUDP(mndpQuery, destination)
		}

		buffer := make([]byte, 4096)
		for {
			_ = conn.SetReadDeadline(deadline)
			n, source, err := conn.ReadFromUDP(buffer)
			if err != nil {
				break
			}
			record, ok := parseMNDP(buffer[:n])
			if !ok {
				continue
			}
			router := routerFromMNDP(record, source)
			key := "host:" + router.Host
			if router.MACAddress != nil {
				key = "mac:" + *router.MACAddress
			}
			found[key] = router
		}
		_ = conn.Close()
	}

	out := make([]DiscoveredRouter, 0, len(found))
	for _, router := range found {
		out = append(out, router)
	}
	return out
}

func parseMNDP(packet []byte) (mndpRecord, bool) {
	var record mndpRecord
	// MNDP starts with a 4-byte header (2 unknown bytes, 2 sequence bytes).
	if len(packet) < 4 {
		return record, false
	}
	for offset := 4; offset+4 <= len(packet); {
		typ := binary.BigEndian.Uint16(packet[offset : offset+2])
		length := int(binary.BigEndian.Uint16(packet[offset+2 : offset+4]))
		offset += 4
		if length < 0 || offset+length > len(packet) {
			break
		}
		value := packet[offset : offset+length]
		offset += length
		switch typ {
		case 1:
			if len(value) == 6 {
				record.mac = strings.ToUpper(net.HardwareAddr(value).String())
			}
		case 5:
			record.identity = cleanMNDPString(value)
		case 7:
			record.version = cleanMNDPString(value)
		case 8:
			record.platform = cleanMNDPString(value)
		case 12:
			record.board = cleanMNDPString(value)
		case 17:
			if len(value) == 4 {
				record.ipv4 = net.IP(value).String()
			}
		}
	}
	if record.mac == "" && record.identity == "" && record.version == "" && record.board == "" {
		return record, false
	}
	return record, true
}

func routerFromMNDP(record mndpRecord, source *net.UDPAddr) DiscoveredRouter {
	host := record.ipv4
	if host == "" && source != nil && source.IP != nil {
		if ip4 := source.IP.To4(); ip4 != nil && !ip4.IsUnspecified() && !ip4.IsMulticast() && isPrivateIPv4(ip4) {
			host = ip4.String()
		}
	}
	router := DiscoveredRouter{
		Host:        host,
		Port:        0,
		Fingerprint: "mndp",
		OpenPorts:   []int{},
	}
	if record.mac != "" {
		mac := record.mac
		router.MACAddress = &mac
	}
	if record.identity != "" {
		identity := record.identity
		router.Identity = &identity
	}
	if record.version != "" {
		version := record.version
		router.Version = &version
	}
	model := record.board
	if model == "" {
		model = record.platform
	}
	if model != "" {
		router.Model = &model
	}
	return router
}

func mergeDiscoveredRouters(base, extra []DiscoveredRouter) []DiscoveredRouter {
	out := append([]DiscoveredRouter(nil), base...)
	for _, item := range extra {
		match := -1
		for i := range out {
			if item.MACAddress != nil && out[i].MACAddress != nil && *item.MACAddress == *out[i].MACAddress {
				match = i
				break
			}
			if item.Host != "" && out[i].Host == item.Host {
				match = i
				break
			}
		}
		if match == -1 {
			out = append(out, item)
			continue
		}
		existing := &out[match]
		if existing.Host == "" && item.Host != "" {
			existing.Host = item.Host
		}
		if existing.MACAddress == nil && item.MACAddress != nil {
			existing.MACAddress = item.MACAddress
		}
		if existing.Model == nil && item.Model != nil {
			existing.Model = item.Model
		}
		if existing.Version == nil && item.Version != nil {
			existing.Version = item.Version
		}
		if existing.Identity == nil && item.Identity != nil {
			existing.Identity = item.Identity
		}
		if len(existing.OpenPorts) == 0 && len(item.OpenPorts) > 0 {
			existing.OpenPorts = item.OpenPorts
		}
		if existing.Fingerprint == "" || existing.Fingerprint == "mndp" && item.Fingerprint != "mndp" {
			existing.Fingerprint = item.Fingerprint
			existing.Port = item.Port
		}
	}
	return out
}

func cleanMNDPString(value []byte) string {
	return strings.TrimSpace(strings.TrimRight(string(value), "\x00"))
}

func broadcastFor(network *net.IPNet) net.IP {
	ip4 := network.IP.To4()
	if ip4 == nil {
		return nil
	}
	mask := network.Mask
	if len(mask) == 16 {
		mask = mask[12:]
	}
	if len(mask) != 4 {
		return nil
	}
	broadcast := make(net.IP, 4)
	for i := 0; i < 4; i++ {
		broadcast[i] = ip4[i] | ^mask[i]
	}
	return broadcast
}

func isWirelessInterface(name string) bool {
	lower := strings.ToLower(strings.TrimSpace(name))
	for _, marker := range []string{"wi-fi", "wifi", "wlan", "wireless", "802.11"} {
		if strings.Contains(lower, marker) {
			return true
		}
	}
	return false
}

func valueOrEmpty(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}
