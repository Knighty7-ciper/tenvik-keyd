package routeros

import (
	"context"
	"errors"
	"fmt"
	"html"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

// Change reports one idempotent RouterOS step.
type Change struct {
	Step   string `json:"step"`
	Action string `json:"action"`
	Detail string `json:"detail,omitempty"`
}

// Check reports a read-back verification.
type Check struct {
	Step   string `json:"step"`
	OK     bool   `json:"ok"`
	Detail string `json:"detail"`
}

// HotspotPortalOptions is the allowlisted portal binding configuration.
type HotspotPortalOptions struct {
	PortalURL         string   `json:"portalUrl"`
	RouterID          string   `json:"routerId"`
	WalledGardenHosts []string `json:"walledGardenHosts"`
	MacCookieHours    *int     `json:"macCookieHours,omitempty"`
	CookieHours       *int     `json:"cookieHours,omitempty"`
}

// RadiusOptions is the allowlisted RADIUS client wiring configuration.
type RadiusOptions struct {
	ServerIP             string   `json:"serverIp"`
	Secret               string   `json:"secret"`
	Services             []string `json:"services,omitempty"`
	CoaPort              *int     `json:"coaPort,omitempty"`
	InterimUpdateSeconds *int     `json:"interimUpdateSeconds,omitempty"`
}

// HotspotOptions describes one full hotspot setup operation. Empty optional
// fields skip the related step. Every name and address is validated before
// any RouterOS command is sent.
type HotspotOptions struct {
	ServerName     string                `json:"serverName"`
	InterfaceName  string                `json:"interfaceName"`
	AddressCIDR    string                `json:"addressCidr"`
	PoolName       string                `json:"poolName"`
	PoolRange      string                `json:"poolRange"`
	ProfileName    string                `json:"profileName"`
	DNSName        string                `json:"dnsName,omitempty"`
	UseRadius      *bool                 `json:"useRadius,omitempty"`
	Portal         *HotspotPortalOptions `json:"portal,omitempty"`
	Radius         *RadiusOptions        `json:"radius,omitempty"`
	ManagementHost string                `json:"managementHost,omitempty"`
}

// HotspotPortalReadback is what RouterOS reports after portal configuration.
type HotspotPortalReadback struct {
	HotspotServers         []HotspotServer         `json:"hotspotServers"`
	WalledGarden           []string                `json:"walledGarden"`
	Profiles               []HotspotProfileSummary `json:"profiles"`
	PortalLoginPagePresent bool                    `json:"portalLoginPagePresent"`
}

// HotspotProfileSummary is the active server profile state used for verification.
type HotspotProfileSummary struct {
	Name                  string  `json:"name"`
	LoginBy               *string `json:"loginBy"`
	HTMLDirectoryOverride *string `json:"htmlDirectoryOverride"`
	AddMacCookie          *string `json:"addMacCookie"`
	MacCookieTimeout      *string `json:"macCookieTimeout"`
	HTTPCookieLifetime    *string `json:"httpCookieLifetime"`
	HasMacCookieField     bool    `json:"hasMacCookieField"`
	HasMacCookieTimeout   bool    `json:"hasMacCookieTimeout"`
}

// OperationResult is the common result envelope returned by the agent.
type OperationResult struct {
	OK        bool              `json:"ok"`
	Operation string            `json:"operation"`
	Changes   []Change          `json:"changes"`
	Checks    []Check           `json:"checks,omitempty"`
	ReadBack  *HotspotReadback  `json:"readBack,omitempty"`
	Data      *HotspotLiveState `json:"data,omitempty"`
	Payload   any               `json:"payload,omitempty"`
	Detail    string            `json:"detail,omitempty"`
	Error     string            `json:"error,omitempty"`
}

// HotspotReadback is the combined state read after a setup operation.
type HotspotReadback struct {
	Live   HotspotLiveState       `json:"live"`
	Portal *HotspotPortalReadback `json:"portal,omitempty"`
}

var (
	hotspotNamePattern  = regexp.MustCompile(`^[A-Za-z0-9._-]{1,48}$`)
	hotspotCIDRPattern  = regexp.MustCompile(`^(\d{1,3}\.){3}\d{1,3}/24$`)
	hotspotRangePattern = regexp.MustCompile(`^(\d{1,3}\.){3}\d{1,3}-(\d{1,3}\.){3}\d{1,3}$`)
	hotspotHostPattern  = regexp.MustCompile(`^[A-Za-z0-9._-]{1,253}$`)
)

func pushChange(changes *[]Change, step, action, detail string) {
	*changes = append(*changes, Change{Step: step, Action: action, Detail: detail})
}

func isYes(value string) bool {
	value = strings.ToLower(strings.TrimSpace(value))
	return value == "yes" || value == "true"
}

func hasRowKey(row Row, key string) bool {
	_, ok := row[key]
	return ok
}

func splitCSV(value string) []string {
	parts := strings.Split(value, ",")
	out := make([]string, 0, len(parts))
	seen := map[string]bool{}
	for _, part := range parts {
		item := strings.TrimSpace(part)
		if item == "" || seen[item] {
			continue
		}
		seen[item] = true
		out = append(out, item)
	}
	return out
}

func validIPv4(value string) bool {
	parts := strings.Split(value, ".")
	if len(parts) != 4 {
		return false
	}
	for _, part := range parts {
		n, err := strconv.Atoi(part)
		if err != nil || n < 0 || n > 255 || (len(part) > 1 && part[0] == '0') {
			return false
		}
	}
	return true
}

func gatewaySubnet(addressCIDR string) (gateway, subnet string, ok bool) {
	gateway = strings.TrimSpace(strings.SplitN(addressCIDR, "/", 2)[0])
	if !validIPv4(gateway) || !hotspotCIDRPattern.MatchString(addressCIDR) {
		return "", "", false
	}
	octets := strings.Split(gateway, ".")
	return gateway, octets[0] + "." + octets[1] + "." + octets[2], true
}

// EnsureHotspotServer creates the gateway address, customer pool, DHCP server
// and network, hotspot profile and hotspot server. It never removes or
// overwrites an existing conflicting pool or a non-bridge interface.
func (c *Client) EnsureHotspotServer(ctx context.Context, opts HotspotOptions) ([]Change, error) {
	changes := []Change{}
	if !hotspotNamePattern.MatchString(opts.ServerName) ||
		!hotspotNamePattern.MatchString(opts.PoolName) ||
		!hotspotNamePattern.MatchString(opts.ProfileName) ||
		!hotspotNamePattern.MatchString(opts.InterfaceName) {
		pushChange(&changes, "settings", "failed", "server, pool, profile and interface names must use letters, numbers, dot, dash or underscore")
		return changes, nil
	}
	gateway, subnet, ok := gatewaySubnet(opts.AddressCIDR)
	if !ok {
		pushChange(&changes, "gateway address", "failed", "the gateway must be an IPv4 address with a /24 prefix")
		return changes, nil
	}
	if !hotspotRangePattern.MatchString(opts.PoolRange) {
		pushChange(&changes, "address pool", "failed", "the customer range must look like 10.20.0.10-10.20.0.254")
		return changes, nil
	}
	rangeParts := strings.SplitN(opts.PoolRange, "-", 2)
	if !validIPv4(rangeParts[0]) || !validIPv4(rangeParts[1]) || !strings.HasPrefix(rangeParts[0], subnet+".") || !strings.HasPrefix(rangeParts[1], subnet+".") {
		pushChange(&changes, "address pool", "failed", fmt.Sprintf("the customer range %s is not inside %s", opts.PoolRange, opts.AddressCIDR))
		return changes, nil
	}

	interfaces, err := c.printRows(ctx, "/interface/print")
	if err != nil {
		return changes, err
	}
	var iface Row
	for _, row := range interfaces {
		if strings.TrimSpace(row["name"]) == opts.InterfaceName {
			iface = row
			break
		}
	}
	if iface == nil {
		pushChange(&changes, "interface", "failed", fmt.Sprintf("this router has no interface named %s", opts.InterfaceName))
		return changes, nil
	}
	if !strings.EqualFold(strings.TrimSpace(iface["type"]), "bridge") {
		pushChange(&changes, "interface", "failed", fmt.Sprintf("%s is a %s interface, not a bridge; the hotspot must run on a bridge", opts.InterfaceName, iface["type"]))
		return changes, nil
	}

	// ONE HOTSPOT SERVER PER INTERFACE.
	//
	// A router that already runs a Hotspot — the MikroTik default, or one
	// set up by hand before Tenvik managed it — refuses a second server on
	// the same bridge. Trying to add one fails the entire run, and leaves
	// the operator looking at a working Hotspot and a console claiming it
	// was never set up. So an existing server on the chosen interface is
	// adopted: its name, profile and address pool are kept, and only what
	// is missing gets written.
	servers, err := c.printRows(ctx, "/ip/hotspot/print")
	if err != nil {
		return changes, err
	}
	var adopted Row
	for _, row := range servers {
		if strings.TrimSpace(row["interface"]) == opts.InterfaceName {
			adopted = row
			break
		}
	}
	serverName := opts.ServerName
	profileName := opts.ProfileName
	poolName := opts.PoolName
	if adopted != nil {
		if name := strings.TrimSpace(adopted["name"]); name != "" {
			serverName = name
		}
		if profile := strings.TrimSpace(adopted["profile"]); profile != "" {
			profileName = profile
		}
		if pool := strings.TrimSpace(adopted["address-pool"]); pool != "" {
			poolName = pool
		}
	}

	addresses, err := c.printRows(ctx, "/ip/address/print")
	if err != nil {
		return changes, err
	}
	managementHost := strings.TrimSpace(opts.ManagementHost)
	if managementHost != "" {
		for _, row := range addresses {
			if strings.TrimSpace(row["interface"]) == opts.InterfaceName && strings.TrimSpace(strings.SplitN(row["address"], "/", 2)[0]) == managementHost {
				pushChange(&changes, "interface", "failed", fmt.Sprintf("%s already carries the operator's management address %s; the hotspot must not share the management interface", opts.InterfaceName, managementHost))
				return changes, nil
			}
		}
	}

	// The gateway an adopted Hotspot already hands out wins over the one in
	// the request: adding a second subnet to the same bridge would split the
	// customers between two networks.
	addressCIDR := opts.AddressCIDR
	if adopted != nil {
		for _, row := range addresses {
			if strings.TrimSpace(row["interface"]) != opts.InterfaceName {
				continue
			}
			existingGateway, existingSubnet, ok := gatewaySubnet(strings.TrimSpace(row["address"]))
			if !ok {
				continue
			}
			addressCIDR = strings.TrimSpace(row["address"])
			gateway = existingGateway
			subnet = existingSubnet
			break
		}
	}

	existingAddress := false
	for _, row := range addresses {
		if strings.TrimSpace(row["address"]) == addressCIDR && strings.TrimSpace(row["interface"]) == opts.InterfaceName {
			existingAddress = true
			break
		}
	}
	if existingAddress {
		pushChange(&changes, "gateway address", "unchanged", addressCIDR)
	} else {
		if _, _, err := c.command(ctx, []string{
			"/ip/address/add",
			"=address=" + addressCIDR,
			"=interface=" + opts.InterfaceName,
			"=comment=Tenvik HotSpot gateway",
		}); err != nil {
			return changes, err
		}
		pushChange(&changes, "gateway address", "created", addressCIDR+" on "+opts.InterfaceName)
	}

	pools, err := c.printRows(ctx, "/ip/pool/print")
	if err != nil {
		return changes, err
	}
	var pool Row
	for _, row := range pools {
		if strings.TrimSpace(row["name"]) == poolName {
			pool = row
			break
		}
	}
	if pool != nil {
		existingRanges := strings.TrimSpace(pool["ranges"])
		adoptedPool := adopted != nil && poolName != opts.PoolName
		if existingRanges != opts.PoolRange && !adoptedPool {
			pushChange(&changes, "address pool", "failed", fmt.Sprintf("a pool named %s already exists with ranges %s; rename it or choose another name", poolName, existingRanges))
			return changes, nil
		}
		pushChange(&changes, "address pool", "unchanged", poolName)
	} else {
		if _, _, err := c.command(ctx, []string{
			"/ip/pool/add",
			"=name=" + poolName,
			"=ranges=" + opts.PoolRange,
			"=comment=Tenvik HotSpot customers",
		}); err != nil {
			return changes, err
		}
		pushChange(&changes, "address pool", "created", opts.PoolRange)
	}

	networkCIDR := subnet + ".0/24"
	dhcpServers, _ := c.printRows(ctx, "/ip/dhcp-server/print")
	var dhcpServer Row
	for _, row := range dhcpServers {
		if strings.TrimSpace(row["interface"]) == opts.InterfaceName {
			dhcpServer = row
			break
		}
	}
	if dhcpServer != nil {
		pushChange(&changes, "dhcp server", "unchanged", strings.TrimSpace(dhcpServer["name"])+" on "+opts.InterfaceName)
	} else {
		if _, _, err := c.command(ctx, []string{
			"/ip/dhcp-server/add",
			"=name=" + opts.ServerName + "-dhcp",
			"=interface=" + opts.InterfaceName,
			"=address-pool=" + poolName,
			"=disabled=no",
		}); err != nil {
			return changes, err
		}
		pushChange(&changes, "dhcp server", "created", opts.ServerName+"-dhcp on "+opts.InterfaceName)
	}

	dhcpNetworks, _ := c.printRows(ctx, "/ip/dhcp-server/network/print")
	existingNetwork := false
	for _, row := range dhcpNetworks {
		if strings.TrimSpace(row["address"]) == networkCIDR {
			existingNetwork = true
			break
		}
	}
	if existingNetwork {
		pushChange(&changes, "dhcp network", "unchanged", networkCIDR)
	} else {
		if _, _, err := c.command(ctx, []string{
			"/ip/dhcp-server/network/add",
			"=address=" + networkCIDR,
			"=gateway=" + gateway,
			"=dns-server=" + gateway,
		}); err != nil {
			return changes, err
		}
		pushChange(&changes, "dhcp network", "created", networkCIDR+" gateway "+gateway)
	}

	profiles, err := c.printRows(ctx, "/ip/hotspot/profile/print")
	if err != nil {
		return changes, err
	}
	var profile Row
	for _, row := range profiles {
		if strings.TrimSpace(row["name"]) == profileName {
			profile = row
			break
		}
	}
	useRadius := opts.UseRadius
	if useRadius == nil {
		detected := false
		if clients, err := c.printRows(ctx, "/radius/print"); err == nil {
			for _, row := range clients {
				if !isYes(row["disabled"]) {
					detected = true
					break
				}
			}
		}
		useRadius = &detected
	}
	if profile != nil {
		pushChange(&changes, "hotspot profile", "unchanged", profileName)
	} else {
		dnsName := strings.TrimSpace(opts.DNSName)
		if dnsName == "" {
			dnsName = "wifi.local"
		}
		radiusValue := "no"
		if *useRadius {
			radiusValue = "yes"
		}
		if _, _, err := c.command(ctx, []string{
			"/ip/hotspot/profile/add",
			"=name=" + profileName,
			"=hotspot-address=" + gateway,
			"=dns-name=" + dnsName,
			"=login-by=http-chap,cookie,mac-cookie",
			"=use-radius=" + radiusValue,
			"=radius-accounting=" + radiusValue,
		}); err != nil {
			return changes, err
		}
		pushChange(&changes, "hotspot profile", "created", profileName)
	}

	existingServer := false
	for _, row := range servers {
		if strings.TrimSpace(row["name"]) == serverName {
			existingServer = true
			break
		}
	}
	if existingServer {
		pushChange(&changes, "hotspot server", "unchanged", fmt.Sprintf("%s on %s", serverName, opts.InterfaceName))
	} else {
		if _, _, err := c.command(ctx, []string{
			"/ip/hotspot/add",
			"=name=" + serverName,
			"=interface=" + opts.InterfaceName,
			"=address-pool=" + poolName,
			"=profile=" + profileName,
			"=disabled=no",
		}); err != nil {
			return changes, err
		}
		pushChange(&changes, "hotspot server", "created", fmt.Sprintf("%s on %s, pool %s, profile %s", serverName, opts.InterfaceName, poolName, profileName))
	}

	after, err := c.printRows(ctx, "/ip/hotspot/print")
	if err != nil {
		return changes, err
	}
	running := false
	for _, row := range after {
		if strings.TrimSpace(row["name"]) == serverName {
			if isYes(row["disabled"]) {
				pushChange(&changes, "read back", "failed", "the router lists the hotspot server as disabled")
				return changes, nil
			}
			running = true
			break
		}
	}
	if !running {
		pushChange(&changes, "read back", "failed", "the router does not list the hotspot server after the write")
	} else {
		pushChange(&changes, "read back", "unchanged", serverName+" is enabled")
	}
	return changes, nil
}

func buildRouterOSLoginHTML(portalURL, routerID string) (string, error) {
	target, err := url.Parse(strings.TrimSpace(portalURL))
	if err != nil || target.Scheme != "https" || target.Host == "" || target.User != nil {
		return "", errors.New("the hotspot portal must use a credential-free HTTPS URL")
	}
	action := html.EscapeString(target.String())
	safeRouterID := html.EscapeString(routerID)
	return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Connecting to WiFi</title>
</head>
<body>
  <p>Connecting to your WiFi provider…</p>
  <form name="redirect" action="` + action + `" method="get">
    <input type="hidden" name="routerId" value="` + safeRouterID + `">
    <input type="hidden" name="link-login" value="$(link-login-only-esc)">
    <input type="hidden" name="link-orig" value="$(link-orig-esc)">
    <input type="hidden" name="chap-id" value="$(chap-id-esc)">
    <input type="hidden" name="chap-challenge" value="$(chap-challenge-esc)">
    <input type="hidden" name="mac" value="$(mac-esc)">
    <input type="hidden" name="ip" value="$(ip-esc)">
    <input type="hidden" name="username" value="$(username-esc)">
  </form>
  <noscript><p>Enable JavaScript and reload to continue.</p></noscript>
  <script>document.forms.redirect.submit();</script>
</body>
</html>`, nil
}

// ConfigureHotspotPortal installs the router-local redirect page, walled
// garden entries and active hotspot profile settings. It does not treat an
// accepted write as proof; ReadHotspotPortal checks the router state.
func (c *Client) ConfigureHotspotPortal(ctx context.Context, opts HotspotPortalOptions) ([]Change, error) {
	changes := []Change{}
	loginHTML, err := buildRouterOSLoginHTML(opts.PortalURL, opts.RouterID)
	if err != nil {
		pushChange(&changes, "portal login page", "failed", err.Error())
		return changes, nil
	}
	hotspotServers, err := c.printRows(ctx, "/ip/hotspot/print")
	if err != nil {
		return changes, err
	}
	if len(hotspotServers) == 0 {
		pushChange(&changes, "hotspot server", "failed", "no hotspot server is configured on this router")
		return changes, nil
	}

	files, err := c.printRows(ctx, "/file/print")
	if err != nil {
		return changes, err
	}
	hasFlash := false
	for _, row := range files {
		if strings.TrimSpace(row["name"]) == "flash" {
			hasFlash = true
			break
		}
	}
	directory := "hotspot"
	if hasFlash {
		directory = "flash/tenvik-portal"
	}
	directoryExists := false
	for _, row := range files {
		if strings.TrimSpace(row["name"]) == directory {
			directoryExists = true
			break
		}
	}
	if !directoryExists && hasFlash {
		if _, _, err := c.command(ctx, []string{"/file/add", "=name=" + directory, "=type=directory"}); err != nil {
			directory = "hotspot"
			pushChange(&changes, "portal directory", "unchanged", directory)
		} else {
			pushChange(&changes, "portal directory", "created", directory)
		}
	} else {
		pushChange(&changes, "portal directory", "unchanged", directory)
	}

	loginFileName := directory + "/login.html"
	currentFiles, err := c.printRows(ctx, "/file/print")
	if err != nil {
		return changes, err
	}
	var loginFile Row
	for _, row := range currentFiles {
		if strings.TrimSpace(row["name"]) == loginFileName {
			loginFile = row
			break
		}
	}
	if loginFile != nil && strings.TrimSpace(loginFile[".id"]) != "" {
		if strings.TrimSpace(loginFile["contents"]) == strings.TrimSpace(loginHTML) && strings.TrimSpace(loginFile["contents"]) != "" {
			pushChange(&changes, "portal login page", "unchanged", loginFileName)
		} else if _, _, err := c.command(ctx, []string{"/file/set", "=.id=" + loginFile[".id"], "=contents=" + loginHTML}); err != nil {
			return changes, err
		} else {
			pushChange(&changes, "portal login page", "updated", loginFileName)
		}
	} else {
		if _, _, err := c.command(ctx, []string{"/file/add", "=name=" + loginFileName, "=contents=" + loginHTML, "=type=file"}); err != nil {
			return changes, err
		}
		pushChange(&changes, "portal login page", "created", loginFileName)
	}

	garden, err := c.printRows(ctx, "/ip/hotspot/walled-garden/print")
	if err != nil {
		return changes, err
	}
	for _, host := range opts.WalledGardenHosts {
		host = strings.TrimSpace(host)
		if host == "" || !hotspotHostPattern.MatchString(host) {
			continue
		}
		exists := false
		for _, row := range garden {
			if strings.TrimSpace(row["dst-host"]) == host {
				exists = true
				break
			}
		}
		if exists {
			pushChange(&changes, "walled garden", "unchanged", host)
			continue
		}
		if _, _, err := c.command(ctx, []string{"/ip/hotspot/walled-garden/add", "=dst-host=" + host}); err != nil {
			return changes, err
		}
		pushChange(&changes, "walled garden", "created", host)
	}

	profiles, err := c.printRows(ctx, "/ip/hotspot/profile/print")
	if err != nil {
		return changes, err
	}
	profileNames := []string{}
	seenProfiles := map[string]bool{}
	for _, server := range hotspotServers {
		name := strings.TrimSpace(server["profile"])
		if name == "" || seenProfiles[name] {
			continue
		}
		seenProfiles[name] = true
		profileNames = append(profileNames, name)
	}
	if len(profileNames) == 0 {
		profileNames = []string{"default"}
	}
	macCookieHours := 72
	if opts.MacCookieHours != nil && *opts.MacCookieHours > 0 {
		macCookieHours = *opts.MacCookieHours
	}
	cookieHours := 72
	if opts.CookieHours != nil && *opts.CookieHours > 0 {
		cookieHours = *opts.CookieHours
	}
	for _, profileName := range profileNames {
		var profile Row
		for _, row := range profiles {
			if strings.TrimSpace(row["name"]) == profileName {
				profile = row
				break
			}
		}
		if profile == nil || strings.TrimSpace(profile[".id"]) == "" {
			pushChange(&changes, "hotspot profile", "failed", "no hotspot profile named "+profileName)
			continue
		}
		methods := splitCSV(profile["login-by"])
		required := []string{"mac-cookie", "cookie", "http-chap"}
		for _, method := range required {
			found := false
			for _, existing := range methods {
				if existing == method {
					found = true
					break
				}
			}
			if !found {
				methods = append(methods, method)
			}
		}
		wanted := [][2]string{
			{"login-by", strings.Join(methods, ",")},
			{"http-cookie-lifetime", strconv.Itoa(cookieHours) + "h"},
			{"html-directory-override", directory},
		}
		if hasRowKey(profile, "add-mac-cookie") {
			wanted = append(wanted, [2]string{"add-mac-cookie", "yes"})
		}
		if hasRowKey(profile, "mac-cookie-timeout") {
			wanted = append(wanted, [2]string{"mac-cookie-timeout", strconv.Itoa(macCookieHours) + "h"})
		}
		diffWords := []string{"/ip/hotspot/profile/set", "=.id=" + profile[".id"]}
		diffLabels := []string{}
		for _, pair := range wanted {
			if profile[pair[0]] != pair[1] {
				diffWords = append(diffWords, "="+pair[0]+"="+pair[1])
				diffLabels = append(diffLabels, pair[0]+"="+pair[1])
			}
		}
		if len(diffLabels) == 0 {
			pushChange(&changes, "hotspot profile", "unchanged", profileName+": portal and remember-me are configured")
			continue
		}
		if _, _, err := c.command(ctx, diffWords); err != nil {
			return changes, err
		}
		pushChange(&changes, "hotspot profile", "updated", profileName+": "+strings.Join(diffLabels, ","))
	}
	return changes, nil
}

// ReadHotspotPortal reads the active portal binding state back.
func (c *Client) ReadHotspotPortal(ctx context.Context) (HotspotPortalReadback, error) {
	out := HotspotPortalReadback{
		HotspotServers: []HotspotServer{},
		WalledGarden:   []string{},
		Profiles:       []HotspotProfileSummary{},
	}
	servers, err := c.printRows(ctx, "/ip/hotspot/print")
	if err != nil {
		return out, err
	}
	garden, err := c.printRows(ctx, "/ip/hotspot/walled-garden/print")
	if err != nil {
		return out, err
	}
	profiles, err := c.printRows(ctx, "/ip/hotspot/profile/print")
	if err != nil {
		return out, err
	}
	files, err := c.printRows(ctx, "/file/print")
	if err != nil {
		return out, err
	}
	activeNames := map[string]bool{}
	for _, row := range servers {
		out.HotspotServers = append(out.HotspotServers, HotspotServer{
			Name:      optionalString(row["name"]),
			Interface: optionalString(row["interface"]),
			Profile:   optionalString(row["profile"]),
		})
		if name := strings.TrimSpace(row["profile"]); name != "" {
			activeNames[name] = true
		}
	}
	for _, row := range garden {
		if host := strings.TrimSpace(row["dst-host"]); host != "" {
			out.WalledGarden = append(out.WalledGarden, host)
		}
	}
	fileNames := map[string]bool{}
	for _, row := range files {
		fileNames[strings.TrimSpace(row["name"])] = true
	}
	allHaveLoginPage := true
	for _, row := range profiles {
		name := strings.TrimSpace(row["name"])
		if !activeNames[name] {
			continue
		}
		summary := HotspotProfileSummary{
			Name:                  name,
			LoginBy:               optionalString(row["login-by"]),
			HTMLDirectoryOverride: optionalString(row["html-directory-override"]),
			AddMacCookie:          optionalString(row["add-mac-cookie"]),
			MacCookieTimeout:      optionalString(row["mac-cookie-timeout"]),
			HTTPCookieLifetime:    optionalString(row["http-cookie-lifetime"]),
			HasMacCookieField:     hasRowKey(row, "add-mac-cookie"),
			HasMacCookieTimeout:   hasRowKey(row, "mac-cookie-timeout"),
		}
		out.Profiles = append(out.Profiles, summary)
		dir := ""
		if summary.HTMLDirectoryOverride != nil {
			dir = strings.TrimSpace(*summary.HTMLDirectoryOverride)
		}
		if dir == "" || !fileNames[dir+"/login.html"] {
			allHaveLoginPage = false
		}
	}
	out.PortalLoginPagePresent = len(out.Profiles) > 0 && allHaveLoginPage
	return out, nil
}

func portalProfilesReady(servers []HotspotServer, profiles []HotspotProfileSummary) bool {
	if len(servers) == 0 {
		return false
	}
	byName := map[string]HotspotProfileSummary{}
	for _, profile := range profiles {
		byName[profile.Name] = profile
	}
	for _, server := range servers {
		if server.Profile == nil || strings.TrimSpace(*server.Profile) == "" {
			return false
		}
		profile, ok := byName[strings.TrimSpace(*server.Profile)]
		if !ok {
			return false
		}
		dir := ""
		if profile.HTMLDirectoryOverride != nil {
			dir = strings.TrimSpace(*profile.HTMLDirectoryOverride)
		}
		if dir != "hotspot" && !strings.HasSuffix(dir, "tenvik-portal") {
			return false
		}
		methods := splitCSV("")
		if profile.LoginBy != nil {
			methods = splitCSV(*profile.LoginBy)
		}
		hasMethod := func(want string) bool {
			for _, method := range methods {
				if method == want {
					return true
				}
			}
			return false
		}
		if !hasMethod("mac-cookie") || !hasMethod("cookie") || !hasMethod("http-chap") {
			return false
		}
		if profile.HasMacCookieField && (profile.AddMacCookie == nil || *profile.AddMacCookie != "yes") {
			return false
		}
		if profile.HasMacCookieTimeout && (profile.MacCookieTimeout == nil || strings.TrimSpace(*profile.MacCookieTimeout) == "" || *profile.MacCookieTimeout == "0s" || *profile.MacCookieTimeout == "0") {
			return false
		}
		if profile.HTTPCookieLifetime == nil || strings.TrimSpace(*profile.HTTPCookieLifetime) == "" || *profile.HTTPCookieLifetime == "0s" || *profile.HTTPCookieLifetime == "0" {
			return false
		}
	}
	return true
}

// ReadHotspotPortalForReadback is a small helper used by operation checks.
func portalBindingReady(readback HotspotPortalReadback, hosts []string) (bool, []Check) {
	checks := []Check{}
	profilesOK := portalProfilesReady(readback.HotspotServers, readback.Profiles)
	checks = append(checks, Check{Step: "portal profiles", OK: profilesOK, Detail: fmt.Sprintf("%d active profile(s) checked", len(readback.Profiles))})
	checks = append(checks, Check{Step: "portal login page", OK: readback.PortalLoginPagePresent, Detail: "local login.html redirect page present"})
	gardenSet := map[string]bool{}
	for _, host := range readback.WalledGarden {
		gardenSet[host] = true
	}
	missing := []string{}
	for _, host := range hosts {
		if !gardenSet[strings.TrimSpace(host)] {
			missing = append(missing, strings.TrimSpace(host))
		}
	}
	checks = append(checks, Check{Step: "walled garden", OK: len(missing) == 0, Detail: fmt.Sprintf("%d required host(s) checked", len(hosts))})
	return profilesOK && readback.PortalLoginPagePresent && len(missing) == 0, checks
}

// RunHotspotSetup runs the allowlisted full setup chain. It writes the
// hotspot server, then optionally portal binding, RADIUS wiring and
// firewall/NAT rules, and finally reads the router back.
func (c *Client) RunHotspotSetup(ctx context.Context, opts HotspotOptions) (OperationResult, error) {
	result := OperationResult{Operation: "hotspot_setup", Changes: []Change{}}
	setupChanges, err := c.EnsureHotspotServer(ctx, opts)
	result.Changes = append(result.Changes, setupChanges...)
	if err != nil {
		return result, err
	}
	if hasFailedChange(setupChanges) {
		result.Error = firstFailedDetail(setupChanges)
		return result, nil
	}
	if opts.Portal != nil {
		portalChanges, err := c.ConfigureHotspotPortal(ctx, *opts.Portal)
		result.Changes = append(result.Changes, portalChanges...)
		if err != nil {
			return result, err
		}
		if hasFailedChange(portalChanges) {
			result.Error = firstFailedDetail(portalChanges)
			return result, nil
		}
	}
	if opts.Radius != nil && strings.TrimSpace(opts.Radius.ServerIP) != "" {
		radiusChanges := c.ConfigureRadius(ctx, *opts.Radius)
		result.Changes = append(result.Changes, radiusChanges...)
		if hasFailedChange(radiusChanges) {
			result.Error = firstFailedDetail(radiusChanges)
			return result, nil
		}
	}
	firewallChanges, err := c.ConfigureFirewallAndNat(ctx, opts.Radius)
	result.Changes = append(result.Changes, firewallChanges...)
	if err != nil {
		return result, err
	}

	readback, err := c.ReadHotspotState(ctx)
	if err != nil {
		return result, err
	}
	result.ReadBack = &readback
	result.Checks = c.VerifyHotspotSetup(ctx, opts, readback)
	if opts.Radius != nil && strings.TrimSpace(opts.Radius.ServerIP) != "" {
		result.Checks = append(result.Checks, c.VerifyRadiusWiring(ctx, *opts.Radius)...)
	}
	result.Checks = append(result.Checks, c.VerifyFirewallAndNat(ctx, opts.Radius)...)
	allChecksOK := true
	for _, check := range result.Checks {
		if !check.OK {
			allChecksOK = false
		}
	}
	if opts.Portal != nil {
		portalOK, portalChecks := portalBindingReadyFor(readback, opts.Portal.WalledGardenHosts)
		result.Checks = append(result.Checks, portalChecks...)
		if !portalOK {
			allChecksOK = false
		}
	}
	if hasFailedChange(result.Changes) {
		result.Error = firstFailedDetail(result.Changes)
		return result, nil
	}
	result.OK = allChecksOK
	if !result.OK {
		for _, check := range result.Checks {
			if !check.OK {
				result.Error = check.Step + ": " + check.Detail
				break
			}
		}
	}
	return result, nil
}

func portalBindingReadyFor(readback HotspotReadback, hosts []string) (bool, []Check) {
	if readback.Portal == nil {
		return false, []Check{{Step: "portal binding", OK: false, Detail: "portal state was not read back"}}
	}
	return portalBindingReady(*readback.Portal, hosts)
}

// ReadHotspotState reads live state and portal state together.
func (c *Client) ReadHotspotState(ctx context.Context) (HotspotReadback, error) {
	live, err := c.ReadHotspotLive(ctx)
	if err != nil {
		return HotspotReadback{}, err
	}
	portal, err := c.ReadHotspotPortal(ctx)
	if err != nil {
		return HotspotReadback{}, err
	}
	return HotspotReadback{Live: live, Portal: &portal}, nil
}

// RunHotspotLiveReads returns live state for the console.
func (c *Client) RunHotspotLiveReads(ctx context.Context) (OperationResult, error) {
	live, err := c.ReadHotspotLive(ctx)
	if err != nil {
		return OperationResult{Operation: "hotspot_live", Changes: []Change{}}, err
	}
	// Whether the router is pointed at the portal is part of the live state
	// the console shows. A portal read that fails does not fail the live
	// read; it just leaves the binding unreported.
	if portal, portalErr := c.ReadHotspotPortal(ctx); portalErr == nil {
		live.Portal = &portal
	}
	return OperationResult{OK: true, Operation: "hotspot_live", Changes: []Change{}, Data: &live}, nil
}

// RunHotspotPortal runs portal binding and verifies it. It can also wire
// RADIUS, firewall and NAT when the caller passes those options.
func (c *Client) RunHotspotPortal(ctx context.Context, portal HotspotPortalOptions, radius *RadiusOptions) (OperationResult, error) {
	result := OperationResult{Operation: "hotspot_portal", Changes: []Change{}}
	changes, err := c.ConfigureHotspotPortal(ctx, portal)
	result.Changes = append(result.Changes, changes...)
	if err != nil {
		return result, err
	}
	if hasFailedChange(changes) {
		result.Error = firstFailedDetail(changes)
		return result, nil
	}
	if radius != nil && strings.TrimSpace(radius.ServerIP) != "" {
		radiusChanges := c.ConfigureRadius(ctx, *radius)
		result.Changes = append(result.Changes, radiusChanges...)
		if hasFailedChange(radiusChanges) {
			result.Error = firstFailedDetail(radiusChanges)
			return result, nil
		}
	}
	firewallChanges, err := c.ConfigureFirewallAndNat(ctx, radius)
	result.Changes = append(result.Changes, firewallChanges...)
	if err != nil {
		return result, err
	}
	readback, err := c.ReadHotspotState(ctx)
	if err != nil {
		return result, err
	}
	result.ReadBack = &readback
	portalOK, checks := portalBindingReady(*readback.Portal, portal.WalledGardenHosts)
	result.Checks = append(result.Checks, checks...)
	if radius != nil && strings.TrimSpace(radius.ServerIP) != "" {
		result.Checks = append(result.Checks, c.VerifyRadiusWiring(ctx, *radius)...)
	}
	result.Checks = append(result.Checks, c.VerifyFirewallAndNat(ctx, radius)...)
	result.OK = portalOK
	for _, check := range result.Checks {
		if !check.OK {
			result.OK = false
		}
	}
	if !result.OK {
		for _, check := range result.Checks {
			if !check.OK {
				result.Error = check.Step + ": " + check.Detail
				break
			}
		}
	}
	return result, nil
}

func hasFailedChange(changes []Change) bool {
	for _, change := range changes {
		if change.Action == "failed" {
			return true
		}
	}
	return false
}

func firstFailedDetail(changes []Change) string {
	for _, change := range changes {
		if change.Action == "failed" {
			if change.Detail != "" {
				return change.Step + ": " + change.Detail
			}
			return change.Step + " failed"
		}
	}
	return "the router operation failed"
}
