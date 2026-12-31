package routeros

import (
	"context"
	"fmt"
	"net"
	"strconv"
	"strings"
)

func stringInList(value string, list []string) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}
	return false
}

func normaliseRadiusServices(raw []string) []string {
	services := []string{}
	seen := map[string]bool{}
	for _, service := range raw {
		service = strings.ToLower(strings.TrimSpace(service))
		if service == "" || seen[service] {
			continue
		}
		if service != "ppp" && service != "hotspot" && service != "login" && service != "wireless" {
			continue
		}
		seen[service] = true
		services = append(services, service)
	}
	return services
}

func cidrNetwork(value string) string {
	ip, network, err := net.ParseCIDR(strings.TrimSpace(value))
	if err != nil || ip == nil || network == nil {
		return ""
	}
	return network.String()
}

// ConfigureRadius wires the router to a central RADIUS server and enables
// authentication, accounting, interim updates and CoA incoming.
func (c *Client) ConfigureRadius(ctx context.Context, options RadiusOptions) []Change {
	changes := []Change{}
	serverIP := strings.TrimSpace(options.ServerIP)
	if !validIPv4(serverIP) {
		pushChange(&changes, "radius client", "failed", "a valid RADIUS server IPv4 address is required")
		return changes
	}
	if strings.TrimSpace(options.Secret) == "" {
		pushChange(&changes, "radius client", "failed", "a RADIUS shared secret is required")
		return changes
	}
	coaPort := 3799
	if options.CoaPort != nil && *options.CoaPort > 0 && *options.CoaPort <= 65535 {
		coaPort = *options.CoaPort
	}
	interimSeconds := 300
	if options.InterimUpdateSeconds != nil {
		interimSeconds = *options.InterimUpdateSeconds
	}
	if interimSeconds < 60 {
		interimSeconds = 60
	}
	if interimSeconds > 3600 {
		interimSeconds = 3600
	}
	services := normaliseRadiusServices(options.Services)
	if len(services) == 0 {
		pushChange(&changes, "RADIUS services", "failed", "choose at least one RADIUS service: ppp or hotspot")
		return changes
	}

	step := func(name string, run func() (string, string, error)) {
		action, detail, err := run()
		if err != nil {
			pushChange(&changes, name, "failed", err.Error())
			return
		}
		pushChange(&changes, name, action, detail)
	}

	step("radius client", func() (string, string, error) {
		clients, err := c.printRows(ctx, "/radius/print")
		if err != nil {
			return "", "", err
		}
		var existing Row
		for _, row := range clients {
			if strings.TrimSpace(row["address"]) == serverIP {
				existing = row
				break
			}
		}
		configured := []string{}
		if existing != nil {
			configured = splitCSV(existing["service"])
		}
		for _, service := range services {
			if !stringInList(service, configured) {
				configured = append(configured, service)
			}
		}
		serviceValue := strings.Join(configured, ",")
		if existing != nil && strings.TrimSpace(existing[".id"]) != "" {
			already := !isYes(existing["disabled"]) && strings.TrimSpace(existing["secret"]) == options.Secret
			for _, service := range services {
				if !stringInList(service, configured) {
					already = false
				}
			}
			if already {
				return "unchanged", serverIP + " services=" + serviceValue, nil
			}
			if _, _, err := c.command(ctx, []string{
				"/radius/set",
				"=.id=" + existing[".id"],
				"=secret=" + options.Secret,
				"=service=" + serviceValue,
				"=disabled=no",
			}); err != nil {
				return "", "", err
			}
			return "updated", serverIP + " services=" + serviceValue, nil
		}
		if _, _, err := c.command(ctx, []string{
			"/radius/add",
			"=address=" + serverIP,
			"=secret=" + options.Secret,
			"=service=" + serviceValue,
			"=disabled=no",
		}); err != nil {
			return "", "", err
		}
		return "created", serverIP + " services=" + serviceValue, nil
	})

	if stringInList("ppp", services) {
		step("ppp authentication and accounting", func() (string, string, error) {
			rows, err := c.printRows(ctx, "/ppp/aaa/print")
			if err != nil {
				return "", "", err
			}
			var before Row
			if len(rows) > 0 {
				before = rows[0]
			}
			already := before != nil && isYes(before["use-radius"]) && isYes(before["accounting"])
			words := []string{
				"/ppp/aaa/set",
				"=use-radius=yes",
				"=accounting=yes",
				"=interim-update=" + strconv.Itoa(interimSeconds) + "s",
			}
			if before != nil && strings.TrimSpace(before[".id"]) != "" {
				words = append(words, "=.id="+before[".id"])
			}
			if _, _, err := c.command(ctx, words); err != nil {
				return "", "", err
			}
			action := "updated"
			if already {
				action = "unchanged"
			}
			return action, fmt.Sprintf("use-radius=yes accounting=yes interim-update=%ds", interimSeconds), nil
		})
	}

	if stringInList("hotspot", services) {
		step("hotspot authentication and accounting", func() (string, string, error) {
			servers, err := c.printRows(ctx, "/ip/hotspot/print")
			if err != nil {
				return "", "", err
			}
			profileNames := []string{}
			seen := map[string]bool{}
			for _, server := range servers {
				name := strings.TrimSpace(server["profile"])
				if name == "" || seen[name] {
					continue
				}
				seen[name] = true
				profileNames = append(profileNames, name)
			}
			if len(profileNames) == 0 {
				return "unchanged", "no HotSpot server configured; skipped", nil
			}
			profiles, err := c.printRows(ctx, "/ip/hotspot/profile/print")
			if err != nil {
				return "", "", err
			}
			changed := false
			for _, name := range profileNames {
				var profile Row
				for _, row := range profiles {
					if strings.TrimSpace(row["name"]) == name {
						profile = row
						break
					}
				}
				if profile == nil || strings.TrimSpace(profile[".id"]) == "" {
					return "", "", fmt.Errorf("HotSpot server references missing profile %q", name)
				}
				already := isYes(profile["use-radius"]) && isYes(profile["radius-accounting"]) && strings.TrimSpace(profile["radius-interim-update"]) == "received"
				if already {
					continue
				}
				if _, _, err := c.command(ctx, []string{
					"/ip/hotspot/profile/set",
					"=.id=" + profile[".id"],
					"=use-radius=yes",
					"=radius-accounting=yes",
					"=radius-interim-update=received",
				}); err != nil {
					return "", "", err
				}
				changed = true
			}
			action := "unchanged"
			if changed {
				action = "updated"
			}
			return action, "RADIUS auth/accounting and received interim interval verified on: " + strings.Join(profileNames, ", "), nil
		})
	}

	step("coa incoming", func() (string, string, error) {
		rows, err := c.printRows(ctx, "/radius/incoming/print")
		if err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "no such command") {
				return "unchanged", "CoA incoming is not available on this RouterOS version; skipped", nil
			}
			return "", "", err
		}
		var before Row
		if len(rows) > 0 {
			before = rows[0]
		}
		already := before != nil && isYes(before["accept"]) && strings.TrimSpace(before["port"]) == strconv.Itoa(coaPort)
		if _, _, err := c.command(ctx, []string{"/radius/incoming/set", "=accept=yes", "=port=" + strconv.Itoa(coaPort)}); err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "no such command") {
				return "unchanged", "CoA incoming is not available on this RouterOS version; skipped", nil
			}
			return "", "", err
		}
		if already {
			return "unchanged", "already accepting on " + strconv.Itoa(coaPort), nil
		}
		return "updated", "accept=yes port=" + strconv.Itoa(coaPort), nil
	})

	return changes
}

// ConfigureFirewallAndNat adds the CoA input accept rule and the hotspot
// source-NAT masquerade rule. Both are idempotent and tagged with comments.
func (c *Client) ConfigureFirewallAndNat(ctx context.Context, radius *RadiusOptions) ([]Change, error) {
	changes := []Change{}
	coaPort := 3799
	serverIP := ""
	if radius != nil {
		serverIP = strings.TrimSpace(radius.ServerIP)
		if radius.CoaPort != nil && *radius.CoaPort > 0 && *radius.CoaPort <= 65535 {
			coaPort = *radius.CoaPort
		}
	}
	if serverIP != "" {
		if !validIPv4(serverIP) {
			pushChange(&changes, "firewall CoA accept", "failed", "a valid RADIUS server IPv4 address is required")
			return changes, nil
		}
		rules, err := c.printRows(ctx, "/ip/firewall/filter/print")
		if err != nil {
			return changes, err
		}
		var existing Row
		for _, row := range rules {
			if strings.TrimSpace(row["comment"]) == "tenvik-coa" ||
				(strings.TrimSpace(row["chain"]) == "input" && strings.TrimSpace(row["dst-port"]) == strconv.Itoa(coaPort) && strings.TrimSpace(row["src-address"]) == serverIP) {
				existing = row
				break
			}
		}
		detail := fmt.Sprintf("accept input on %d from %s", coaPort, serverIP)
		if existing != nil && strings.TrimSpace(existing[".id"]) != "" {
			already := strings.TrimSpace(existing["action"]) == "accept" && !isYes(existing["disabled"])
			if !already {
				if _, _, err := c.command(ctx, []string{"/ip/firewall/filter/set", "=.id=" + existing[".id"], "=action=accept", "=disabled=no"}); err != nil {
					return changes, err
				}
				pushChange(&changes, "firewall CoA accept", "updated", detail)
			} else {
				pushChange(&changes, "firewall CoA accept", "unchanged", detail)
			}
		} else {
			if _, _, err := c.command(ctx, []string{
				"/ip/firewall/filter/add",
				"=chain=input",
				"=protocol=tcp",
				"=dst-port=" + strconv.Itoa(coaPort),
				"=src-address=" + serverIP,
				"=action=accept",
				"=comment=tenvik-coa",
			}); err != nil {
				return changes, err
			}
			pushChange(&changes, "firewall CoA accept", "created", detail)
		}
	}

	servers, err := c.printRows(ctx, "/ip/hotspot/print")
	if err != nil {
		return changes, err
	}
	if len(servers) == 0 {
		pushChange(&changes, "hotspot NAT masquerade", "unchanged", "no hotspot server configured; skipped")
		return changes, nil
	}
	server := servers[0]
	poolName := strings.TrimSpace(server["address-pool"])
	if poolName == "" || poolName == "none" {
		pushChange(&changes, "hotspot NAT masquerade", "unchanged", "no hotspot address pool configured; skipped")
		return changes, nil
	}
	srcNetwork := ""
	if iface := strings.TrimSpace(server["interface"]); iface != "" {
		if addresses, err := c.printRows(ctx, "/ip/address/print"); err == nil {
			for _, row := range addresses {
				if strings.TrimSpace(row["interface"]) == iface {
					if value := cidrNetwork(row["address"]); value != "" {
						srcNetwork = value
						break
					}
				}
			}
		}
	}
	if srcNetwork == "" {
		pools, err := c.printRows(ctx, "/ip/pool/print")
		if err != nil {
			return changes, err
		}
		for _, pool := range pools {
			if strings.TrimSpace(pool["name"]) != poolName {
				continue
			}
			firstRange := strings.TrimSpace(strings.SplitN(pool["ranges"], ",", 2)[0])
			if firstRange == "" {
				break
			}
			if strings.Contains(firstRange, "/") {
				srcNetwork = cidrNetwork(firstRange)
			} else {
				ip := strings.TrimSpace(strings.SplitN(firstRange, "-", 2)[0])
				if validIPv4(ip) {
					srcNetwork = cidrNetwork(ip + "/24")
				}
			}
			break
		}
	}
	if srcNetwork == "" {
		pushChange(&changes, "hotspot NAT masquerade", "unchanged", "could not derive a subnet for pool "+poolName+"; skipped")
		return changes, nil
	}
	natRules, err := c.printRows(ctx, "/ip/firewall/nat/print")
	if err != nil {
		return changes, err
	}
	var existing Row
	for _, row := range natRules {
		if strings.TrimSpace(row["comment"]) == "tenvik-nat" ||
			(strings.TrimSpace(row["chain"]) == "srcnat" && strings.TrimSpace(row["src-address"]) == srcNetwork) {
			existing = row
			break
		}
	}
	if existing != nil && strings.TrimSpace(existing[".id"]) != "" {
		already := strings.TrimSpace(existing["action"]) == "masquerade" && !isYes(existing["disabled"])
		if !already {
			if _, _, err := c.command(ctx, []string{"/ip/firewall/nat/set", "=.id=" + existing[".id"], "=action=masquerade", "=disabled=no"}); err != nil {
				return changes, err
			}
			pushChange(&changes, "hotspot NAT masquerade", "updated", "masquerade "+srcNetwork)
		} else {
			pushChange(&changes, "hotspot NAT masquerade", "unchanged", "masquerade "+srcNetwork)
		}
	} else {
		if _, _, err := c.command(ctx, []string{
			"/ip/firewall/nat/add",
			"=chain=srcnat",
			"=src-address=" + srcNetwork,
			"=action=masquerade",
			"=comment=tenvik-nat",
		}); err != nil {
			return changes, err
		}
		pushChange(&changes, "hotspot NAT masquerade", "created", "masquerade "+srcNetwork)
	}
	return changes, nil
}

// VerifyHotspotSetup checks the hotspot server, address, pool and profile
// against RouterOS read-back.
//
// It is checked by interface and by what the router actually holds, not by
// the names in the request: a router that already runs a Hotspot keeps its
// own server name, profile and address pool, and a run that adopted it has
// still set the interface up. Requiring our own names here would fail every
// router that was configured before Tenvik managed it.
func (c *Client) VerifyHotspotSetup(ctx context.Context, opts HotspotOptions, readback HotspotReadback) []Check {
	checks := []Check{}
	serverFound := false
	serverName := opts.ServerName
	profileName := opts.ProfileName
	for _, server := range readback.Live.Servers {
		if server.Interface == nil || *server.Interface != opts.InterfaceName {
			continue
		}
		serverFound = true
		if server.Name != nil && strings.TrimSpace(*server.Name) != "" {
			serverName = strings.TrimSpace(*server.Name)
		}
		if server.Profile != nil && strings.TrimSpace(*server.Profile) != "" {
			profileName = strings.TrimSpace(*server.Profile)
		}
		break
	}
	checks = append(checks, Check{Step: "hotspot server", OK: serverFound, Detail: fmt.Sprintf("%s on %s", serverName, opts.InterfaceName)})

	addresses, err := c.printRows(ctx, "/ip/address/print")
	addressOK := false
	addressDetail := "no address on " + opts.InterfaceName
	if err == nil {
		for _, row := range addresses {
			if strings.TrimSpace(row["interface"]) != opts.InterfaceName {
				continue
			}
			address := strings.TrimSpace(row["address"])
			if address == "" {
				continue
			}
			addressOK = true
			addressDetail = address
			if address == opts.AddressCIDR {
				break
			}
		}
	}
	checks = append(checks, Check{Step: "gateway address", OK: addressOK, Detail: addressDetail})

	pools, err := c.printRows(ctx, "/ip/pool/print")
	poolNames := map[string]bool{}
	poolOK := false
	poolDetail := opts.PoolName
	if err == nil {
		for _, row := range pools {
			name := strings.TrimSpace(row["name"])
			if name == "" {
				continue
			}
			poolNames[name] = true
			if name == opts.PoolName && strings.TrimSpace(row["ranges"]) == opts.PoolRange {
				poolOK = true
				poolDetail = name
			}
		}
	}
	if !poolOK {
		// An adopted Hotspot serves customers from its own pool, named by
		// the DHCP server on the same interface.
		dhcpServers, dhcpErr := c.printRows(ctx, "/ip/dhcp-server/print")
		if dhcpErr == nil {
			for _, row := range dhcpServers {
				if strings.TrimSpace(row["interface"]) != opts.InterfaceName {
					continue
				}
				pool := strings.TrimSpace(row["address-pool"])
				if pool != "" && pool != "static-only" && poolNames[pool] {
					poolOK = true
					poolDetail = pool
					break
				}
			}
		}
	}
	checks = append(checks, Check{Step: "address pool", OK: poolOK, Detail: poolDetail})

	profiles, err := c.printRows(ctx, "/ip/hotspot/profile/print")
	profileOK := false
	if err == nil {
		for _, row := range profiles {
			if strings.TrimSpace(row["name"]) == profileName {
				profileOK = true
				break
			}
		}
	}
	checks = append(checks, Check{Step: "hotspot profile", OK: profileOK, Detail: profileName})
	return checks
}

// VerifyRadiusWiring checks the RADIUS client, PPP AAA, hotspot profiles and
// CoA incoming settings on the router.
func (c *Client) VerifyRadiusWiring(ctx context.Context, options RadiusOptions) []Check {
	checks := []Check{}
	services := normaliseRadiusServices(options.Services)
	if len(services) == 0 {
		return []Check{{Step: "RADIUS services", OK: false, Detail: "no RADIUS service selected"}}
	}
	serverIP := strings.TrimSpace(options.ServerIP)
	coaPort := 3799
	if options.CoaPort != nil && *options.CoaPort > 0 {
		coaPort = *options.CoaPort
	}
	clients, err := c.printRows(ctx, "/radius/print")
	clientOK := false
	clientDetail := "RADIUS client not found"
	if err == nil {
		for _, row := range clients {
			if strings.TrimSpace(row["address"]) == serverIP && !isYes(row["disabled"]) {
				clientOK = true
				clientDetail = serverIP
				break
			}
		}
	}
	checks = append(checks, Check{Step: "radius client", OK: clientOK, Detail: clientDetail})

	if stringInList("ppp", services) {
		aaa, err := c.printRows(ctx, "/ppp/aaa/print")
		pppOK := false
		if err == nil && len(aaa) > 0 {
			pppOK = isYes(aaa[0]["use-radius"]) && isYes(aaa[0]["accounting"])
		}
		checks = append(checks, Check{Step: "ppp authentication and accounting", OK: pppOK, Detail: "use-radius and accounting"})
	}

	if stringInList("hotspot", services) {
		servers, err := c.printRows(ctx, "/ip/hotspot/print")
		profiles, profileErr := c.printRows(ctx, "/ip/hotspot/profile/print")
		hotspotOK := err == nil && profileErr == nil
		detail := "hotspot profile accounting"
		if hotspotOK {
			activeNames := []string{}
			seen := map[string]bool{}
			for _, server := range servers {
				name := strings.TrimSpace(server["profile"])
				if name != "" && !seen[name] {
					seen[name] = true
					activeNames = append(activeNames, name)
				}
			}
			if len(activeNames) == 0 {
				hotspotOK = false
				detail = "no hotspot profile configured"
			}
			for _, name := range activeNames {
				found := false
				for _, profile := range profiles {
					if strings.TrimSpace(profile["name"]) == name {
						found = isYes(profile["use-radius"]) && isYes(profile["radius-accounting"]) && strings.TrimSpace(profile["radius-interim-update"]) == "received"
						break
					}
				}
				if !found {
					hotspotOK = false
					detail = "RADIUS auth/accounting/interim not enabled on " + name
					break
				}
			}
		}
		checks = append(checks, Check{Step: "hotspot authentication and accounting", OK: hotspotOK, Detail: detail})
	}

	incoming, incomingErr := c.printRows(ctx, "/radius/incoming/print")
	coaOK := false
	coaDetail := "CoA incoming is not available on this RouterOS version; skipped"
	if incomingErr == nil {
		if len(incoming) > 0 && isYes(incoming[0]["accept"]) && strings.TrimSpace(incoming[0]["port"]) == strconv.Itoa(coaPort) {
			coaOK = true
			coaDetail = "accept=yes port=" + strconv.Itoa(coaPort)
		} else {
			coaDetail = "CoA incoming is not accepting on port " + strconv.Itoa(coaPort)
		}
	} else if !strings.Contains(strings.ToLower(incomingErr.Error()), "no such command") {
		coaDetail = incomingErr.Error()
	} else {
		coaOK = true
	}
	checks = append(checks, Check{Step: "coa incoming", OK: coaOK, Detail: coaDetail})
	return checks
}

// VerifyFirewallAndNat checks the CoA accept rule and hotspot masquerade rule.
func (c *Client) VerifyFirewallAndNat(ctx context.Context, radius *RadiusOptions) []Check {
	checks := []Check{}
	coaPort := 3799
	serverIP := ""
	if radius != nil {
		serverIP = strings.TrimSpace(radius.ServerIP)
		if radius.CoaPort != nil && *radius.CoaPort > 0 {
			coaPort = *radius.CoaPort
		}
	}
	if serverIP != "" {
		rules, err := c.printRows(ctx, "/ip/firewall/filter/print")
		ok := false
		if err == nil {
			for _, row := range rules {
				match := strings.TrimSpace(row["comment"]) == "tenvik-coa" ||
					(strings.TrimSpace(row["chain"]) == "input" && strings.TrimSpace(row["dst-port"]) == strconv.Itoa(coaPort) && strings.TrimSpace(row["src-address"]) == serverIP)
				if match && strings.TrimSpace(row["action"]) == "accept" && !isYes(row["disabled"]) {
					ok = true
					break
				}
			}
		}
		checks = append(checks, Check{Step: "firewall CoA accept", OK: ok, Detail: fmt.Sprintf("accept input on %d from %s", coaPort, serverIP)})
	}
	natRules, err := c.printRows(ctx, "/ip/firewall/nat/print")
	ok := false
	if err == nil {
		for _, row := range natRules {
			if strings.TrimSpace(row["comment"]) == "tenvik-nat" && strings.TrimSpace(row["action"]) == "masquerade" && !isYes(row["disabled"]) {
				ok = true
				break
			}
		}
	}
	checks = append(checks, Check{Step: "hotspot NAT masquerade", OK: ok, Detail: "srcnat masquerade rule"})
	return checks
}

// RunRadiusVerify checks RADIUS wiring and firewall/NAT without changing the
// router. It is the read-only companion to RunRadiusWire.
func (c *Client) RunRadiusVerify(ctx context.Context, options RadiusOptions) OperationResult {
	result := OperationResult{Operation: "radius_verify", Changes: []Change{}}
	result.Checks = append(result.Checks, c.VerifyRadiusWiring(ctx, options)...)
	result.Checks = append(result.Checks, c.VerifyFirewallAndNat(ctx, &options)...)
	result.OK = len(result.Checks) > 0
	for _, check := range result.Checks {
		if !check.OK {
			result.OK = false
			if result.Error == "" {
				result.Error = check.Step + ": " + check.Detail
			}
		}
	}
	return result
}

// RunRadiusWire runs RADIUS wiring plus firewall/NAT and verifies the result.
func (c *Client) RunRadiusWire(ctx context.Context, options RadiusOptions) OperationResult {
	result := OperationResult{Operation: "radius_wire", Changes: []Change{}}
	changes := c.ConfigureRadius(ctx, options)
	result.Changes = append(result.Changes, changes...)
	firewallChanges, err := c.ConfigureFirewallAndNat(ctx, &options)
	result.Changes = append(result.Changes, firewallChanges...)
	if err != nil {
		result.Error = err.Error()
		return result
	}
	result.Checks = append(result.Checks, c.VerifyRadiusWiring(ctx, options)...)
	result.Checks = append(result.Checks, c.VerifyFirewallAndNat(ctx, &options)...)
	result.OK = !hasFailedChange(result.Changes)
	for _, check := range result.Checks {
		if !check.OK {
			result.OK = false
		}
	}
	if !result.OK && result.Error == "" {
		for _, check := range result.Checks {
			if !check.OK {
				result.Error = check.Step + ": " + check.Detail
				break
			}
		}
	}
	if result.Error == "" && hasFailedChange(result.Changes) {
		result.Error = firstFailedDetail(result.Changes)
	}
	return result
}
