package routeros

import (
	"bufio"
	"context"
	"net"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// statefulRouter is a small in-memory RouterOS API server for write-flow
// tests. It keeps the allowlisted tables in memory and applies /add, /set and
// /remove so the operation's read-back checks see the new state.
type statefulRouter struct {
	t        *testing.T
	listener net.Listener
	mu       sync.Mutex
	nextID   int
	tables   map[string][]Row
}

func startStatefulRouter(t *testing.T) *statefulRouter {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	f := &statefulRouter{
		t:        t,
		listener: listener,
		tables: map[string][]Row{
			"/interface": {
				{".id": "*1", "name": "ether1", "type": "ether", "running": "true"},
				{".id": "*2", "name": "bridge-hotspot", "type": "bridge", "running": "true"},
			},
			"/ip/address": {
				{".id": "*1", "address": "192.168.88.1/24", "network": "192.168.88.0", "interface": "ether1"},
			},
			"/ip/dhcp-server":           {},
			"/ip/dhcp-server/network":   {},
			"/ip/hotspot":               {},
			"/ip/hotspot/profile":       {},
			"/ip/hotspot/user/profile":  {},
			"/ip/hotspot/active":        {},
			"/ip/hotspot/walled-garden": {},
			"/ip/pool":                  {},
			"/file": {
				{".id": "*1", "name": "flash", "type": "directory"},
			},
			"/radius": {},
			"/ppp/aaa": {
				{".id": "*1", "use-radius": "no", "accounting": "no", "interim-update": "0s"},
			},
			"/radius/incoming": {
				{".id": "*1", "accept": "no", "port": "3799"},
			},
			"/ip/firewall/filter": {},
			"/ip/firewall/nat":    {},
		},
	}
	go f.serve()
	t.Cleanup(func() { _ = listener.Close() })
	return f
}

func (f *statefulRouter) addr() string { return f.listener.Addr().String() }

func (f *statefulRouter) serve() {
	for {
		conn, err := f.listener.Accept()
		if err != nil {
			return
		}
		go f.handle(conn)
	}
}

func (f *statefulRouter) handle(conn net.Conn) {
	defer conn.Close()
	reader := bufio.NewReader(conn)
	for {
		words, err := readSentence(reader)
		if err != nil {
			return
		}
		if len(words) == 0 {
			continue
		}
		path := words[0]
		if path == "/login" {
			f.write(conn, []string{"!done"})
			continue
		}
		f.mu.Lock()
		rows, room := f.apply(path, words[1:])
		f.mu.Unlock()
		if room != "" {
			f.write(conn, []string{"!trap", "=message=" + room}, []string{"!done"})
			continue
		}
		sentences := make([][]string, 0, len(rows)+1)
		for _, row := range rows {
			sentence := []string{"!re"}
			for key, value := range row {
				sentence = append(sentence, "="+key+"="+value)
			}
			sentences = append(sentences, sentence)
		}
		sentences = append(sentences, []string{"!done"})
		f.write(conn, sentences...)
	}
}

func (f *statefulRouter) write(conn net.Conn, sentences ...[]string) {
	for _, sentence := range sentences {
		if err := writeSentence(conn, sentence); err != nil {
			f.t.Logf("stateful router write: %v", err)
			return
		}
	}
}

func (f *statefulRouter) apply(path string, words []string) ([]Row, string) {
	attrs := parseAttributes(words)
	suffix := ""
	base := path
	for _, candidate := range []string{"/print", "/add", "/set", "/remove"} {
		if strings.HasSuffix(path, candidate) {
			suffix = candidate
			base = strings.TrimSuffix(path, candidate)
			break
		}
	}
	if _, ok := f.tables[base]; !ok {
		return nil, "no such command"
	}
	rows := f.tables[base]
	switch suffix {
	case "/print", "":
		out := make([]Row, len(rows))
		for i, row := range rows {
			copied := Row{}
			for key, value := range row {
				copied[key] = value
			}
			out[i] = copied
		}
		return out, ""
	case "/add":
		f.nextID++
		row := Row{".id": "*" + strconv.Itoa(100+f.nextID)}
		for key, value := range attrs {
			if key != ".id" {
				row[key] = value
			}
		}
		switch base {
		case "/ip/hotspot/profile":
			if _, ok := row["login-by"]; !ok {
				row["login-by"] = "http-chap"
			}
			if _, ok := row["http-cookie-lifetime"]; !ok {
				row["http-cookie-lifetime"] = "0s"
			}
			if _, ok := row["html-directory-override"]; !ok {
				row["html-directory-override"] = ""
			}
			if _, ok := row["add-mac-cookie"]; !ok {
				row["add-mac-cookie"] = "no"
			}
			if _, ok := row["mac-cookie-timeout"]; !ok {
				row["mac-cookie-timeout"] = "0s"
			}
			if _, ok := row["use-radius"]; !ok {
				row["use-radius"] = "no"
			}
			if _, ok := row["radius-accounting"]; !ok {
				row["radius-accounting"] = "no"
			}
			if _, ok := row["radius-interim-update"]; !ok {
				row["radius-interim-update"] = "0s"
			}
		case "/ip/hotspot":
			if _, ok := row["disabled"]; !ok {
				row["disabled"] = "no"
			}
		case "/ip/firewall/filter", "/ip/firewall/nat":
			if _, ok := row["disabled"]; !ok {
				row["disabled"] = "no"
			}
		case "/file":
			if _, ok := row["type"]; !ok {
				row["type"] = "directory"
			}
		case "/radius/incoming":
			row["accept"] = "no"
		}
		f.tables[base] = append(rows, row)
		return nil, ""
	case "/set":
		id := attrs[".id"]
		for i := range rows {
			if id == "" || rows[i][".id"] == id {
				for key, value := range attrs {
					if key != ".id" {
						rows[i][key] = value
					}
				}
				if id != "" {
					break
				}
			}
		}
		return nil, ""
	case "/remove":
		id := attrs[".id"]
		kept := rows[:0]
		for _, row := range rows {
			if row[".id"] != id {
				kept = append(kept, row)
			}
		}
		f.tables[base] = kept
		return nil, ""
	}
	return nil, "no such command"
}

func TestRunHotspotSetupWritesEverythingAndVerifies(t *testing.T) {
	fake := startStatefulRouter(t)
	client, err := NewClient(Options{
		Addr:           fake.addr(),
		Username:       "admin",
		Password:       "secret",
		Timeout:        5 * time.Second,
		AllowPlaintext: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	ctx := context.Background()
	if err := client.Connect(ctx); err != nil {
		t.Fatal(err)
	}

	opts := HotspotOptions{
		ServerName:     "tenvik-hotspot",
		InterfaceName:  "bridge-hotspot",
		AddressCIDR:    "10.20.0.1/24",
		PoolName:       "tenvik-hotspot-pool",
		PoolRange:      "10.20.0.10-10.20.0.254",
		ProfileName:    "tenvik-hotspot",
		ManagementHost: "192.168.88.1",
		Portal: &HotspotPortalOptions{
			PortalURL:         "https://app.example.test/hotspot/portal",
			RouterID:          "router-1",
			WalledGardenHosts: []string{"app.example.test", "pay.example.test"},
		},
		Radius: &RadiusOptions{
			ServerIP: "192.168.88.20",
			Secret:   "shared-secret",
			Services: []string{"ppp", "hotspot"},
		},
	}

	first, err := client.RunHotspotSetup(ctx, opts)
	if err != nil {
		t.Fatal(err)
	}
	if !first.OK {
		t.Fatalf("first setup failed: %s; changes=%+v checks=%+v", first.Error, first.Changes, first.Checks)
	}
	if first.Operation != "hotspot_setup" || first.ReadBack == nil || first.ReadBack.Portal == nil {
		t.Fatalf("missing readback: %+v", first)
	}
	for _, want := range []Check{
		{Step: "hotspot server"},
		{Step: "portal login page"},
		{Step: "radius client"},
		{Step: "firewall CoA accept"},
		{Step: "hotspot NAT masquerade"},
	} {
		found := false
		for _, check := range first.Checks {
			if check.Step == want.Step {
				found = true
				if !check.OK {
					t.Fatalf("check %q failed: %s", check.Step, check.Detail)
				}
			}
		}
		if !found {
			t.Fatalf("expected check %q in %+v", want.Step, first.Checks)
		}
	}

	second, err := client.RunHotspotSetup(ctx, opts)
	if err != nil {
		t.Fatal(err)
	}
	if !second.OK {
		t.Fatalf("second setup failed: %s; changes=%+v checks=%+v", second.Error, second.Changes, second.Checks)
	}
	for _, change := range second.Changes {
		if change.Action == "created" || change.Action == "updated" || change.Action == "failed" {
			t.Fatalf("so-called idempotent second run changed %q: %+v", change.Step, change)
		}
	}
}

func TestRunHotspotSetupAdoptsExistingHotspot(t *testing.T) {
	fake := startStatefulRouter(t)
	// A router that already runs a Hotspot — the MikroTik default, or one set
	// up by hand before Tenvik managed it: its own server name, profile, pool
	// and gateway on the customer bridge.
	fake.mu.Lock()
	fake.tables["/ip/address"] = append(fake.tables["/ip/address"], Row{
		".id": "*40", "address": "10.5.50.1/24", "network": "10.5.50.0", "interface": "bridge-hotspot",
	})
	fake.tables["/ip/pool"] = append(fake.tables["/ip/pool"], Row{
		".id": "*41", "name": "dhcp-pool", "ranges": "10.5.50.100-10.5.50.200",
	})
	fake.tables["/ip/dhcp-server"] = append(fake.tables["/ip/dhcp-server"], Row{
		".id": "*42", "name": "dhcp1", "interface": "bridge-hotspot", "address-pool": "dhcp-pool",
	})
	fake.tables["/ip/dhcp-server/network"] = append(fake.tables["/ip/dhcp-server/network"], Row{
		".id": "*43", "address": "10.5.50.0/24", "gateway": "10.5.50.1",
	})
	fake.tables["/ip/hotspot/profile"] = append(fake.tables["/ip/hotspot/profile"], Row{
		".id": "*44", "name": "hsprof1", "login-by": "http-chap", "html-directory-override": "",
		"add-mac-cookie": "no", "mac-cookie-timeout": "0s", "http-cookie-lifetime": "0s",
		"use-radius": "no", "radius-accounting": "no", "radius-interim-update": "0s",
	})
	fake.tables["/ip/hotspot"] = append(fake.tables["/ip/hotspot"], Row{
		".id": "*45", "name": "hotspot1", "interface": "bridge-hotspot", "profile": "hsprof1",
		"address-pool": "dhcp-pool", "disabled": "no",
	})
	fake.mu.Unlock()

	client, err := NewClient(Options{
		Addr:           fake.addr(),
		Username:       "admin",
		Password:       "secret",
		Timeout:        5 * time.Second,
		AllowPlaintext: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	ctx := context.Background()
	if err := client.Connect(ctx); err != nil {
		t.Fatal(err)
	}

	result, err := client.RunHotspotSetup(ctx, HotspotOptions{
		ServerName:     "tenvik-hotspot",
		InterfaceName:  "bridge-hotspot",
		AddressCIDR:    "10.20.0.1/24",
		PoolName:       "tenvik-hotspot-pool",
		PoolRange:      "10.20.0.10-10.20.0.254",
		ProfileName:    "tenvik-hotspot",
		ManagementHost: "192.168.88.1",
		Portal: &HotspotPortalOptions{
			PortalURL:         "https://app.example.test/hotspot/portal",
			RouterID:          "router-1",
			WalledGardenHosts: []string{"app.example.test"},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if !result.OK {
		t.Fatalf("adopted setup failed: %s; changes=%+v checks=%+v", result.Error, result.Changes, result.Checks)
	}

	fake.mu.Lock()
	defer fake.mu.Unlock()
	for _, table := range []string{"/ip/hotspot", "/ip/hotspot/profile", "/ip/pool", "/ip/dhcp-server"} {
		if got := len(fake.tables[table]); got != 1 {
			t.Fatalf("expected one %s row (the existing one kept), got %d: %+v", table, got, fake.tables[table])
		}
	}
	if got := len(fake.tables["/ip/address"]); got != 2 {
		t.Fatalf("expected no second gateway address on the bridge, got %+v", fake.tables["/ip/address"])
	}
	foundServer := false
	for _, change := range result.Changes {
		if change.Step != "hotspot server" {
			continue
		}
		foundServer = true
		if change.Action != "unchanged" || change.Detail != "hotspot1 on bridge-hotspot" {
			t.Fatalf("hotspot server was not adopted: %+v", change)
		}
	}
	if !foundServer {
		t.Fatalf("no hotspot server change recorded: %+v", result.Changes)
	}
}

func TestRunHotspotSetupRejectsManagementInterface(t *testing.T) {
	fake := startStatefulRouter(t)
	client, err := NewClient(Options{
		Addr:           fake.addr(),
		Username:       "admin",
		Password:       "secret",
		Timeout:        5 * time.Second,
		AllowPlaintext: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	ctx := context.Background()
	if err := client.Connect(ctx); err != nil {
		t.Fatal(err)
	}
	result, err := client.RunHotspotSetup(ctx, HotspotOptions{
		ServerName:     "tenvik-hotspot",
		InterfaceName:  "ether1",
		AddressCIDR:    "192.168.88.1/24",
		PoolName:       "tenvik-hotspot-pool",
		PoolRange:      "192.168.88.100-192.168.88.200",
		ProfileName:    "tenvik-hotspot",
		ManagementHost: "192.168.88.1",
	})
	if err != nil {
		t.Fatal(err)
	}
	if result.OK || result.Error == "" {
		t.Fatalf("expected refusal, got %+v", result)
	}
}

func TestRunRadiusWireIsIdempotent(t *testing.T) {
	fake := startStatefulRouter(t)
	client, err := NewClient(Options{
		Addr:           fake.addr(),
		Username:       "admin",
		Password:       "secret",
		Timeout:        5 * time.Second,
		AllowPlaintext: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	ctx := context.Background()
	if err := client.Connect(ctx); err != nil {
		t.Fatal(err)
	}

	// A hotspot server must exist for the profile and NAT checks.
	profile, err := client.RunHotspotSetup(ctx, HotspotOptions{
		ServerName:    "hs",
		InterfaceName: "bridge-hotspot",
		AddressCIDR:   "10.30.0.1/24",
		PoolName:      "hs-pool",
		PoolRange:     "10.30.0.10-10.30.0.254",
		ProfileName:   "hs-profile",
	})
	if err != nil || !profile.OK {
		t.Fatalf("setup prerequisite failed: %v %+v", err, profile)
	}

	opts := RadiusOptions{
		ServerIP: "192.168.88.20",
		Secret:   "shared-secret",
		Services: []string{"ppp", "hotspot"},
	}
	first := client.RunRadiusWire(ctx, opts)
	if !first.OK {
		t.Fatalf("radius wire failed: %s changes=%+v checks=%+v", first.Error, first.Changes, first.Checks)
	}
	second := client.RunRadiusWire(ctx, opts)
	if !second.OK {
		t.Fatalf("second radius wire failed: %s changes=%+v checks=%+v", second.Error, second.Changes, second.Checks)
	}
	for _, change := range second.Changes {
		if change.Action == "created" || change.Action == "updated" || change.Action == "failed" {
			t.Fatalf("second radius wire changed %q: %+v", change.Step, change)
		}
	}
}

func TestHotspotOnlyRadiusLeavesPppAloneAndVerifyIsReadOnly(t *testing.T) {
	fake := startStatefulRouter(t)
	client, err := NewClient(Options{
		Addr:           fake.addr(),
		Username:       "admin",
		Password:       "secret",
		Timeout:        5 * time.Second,
		AllowPlaintext: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	ctx := context.Background()
	if err := client.Connect(ctx); err != nil {
		t.Fatal(err)
	}

	profile, err := client.RunHotspotSetup(ctx, HotspotOptions{
		ServerName:    "hs",
		InterfaceName: "bridge-hotspot",
		AddressCIDR:   "10.30.0.1/24",
		PoolName:      "hs-pool",
		PoolRange:     "10.30.0.10-10.30.0.254",
		ProfileName:   "hs-profile",
	})
	if err != nil || !profile.OK {
		t.Fatalf("setup prerequisite failed: %v %+v", err, profile)
	}

	opts := RadiusOptions{
		ServerIP: "192.168.88.20",
		Secret:   "shared-secret",
		Services: []string{"hotspot"},
	}
	wired := client.RunRadiusWire(ctx, opts)
	if !wired.OK {
		t.Fatalf("hotspot radius wire failed: %s changes=%+v checks=%+v", wired.Error, wired.Changes, wired.Checks)
	}
	for _, check := range wired.Checks {
		if check.Step == "ppp authentication and accounting" {
			t.Fatalf("hotspot-only wiring checked PPP: %+v", wired.Checks)
		}
	}
	ppp := fake.table("/ppp/aaa")
	if len(ppp) == 0 || ppp[0]["use-radius"] != "no" || ppp[0]["accounting"] != "no" {
		t.Fatalf("hotspot-only wiring changed PPP AAA: %+v", ppp)
	}

	verified := client.RunRadiusVerify(ctx, opts)
	if !verified.OK {
		t.Fatalf("radius verify failed: %s checks=%+v", verified.Error, verified.Checks)
	}
	if len(verified.Changes) != 0 {
		t.Fatalf("radius verify changed the router: %+v", verified.Changes)
	}
}

func (f *statefulRouter) table(path string) []Row {
	f.mu.Lock()
	defer f.mu.Unlock()
	rows := f.tables[path]
	out := make([]Row, len(rows))
	for i, row := range rows {
		copyRow := Row{}
		for key, value := range row {
			copyRow[key] = value
		}
		out[i] = copyRow
	}
	return out
}
