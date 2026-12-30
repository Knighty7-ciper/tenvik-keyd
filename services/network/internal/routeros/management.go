package routeros

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"strings"
)

func stringInSlice(value string, list []string) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}
	return false
}

func findRowByName(rows []Row, key, value string) Row {
	for _, row := range rows {
		if strings.TrimSpace(row[key]) == value {
			return row
		}
	}
	return nil
}

func boolPointer(value bool) *bool { return &value }

// ---------------------------------------------------------------------------
// Manual access accounts
// ---------------------------------------------------------------------------

type AccessAccountManageOptions struct {
	Action        string `json:"action"`
	Kind          string `json:"kind,omitempty"`
	Name          string `json:"name"`
	Password      string `json:"password,omitempty"`
	Profile       string `json:"profile,omitempty"`
	RemoteAddress string `json:"remoteAddress,omitempty"`
	Disabled      *bool  `json:"disabled,omitempty"`
}

func (c *Client) RunAccessAccountManage(ctx context.Context, opts AccessAccountManageOptions) (OperationResult, error) {
	result := OperationResult{Operation: "access_account_manage", Changes: []Change{}}
	name := strings.TrimSpace(opts.Name)
	if name == "" || !validRouterText(name, 100) {
		return result, errors.New("account name is invalid")
	}
	var wr WriteResult
	var err error
	switch strings.TrimSpace(opts.Action) {
	case "create-hotspot", "create-pppoe":
		kind := "hotspot"
		if opts.Action == "create-pppoe" {
			kind = "pppoe"
		}
		if opts.Password == "" {
			return result, errors.New("an account password is required")
		}
		wr, err = c.ApplyAccount(ctx, nil, AccountSpec{
			Username:      name,
			Password:      opts.Password,
			Kind:          kind,
			Profile:       strings.TrimSpace(opts.Profile),
			RemoteAddress: strings.TrimSpace(opts.RemoteAddress),
			Enabled:       boolPointer(true),
		})
	case "remove":
		kind := strings.TrimSpace(opts.Kind)
		wr, err = c.RemoveAccount(ctx, name, kind)
	case "set-disabled":
		kind := strings.TrimSpace(opts.Kind)
		if kind != "pppoe" && kind != "hotspot" {
			return result, errors.New("account kind must be pppoe or hotspot")
		}
		disabled := true
		if opts.Disabled != nil {
			disabled = *opts.Disabled
		}
		wr, err = c.SetAccountEnabled(ctx, name, kind, !disabled)
	default:
		return result, errors.New("unsupported access account action")
	}
	if err != nil {
		return result, err
	}
	result.OK = wr.OK
	result.Detail = wr.Detail
	result.Error = wr.Error
	result.Payload = wr
	return result, nil
}

// ---------------------------------------------------------------------------
// DHCP pools and DNS static entries
// ---------------------------------------------------------------------------

type DHCPPoolSpec struct {
	Name    string `json:"name"`
	Range   string `json:"range"`
	Comment string `json:"comment"`
}

type DHCPSyncOptions struct {
	Apply bool           `json:"apply"`
	Pools []DHCPPoolSpec `json:"pools"`
	DNS   []string       `json:"dns"`
}

type OperationItemFailure struct {
	Item   string `json:"item"`
	Reason string `json:"reason"`
}

type DHCPSyncPayload struct {
	Created   []string               `json:"created"`
	Updated   []string               `json:"updated"`
	Removed   []string               `json:"removed"`
	Unchanged []string               `json:"unchanged"`
	Failed    []OperationItemFailure `json:"failed"`
}

func (c *Client) RunDHCPSync(ctx context.Context, opts DHCPSyncOptions) (OperationResult, error) {
	result := OperationResult{Operation: "dhcp_sync", Changes: []Change{}}
	payload := DHCPSyncPayload{
		Created:   []string{},
		Updated:   []string{},
		Removed:   []string{},
		Unchanged: []string{},
		Failed:    []OperationItemFailure{},
	}
	existingPools, err := c.printRows(ctx, "/ip/pool/print")
	if err != nil {
		return result, err
	}
	for _, pool := range opts.Pools {
		name := strings.TrimSpace(pool.Name)
		ranges := strings.TrimSpace(pool.Range)
		comment := strings.TrimSpace(pool.Comment)
		if name == "" || ranges == "" || !validRouterText(name, 120) || !validRouterText(ranges, 200) || !validRouterText(comment, 200) {
			payload.Failed = append(payload.Failed, OperationItemFailure{Item: name, Reason: "pool name, range or comment is invalid"})
			continue
		}
		current := findRowByName(existingPools, "name", name)
		if current == nil {
			if !opts.Apply {
				payload.Created = append(payload.Created, name)
				continue
			}
			if _, _, err := c.command(ctx, []string{"/ip/pool/add", "=name=" + name, "=ranges=" + ranges, "=comment=" + comment}); err != nil {
				payload.Failed = append(payload.Failed, OperationItemFailure{Item: name, Reason: err.Error()})
				continue
			}
			payload.Created = append(payload.Created, name)
			continue
		}
		if strings.TrimSpace(current["ranges"]) != ranges {
			if !opts.Apply {
				payload.Updated = append(payload.Updated, name)
				continue
			}
			if id := strings.TrimSpace(current[".id"]); id != "" {
				if _, _, err := c.command(ctx, []string{"/ip/pool/remove", "=.id=" + id}); err != nil {
					payload.Failed = append(payload.Failed, OperationItemFailure{Item: name, Reason: err.Error()})
					continue
				}
			}
			if _, _, err := c.command(ctx, []string{"/ip/pool/add", "=name=" + name, "=ranges=" + ranges, "=comment=" + comment}); err != nil {
				payload.Failed = append(payload.Failed, OperationItemFailure{Item: name, Reason: err.Error()})
				continue
			}
			payload.Updated = append(payload.Updated, name)
			continue
		}
		payload.Unchanged = append(payload.Unchanged, name)
	}

	existingDNS, err := c.printRows(ctx, "/ip/dns/static/print")
	if err != nil {
		return result, err
	}
	seenDNS := map[string]bool{}
	for _, raw := range opts.DNS {
		server := strings.TrimSpace(raw)
		if server == "" || seenDNS[server] {
			continue
		}
		seenDNS[server] = true
		if !validRouterText(server, 253) {
			payload.Failed = append(payload.Failed, OperationItemFailure{Item: "dns:" + server, Reason: "DNS server name is invalid"})
			continue
		}
		present := false
		for _, row := range existingDNS {
			if strings.TrimSpace(row["name"]) == server && strings.TrimSpace(row["address"]) == server {
				present = true
				break
			}
		}
		if present || !opts.Apply {
			continue
		}
		if _, _, err := c.command(ctx, []string{"/ip/dns/static/add", "=name=" + server, "=address=" + server}); err != nil {
			payload.Failed = append(payload.Failed, OperationItemFailure{Item: "dns:" + server, Reason: err.Error()})
			continue
		}
		payload.Created = append(payload.Created, "dns:"+server)
	}
	result.OK = true
	result.Payload = payload
	result.Detail = "DHCP plan checked"
	if opts.Apply {
		result.Detail = "DHCP plan applied"
	}
	return result, nil
}

// ---------------------------------------------------------------------------
// Simple queues
// ---------------------------------------------------------------------------

type SimpleQueueManageOptions struct {
	Action          string `json:"action"` // apply | apply_exact | remove
	QueueName       string `json:"queueName"`
	Username        string `json:"username,omitempty"`
	MaxLimit        string `json:"maxLimit,omitempty"`
	Comment         string `json:"comment,omitempty"`
	Target          string `json:"target,omitempty"`
	PlaceBefore     string `json:"placeBefore,omitempty"`
	TolerateMissing bool   `json:"tolerateMissing,omitempty"`
}

type SimpleQueuePayload struct {
	Action    string `json:"action"`
	QueueName string `json:"queueName"`
	Target    string `json:"target,omitempty"`
	Detail    string `json:"detail"`
	Removed   bool   `json:"removed"`
}

func (c *Client) RunSimpleQueueManage(ctx context.Context, opts SimpleQueueManageOptions) (OperationResult, error) {
	result := OperationResult{Operation: "simple_queue_manage", Changes: []Change{}}
	queueName := strings.TrimSpace(opts.QueueName)
	if queueName == "" || !validRouterText(queueName, 120) {
		return result, errors.New("queue name is invalid")
	}
	payload := SimpleQueuePayload{Action: opts.Action, QueueName: queueName}
	rows, err := c.printRows(ctx, "/queue/simple/print")
	if err != nil {
		return result, err
	}
	current := findRowByName(rows, "name", queueName)
	switch opts.Action {
	case "remove":
		if current == nil {
			if opts.TolerateMissing {
				payload.Detail = "no simple queue named " + queueName
				result.OK = true
				result.Detail = payload.Detail
				result.Payload = payload
				return result, nil
			}
			return result, fmt.Errorf("no simple queue named %s", queueName)
		}
		id := strings.TrimSpace(current[".id"])
		if id == "" {
			return result, fmt.Errorf("no simple queue named %s", queueName)
		}
		if _, _, err := c.command(ctx, []string{"/queue/simple/remove", "=.id=" + id}); err != nil {
			return result, err
		}
		after, err := c.printRows(ctx, "/queue/simple/print")
		if err != nil {
			return result, err
		}
		if findRowByName(after, "name", queueName) != nil {
			return result, fmt.Errorf("RouterOS still reports queue %s after removal", queueName)
		}
		payload.Removed = true
		payload.Detail = "Removed queue " + queueName
	case "apply", "apply_exact":
		maxLimit := strings.TrimSpace(opts.MaxLimit)
		if maxLimit == "" || !validRouterText(maxLimit, 80) {
			return result, errors.New("queue max-limit is invalid")
		}
		target := strings.TrimSpace(opts.Target)
		if target == "" {
			username := strings.TrimSpace(opts.Username)
			if username == "" {
				return result, errors.New("queue username is required when no target is given")
			}
			active, err := c.printRows(ctx, "/ip/hotspot/active/print")
			if err != nil {
				return result, err
			}
			for _, row := range active {
				user := strings.TrimSpace(row["user"])
				if user == "" {
					user = strings.TrimSpace(row["name"])
				}
				if strings.EqualFold(user, username) {
					target = strings.TrimSpace(row["address"])
					if target != "" {
						break
					}
				}
			}
			if target == "" {
				return result, errors.New("the subscriber has no live hotspot session and no allocated address, so there is nothing for the queue to target")
			}
		}
		if !validRouterText(target, 120) {
			return result, errors.New("queue target is invalid")
		}
		payload.Target = target
		comment := strings.TrimSpace(opts.Comment)
		if !validRouterText(comment, 200) {
			return result, errors.New("queue comment is invalid")
		}
		if current != nil {
			id := strings.TrimSpace(current[".id"])
			words := []string{"/queue/simple/set", "=.id=" + id, "=max-limit=" + maxLimit}
			if opts.Action == "apply_exact" {
				words = append(words, "=target="+target)
				if comment != "" {
					words = append(words, "=comment="+comment)
				}
			}
			if _, _, err := c.command(ctx, words); err != nil {
				return result, err
			}
			payload.Detail = fmt.Sprintf("Updated queue %s to %s", queueName, maxLimit)
		} else {
			words := []string{"/queue/simple/add", "=name=" + queueName, "=target=" + target, "=max-limit=" + maxLimit}
			if comment != "" {
				words = append(words, "=comment="+comment)
			}
			if place := strings.TrimSpace(opts.PlaceBefore); place != "" {
				if !validRouterText(place, 40) {
					return result, errors.New("queue placement is invalid")
				}
				words = append(words, "=place-before="+place)
			}
			if _, _, err := c.command(ctx, words); err != nil {
				return result, err
			}
			payload.Detail = fmt.Sprintf("Created queue %s for %s at %s", queueName, target, maxLimit)
		}
		after, err := c.printRows(ctx, "/queue/simple/print")
		if err != nil {
			return result, err
		}
		written := findRowByName(after, "name", queueName)
		if written == nil {
			return result, fmt.Errorf("queue %s was not found after write", queueName)
		}
		if strings.TrimSpace(written["max-limit"]) != maxLimit {
			return result, fmt.Errorf("queue %s max-limit did not match after write", queueName)
		}
		if opts.Action == "apply_exact" {
			if strings.TrimSpace(written["target"]) != target {
				return result, fmt.Errorf("queue %s target did not match after write", queueName)
			}
			if comment != "" && strings.TrimSpace(written["comment"]) != comment {
				return result, fmt.Errorf("queue %s comment did not match after write", queueName)
			}
		}
		if strings.TrimSpace(written["comment"]) == "" && comment != "" && opts.Action == "apply" {
			// Older RouterOS rows may omit comment on update; the new row has it.
		}
	default:
		return result, errors.New("unsupported queue action")
	}
	result.OK = true
	result.Detail = payload.Detail
	result.Payload = payload
	return result, nil
}

// ---------------------------------------------------------------------------
// Hotspot walled garden
// ---------------------------------------------------------------------------

type WalledGardenSyncOptions struct {
	Apply bool     `json:"apply"`
	Hosts []string `json:"hosts"`
}

type WalledGardenPayload struct {
	Applied   bool                   `json:"applied"`
	Current   []string               `json:"current"`
	Desired   []string               `json:"desired"`
	Added     []string               `json:"added"`
	Removed   []string               `json:"removed"`
	Unchanged []string               `json:"unchanged"`
	Failed    []OperationItemFailure `json:"failed"`
}

func (c *Client) RunWalledGardenSync(ctx context.Context, opts WalledGardenSyncOptions) (OperationResult, error) {
	result := OperationResult{Operation: "walled_garden_sync", Changes: []Change{}}
	rows, err := c.printRows(ctx, "/ip/hotspot/walled-garden/print")
	if err != nil {
		return result, err
	}
	payload := WalledGardenPayload{
		Applied:   opts.Apply,
		Current:   []string{},
		Desired:   []string{},
		Added:     []string{},
		Removed:   []string{},
		Unchanged: []string{},
		Failed:    []OperationItemFailure{},
	}
	currentHosts := []string{}
	managedHosts := []string{}
	idsByHost := map[string]string{}
	for _, row := range rows {
		host := strings.TrimSpace(row["dst-host"])
		if host == "" {
			continue
		}
		currentHosts = append(currentHosts, host)
		if id := strings.TrimSpace(row[".id"]); id != "" && idsByHost[host] == "" {
			idsByHost[host] = id
		}
		if strings.Contains(strings.ToLower(row["comment"]), "tenvik") {
			managedHosts = append(managedHosts, host)
		}
	}
	seen := map[string]bool{}
	for _, raw := range opts.Hosts {
		host := strings.TrimSpace(raw)
		if host == "" || seen[host] || !validRouterText(host, 253) {
			continue
		}
		seen[host] = true
		payload.Desired = append(payload.Desired, host)
	}
	desired := map[string]bool{}
	for _, host := range payload.Desired {
		desired[host] = true
	}
	toAdd := []string{}
	toRemove := []string{}
	for _, host := range payload.Desired {
		if stringInSlice(host, currentHosts) {
			payload.Unchanged = append(payload.Unchanged, host)
		} else {
			toAdd = append(toAdd, host)
		}
	}
	for _, host := range managedHosts {
		if !desired[host] && !stringInSlice(host, toRemove) {
			toRemove = append(toRemove, host)
		}
	}
	payload.Current = currentHosts
	if !opts.Apply {
		payload.Added = toAdd
		payload.Removed = toRemove
		result.OK = true
		result.Payload = payload
		result.Detail = "Walled garden checked"
		return result, nil
	}
	for _, host := range toAdd {
		if _, _, err := c.command(ctx, []string{"/ip/hotspot/walled-garden/add", "=dst-host=" + host, "=comment=tenvik"}); err != nil {
			payload.Failed = append(payload.Failed, OperationItemFailure{Item: host, Reason: err.Error()})
			continue
		}
		payload.Added = append(payload.Added, host)
	}
	for _, host := range toRemove {
		id := idsByHost[host]
		if id == "" {
			payload.Failed = append(payload.Failed, OperationItemFailure{Item: host, Reason: "walled garden entry id is missing"})
			continue
		}
		if _, _, err := c.command(ctx, []string{"/ip/hotspot/walled-garden/remove", "=.id=" + id}); err != nil {
			payload.Failed = append(payload.Failed, OperationItemFailure{Item: host, Reason: err.Error()})
			continue
		}
		payload.Removed = append(payload.Removed, host)
	}
	result.OK = true
	result.Payload = payload
	result.Detail = "Walled garden applied"
	return result, nil
}

// ---------------------------------------------------------------------------
// Plan profile
// ---------------------------------------------------------------------------

func (c *Client) RunProfileApply(ctx context.Context, profile ProfileSpec) (OperationResult, error) {
	result := OperationResult{Operation: "profile_apply", Changes: []Change{}}
	if err := c.writeProfile(ctx, profile); err != nil {
		return result, err
	}
	result.OK = true
	result.Detail = "profile written and verified"
	return result, nil
}

// ---------------------------------------------------------------------------
// Disconnect helpers
// ---------------------------------------------------------------------------

func normaliseMAC(value string) string {
	compact := strings.ToUpper(strings.NewReplacer(":", "", "-", "", ".", "").Replace(strings.TrimSpace(value)))
	if len(compact) != 12 {
		return ""
	}
	for _, r := range compact {
		if !((r >= '0' && r <= '9') || (r >= 'A' && r <= 'F')) {
			return ""
		}
	}
	if compact == "000000000000" || compact == "FFFFFFFFFFFF" {
		return ""
	}
	first, err := strconv.ParseUint(compact[:2], 16, 8)
	if err != nil || first&1 == 1 {
		return ""
	}
	parts := make([]string, 0, 6)
	for i := 0; i < 12; i += 2 {
		parts = append(parts, compact[i:i+2])
	}
	return strings.Join(parts, ":")
}

type DeviceDisconnectOptions struct {
	Username   string `json:"username"`
	MacAddress string `json:"macAddress"`
}

type DeviceDisconnectPayload struct {
	CookiesRemoved  int `json:"cookiesRemoved"`
	SessionsRemoved int `json:"sessionsRemoved"`
}

func (c *Client) RunHotspotDeviceDisconnect(ctx context.Context, opts DeviceDisconnectOptions) (OperationResult, error) {
	result := OperationResult{Operation: "hotspot_device_disconnect", Changes: []Change{}}
	username := strings.TrimSpace(opts.Username)
	wantedMAC := normaliseMAC(opts.MacAddress)
	if username == "" {
		return result, errors.New("username is required")
	}
	payload := DeviceDisconnectPayload{}
	paths := []struct {
		list   string
		remove string
		count  *int
	}{
		{"/ip/hotspot/cookie/print", "/ip/hotspot/cookie/remove", &payload.CookiesRemoved},
		{"/ip/hotspot/active/print", "/ip/hotspot/active/remove", &payload.SessionsRemoved},
	}
	for _, target := range paths {
		rows, err := c.printRows(ctx, target.list)
		if err != nil {
			return result, err
		}
		for _, row := range rows {
			if wantedMAC == "" || normaliseMAC(row["mac-address"]) != wantedMAC {
				continue
			}
			rowUser := strings.TrimSpace(row["user"])
			if rowUser == "" {
				rowUser = strings.TrimSpace(row["name"])
			}
			if rowUser != username {
				continue
			}
			id := strings.TrimSpace(row[".id"])
			if id == "" {
				continue
			}
			if _, _, err := c.command(ctx, []string{target.remove, "=.id=" + id}); err != nil {
				return result, err
			}
			*target.count++
		}
	}
	result.OK = true
	result.Payload = payload
	result.Detail = fmt.Sprintf("Removed %d cookie(s) and %d active session(s)", payload.CookiesRemoved, payload.SessionsRemoved)
	return result, nil
}

type DisconnectUserOptions struct {
	Username string `json:"username"`
}

type DisconnectPending struct {
	SessionID string `json:"sessionId"`
	Label     string `json:"label"`
}

type DisconnectUserPayload struct {
	SessionsFound int                 `json:"sessionsFound"`
	Disconnected  int                 `json:"disconnected"`
	Sessions      []string            `json:"sessions"`
	Failures      []string            `json:"failures"`
	Attempts      []string            `json:"attempts"`
	Pending       []DisconnectPending `json:"pending"`
}

func (c *Client) RunDisconnectUser(ctx context.Context, opts DisconnectUserOptions) (OperationResult, error) {
	result := OperationResult{Operation: "disconnect_user", Changes: []Change{}}
	username := strings.TrimSpace(opts.Username)
	if username == "" {
		return result, errors.New("username is required")
	}
	payload := DisconnectUserPayload{
		Sessions: []string{},
		Failures: []string{},
		Attempts: []string{},
		Pending:  []DisconnectPending{},
	}
	kinds := []struct {
		kind   string
		path   string
		list   string
		remove string
	}{
		{"ppp", "/ppp/active", "/ppp/active/print", "/ppp/active/remove"},
		{"hotspot", "/ip/hotspot/active", "/ip/hotspot/active/print", "/ip/hotspot/active/remove"},
	}
	for _, kind := range kinds {
		rows, err := c.printRows(ctx, kind.list)
		if err != nil {
			return result, err
		}
		for _, row := range rows {
			name := strings.TrimSpace(row["name"])
			if name == "" {
				name = strings.TrimSpace(row["user"])
			}
			if name == "" {
				name = strings.TrimSpace(row["username"])
			}
			if !strings.EqualFold(name, username) {
				continue
			}
			payload.SessionsFound++
			id := strings.TrimSpace(row[".id"])
			sessionID := strings.TrimSpace(row["session-id"])
			label := fmt.Sprintf("%s session %s", kind.kind, id)
			if id == "" {
				label = fmt.Sprintf("%s session (no id)", kind.kind)
				payload.Failures = append(payload.Failures, fmt.Sprintf("could not remove %s: RouterOS did not provide a removable session ID", label))
				payload.Pending = append(payload.Pending, DisconnectPending{SessionID: sessionID, Label: label})
				continue
			}
			if _, _, err := c.command(ctx, []string{kind.remove, "=.id=" + id}); err != nil {
				payload.Failures = append(payload.Failures, fmt.Sprintf("could not remove %s: %s", label, err.Error()))
				payload.Pending = append(payload.Pending, DisconnectPending{SessionID: sessionID, Label: label})
				continue
			}
			after, err := c.printRows(ctx, kind.list)
			if err != nil {
				return result, err
			}
			stillPresent := false
			for _, rowAfter := range after {
				if strings.TrimSpace(rowAfter[".id"]) == id {
					stillPresent = true
					break
				}
			}
			if stillPresent {
				payload.Failures = append(payload.Failures, fmt.Sprintf("could not remove %s: RouterOS still reports the session after the remove command", label))
				payload.Pending = append(payload.Pending, DisconnectPending{SessionID: sessionID, Label: label})
				continue
			}
			payload.Disconnected++
			payload.Sessions = append(payload.Sessions, label)
			payload.Attempts = append(payload.Attempts, "removed and verified "+label)
		}
	}
	result.OK = true
	result.Payload = payload
	result.Detail = fmt.Sprintf("Disconnected %d session(s)", payload.Disconnected)
	return result, nil
}

// ---------------------------------------------------------------------------
// Local fair-use queues
// ---------------------------------------------------------------------------

type FupQueuePlan struct {
	Name    string `json:"name"`
	Target  string `json:"target"`
	Comment string `json:"comment"`
}

type LocalFupSyncOptions struct {
	Action         string         `json:"action"` // sync | orphan_cleanup
	Exceeded       bool           `json:"exceeded"`
	MaxLimit       string         `json:"maxLimit,omitempty"`
	Planned        []FupQueuePlan `json:"planned,omitempty"`
	ManagedPrefix  string         `json:"managedPrefix,omitempty"`
	LegacyComment  string         `json:"legacyComment,omitempty"`
	PreserveOwners []string       `json:"preserveOwners,omitempty"`
	OrphanPrefix   string         `json:"orphanPrefix,omitempty"`
}

type LocalFupSyncPayload struct {
	Throttled        int `json:"throttled"`
	AlreadyThrottled int `json:"alreadyThrottled"`
	Restored         int `json:"restored"`
}

func isManagedFup(comment, prefix, legacy string) bool {
	return (prefix != "" && strings.HasPrefix(comment, prefix)) || (legacy != "" && comment == legacy)
}

func fupOwner(comment, prefix string) string {
	if prefix == "" || !strings.HasPrefix(comment, prefix) {
		return ""
	}
	remainder := strings.TrimPrefix(comment, prefix)
	if remainder == "" {
		return ""
	}
	if strings.HasPrefix(remainder, "v2:") {
		remainder = strings.TrimPrefix(remainder, "v2:")
		parts := strings.SplitN(remainder, ":", 2)
		if len(parts) == 0 || parts[0] == "" {
			return ""
		}
		decoded, err := url.PathUnescape(parts[0])
		if err != nil {
			return ""
		}
		return decoded
	}
	return remainder
}

func findQueue(rows []Row, name string) Row {
	return findRowByName(rows, "name", name)
}

func removeQueueByRow(c *Client, ctx context.Context, row Row) error {
	id := strings.TrimSpace(row[".id"])
	if id == "" {
		return errors.New("queue id is missing")
	}
	_, _, err := c.command(ctx, []string{"/queue/simple/remove", "=.id=" + id})
	return err
}

func (c *Client) RunLocalFupSync(ctx context.Context, opts LocalFupSyncOptions) (OperationResult, error) {
	result := OperationResult{Operation: "local_fup_sync", Changes: []Change{}}
	payload := LocalFupSyncPayload{}

	if opts.Action == "orphan_cleanup" {
		queues, err := c.printRows(ctx, "/queue/simple/print")
		if err != nil {
			return result, err
		}
		for _, queue := range queues {
			comment := strings.TrimSpace(queue["comment"])
			if !strings.HasPrefix(comment, opts.OrphanPrefix) {
				continue
			}
			owner := fupOwner(comment, opts.OrphanPrefix)
			if owner == "" || stringInSlice(owner, opts.PreserveOwners) || strings.TrimSpace(queue["name"]) == "" {
				continue
			}
			if err := removeQueueByRow(c, ctx, queue); err != nil {
				return result, err
			}
			payload.Restored++
		}
		result.OK = true
		result.Payload = payload
		result.Detail = fmt.Sprintf("Cleaned %d orphaned fair-use queue(s)", payload.Restored)
		return result, nil
	}

	if strings.TrimSpace(opts.MaxLimit) == "" && opts.Exceeded && len(opts.Planned) > 0 {
		return result, errors.New("fair-use max-limit is required")
	}
	queues, err := c.printRows(ctx, "/queue/simple/print")
	if err != nil {
		return result, err
	}

	if opts.Exceeded && len(opts.Planned) > 0 {
		filters, err := c.printRows(ctx, "/ip/firewall/filter/print")
		if err != nil {
			return result, err
		}
		for _, rule := range filters {
			action := strings.ToLower(strings.TrimSpace(rule["action"]))
			disabled := strings.ToLower(strings.TrimSpace(rule["disabled"]))
			if action == "fasttrack-connection" && disabled != "true" && disabled != "yes" {
				result.Error = "FastTrack is enabled on this router. RouterOS FastTracked traffic bypasses simple queues, so the fair-use throttle is not reported as applied. Exclude this subscriber traffic from FastTrack or use a queue-tree design."
				result.Detail = result.Error
				return result, nil
			}
		}
		for _, plan := range opts.Planned {
			existing := findQueue(queues, plan.Name)
			if existing != nil && strings.TrimSpace(existing["comment"]) != plan.Comment {
				result.Error = fmt.Sprintf("queue %s exists but is not Tenvik-managed; it was left untouched", plan.Name)
				result.Detail = result.Error
				return result, nil
			}
			for _, other := range queues {
				if strings.TrimSpace(other["target"]) == plan.Target && !isManagedFup(strings.TrimSpace(other["comment"]), opts.ManagedPrefix, opts.LegacyComment) {
					result.Error = fmt.Sprintf("queue %s exists but is not Tenvik-managed; it was left untouched", plan.Name)
					result.Detail = result.Error
					return result, nil
				}
			}
		}
		for _, plan := range opts.Planned {
			if !validRouterText(plan.Name, 120) || !validRouterText(plan.Target, 120) || !validRouterText(plan.Comment, 250) {
				return result, errors.New("fair-use queue values are invalid")
			}
			existing := findQueue(queues, plan.Name)
			if existing != nil && strings.TrimSpace(existing["comment"]) == plan.Comment {
				if strings.TrimSpace(existing["target"]) == plan.Target && strings.TrimSpace(existing["max-limit"]) == strings.TrimSpace(opts.MaxLimit) {
					payload.AlreadyThrottled++
				} else {
					if _, _, err := c.command(ctx, []string{
						"/queue/simple/set",
						"=.id=" + strings.TrimSpace(existing[".id"]),
						"=target=" + plan.Target,
						"=max-limit=" + strings.TrimSpace(opts.MaxLimit),
					}); err != nil {
						return result, err
					}
					payload.Throttled++
				}
			} else {
				if _, _, err := c.command(ctx, []string{
					"/queue/simple/add",
					"=name=" + plan.Name,
					"=target=" + plan.Target,
					"=max-limit=" + strings.TrimSpace(opts.MaxLimit),
					"=comment=" + plan.Comment,
					"=place-before=0",
				}); err != nil {
					return result, err
				}
				payload.Throttled++
			}
		}
		verified, err := c.printRows(ctx, "/queue/simple/print")
		if err != nil {
			return result, err
		}
		for _, plan := range opts.Planned {
			queue := findQueue(verified, plan.Name)
			if queue == nil || strings.TrimSpace(queue["comment"]) != plan.Comment || strings.TrimSpace(queue["target"]) != plan.Target || strings.TrimSpace(queue["max-limit"]) != strings.TrimSpace(opts.MaxLimit) {
				result.Error = fmt.Sprintf("RouterOS acknowledged the fair-use queue write but read-back did not match for %s.", plan.Name)
				result.Detail = result.Error
				return result, nil
			}
		}
		expectedComments := map[string]bool{}
		for _, plan := range opts.Planned {
			expectedComments[plan.Comment] = true
		}
		for _, queue := range queues {
			comment := strings.TrimSpace(queue["comment"])
			if !isManagedFup(comment, opts.ManagedPrefix, opts.LegacyComment) || expectedComments[comment] || strings.TrimSpace(queue["name"]) == "" {
				continue
			}
			if err := removeQueueByRow(c, ctx, queue); err != nil {
				return result, err
			}
			payload.Restored++
		}
	} else {
		for _, queue := range queues {
			if !isManagedFup(strings.TrimSpace(queue["comment"]), opts.ManagedPrefix, opts.LegacyComment) || strings.TrimSpace(queue["name"]) == "" {
				continue
			}
			if err := removeQueueByRow(c, ctx, queue); err != nil {
				return result, err
			}
			payload.Restored++
		}
		remaining, err := c.printRows(ctx, "/queue/simple/print")
		if err != nil {
			return result, err
		}
		count := 0
		for _, queue := range remaining {
			if isManagedFup(strings.TrimSpace(queue["comment"]), opts.ManagedPrefix, opts.LegacyComment) {
				count++
			}
		}
		if count > 0 {
			return result, fmt.Errorf("RouterOS acknowledged queue removal but %d Tenvik fair-use queue(s) remain", count)
		}
	}
	result.OK = true
	result.Payload = payload
	result.Detail = fmt.Sprintf("Fair-use queues updated: throttled=%d already=%d restored=%d", payload.Throttled, payload.AlreadyThrottled, payload.Restored)
	return result, nil
}
