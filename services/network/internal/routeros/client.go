// Package routeros is a small, read-only RouterOS API client for the Go
// network worker. It exposes only fixed system identity and resource reads.
// There is no public method that accepts arbitrary command words.
package routeros

import (
	"bufio"
	"context"
	"crypto/md5"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"time"
)

const (
	defaultTimeout = 8 * time.Second
	maxWordBytes   = 1024 * 1024
	// The original worker only read two small system menus. The LAN gateway
	// also reads interface, pool, lease and active-session tables, which can
	// legitimately contain hundreds of rows on a busy router.
	maxRows      = 4096
	maxSentences = 8192
	maxWords     = 512
)

type Row map[string]string

type AuthError struct {
	Message string
}

func (e *AuthError) Error() string {
	if e.Message == "" {
		return "RouterOS login failed"
	}
	return "RouterOS login failed: " + e.Message
}

type ConfigError struct {
	Message string
}

func (e *ConfigError) Error() string { return e.Message }

type ProtocolError struct {
	Message string
}

func (e *ProtocolError) Error() string { return "RouterOS protocol error: " + e.Message }

type Options struct {
	Addr           string
	Username       string
	Password       string
	Timeout        time.Duration
	TLS            *tls.Config
	AllowPlaintext bool
}

type Client struct {
	opts   Options
	conn   net.Conn
	reader *bufio.Reader
}

func NewClient(opts Options) (*Client, error) {
	if _, _, err := net.SplitHostPort(opts.Addr); err != nil {
		return nil, &ConfigError{Message: "RouterOS target must be host:port"}
	}
	if opts.Username == "" {
		return nil, &ConfigError{Message: "RouterOS username is not configured"}
	}
	if opts.Timeout <= 0 {
		opts.Timeout = defaultTimeout
	}
	if opts.TLS == nil && !opts.AllowPlaintext {
		return nil, &ConfigError{Message: "plaintext RouterOS API is disabled; use TLS with a trusted CA or explicitly opt in for the WireGuard overlay"}
	}
	if opts.TLS != nil {
		if opts.TLS.InsecureSkipVerify {
			return nil, &ConfigError{Message: "RouterOS TLS cannot skip certificate verification"}
		}
		if opts.TLS.ServerName == "" {
			return nil, &ConfigError{Message: "RouterOS TLS needs the router certificate name"}
		}
	}
	return &Client{opts: opts}, nil
}

func (c *Client) Close() {
	if c.conn != nil {
		_ = c.conn.Close()
		c.conn = nil
	}
}

func (c *Client) Connect(ctx context.Context) error {
	if c.conn != nil {
		return nil
	}
	dialer := net.Dialer{Timeout: c.opts.Timeout}
	raw, err := dialer.DialContext(ctx, "tcp", c.opts.Addr)
	if err != nil {
		return fmt.Errorf("connect to RouterOS relay: %w", err)
	}
	conn := raw
	if c.opts.TLS != nil {
		tlsConn := tls.Client(raw, c.opts.TLS.Clone())
		_ = tlsConn.SetDeadline(time.Now().Add(c.opts.Timeout))
		if err := tlsConn.HandshakeContext(ctx); err != nil {
			_ = raw.Close()
			return fmt.Errorf("RouterOS TLS handshake failed: %w", err)
		}
		conn = tlsConn
	}
	c.conn = conn
	c.reader = bufio.NewReader(conn)
	if err := c.login(ctx); err != nil {
		c.Close()
		return err
	}
	return nil
}

func (c *Client) login(ctx context.Context) error {
	if err := c.setDeadline(); err != nil {
		return err
	}
	_ = ctx
	_, done, err := c.roundTrip([]string{"/login", "=name=" + c.opts.Username, "=password=" + c.opts.Password})
	if err != nil {
		var trap *trapError
		if errors.As(err, &trap) {
			return &AuthError{Message: trap.Message}
		}
		return err
	}
	if failure := done["failure"]; failure != "" {
		return &AuthError{Message: failure}
	}
	if challenge, ok := done["ret"]; ok && challenge != "" {
		return c.legacyLogin(challenge)
	}
	return nil
}

func (c *Client) legacyLogin(challengeHex string) error {
	challenge, err := hex.DecodeString(challengeHex)
	if err != nil {
		return &AuthError{Message: "router sent an invalid login challenge"}
	}
	h := md5.New()
	h.Write([]byte{0})
	h.Write([]byte(c.opts.Password))
	h.Write(challenge)
	response := "00" + hex.EncodeToString(h.Sum(nil))
	if err := c.setDeadline(); err != nil {
		return err
	}
	_, done, err := c.roundTrip([]string{"/login", "=name=" + c.opts.Username, "=response=" + response})
	if err != nil {
		var trap *trapError
		if errors.As(err, &trap) {
			return &AuthError{Message: trap.Message}
		}
		return err
	}
	if failure := done["failure"]; failure != "" {
		return &AuthError{Message: failure}
	}
	if ret := done["ret"]; ret != "" {
		return &AuthError{Message: "router requested a second challenge"}
	}
	return nil
}

func (c *Client) SystemResource(ctx context.Context) (Row, error) {
	rows, _, err := c.command(ctx, []string{"/system/resource/print"})
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, &ProtocolError{Message: "system resource reply was empty"}
	}
	return rows[0], nil
}

func (c *Client) SystemIdentity(ctx context.Context) (string, error) {
	rows, _, err := c.command(ctx, []string{"/system/identity/print"})
	if err != nil {
		return "", err
	}
	if len(rows) == 0 || strings.TrimSpace(rows[0]["name"]) == "" {
		return "", &ProtocolError{Message: "system identity reply did not include a name"}
	}
	return rows[0]["name"], nil
}

// HotspotLiveState is the read-only hotspot state used by the console before
// an operator changes anything on the router.
type HotspotLiveState struct {
	Interfaces     []InterfaceState        `json:"interfaces"`
	Servers        []HotspotServer         `json:"servers"`
	Profiles       []string                `json:"profiles"`
	Pools          []string                `json:"pools"`
	ActiveSessions int                     `json:"activeSessions"`
	// Portal is what the router reports about the portal binding: whether
	// the local redirect page exists, which profiles carry it, and which
	// hosts are in the walled garden. Nil when it could not be read.
	Portal *HotspotPortalReadback `json:"portal,omitempty"`
}

type InterfaceState struct {
	Name    string `json:"name"`
	Type    string `json:"type"`
	Running bool   `json:"running"`
}

type HotspotServer struct {
	Name      *string `json:"name"`
	Interface *string `json:"interface"`
	Profile   *string `json:"profile"`
}

// LiveRead is the fixed read used by the router check screen. Optional tables
// that a RouterOS build does not provide are returned empty, matching the
// existing TypeScript client's best-effort reads.
type LiveRead struct {
	Resource     Row    `json:"resource"`
	IdentityName string `json:"identityName"`
	Leases       []Row  `json:"leases"`
	PPPSessions  []Row  `json:"pppSessions"`
	HotspotUsers []Row  `json:"hotspotUsers"`
	RxBytes      string `json:"rxBytes"`
	TxBytes      string `json:"txBytes"`
}

func (c *Client) ReadHotspotLive(ctx context.Context) (HotspotLiveState, error) {
	var state HotspotLiveState

	interfaces, err := c.printRows(ctx, "/interface/print")
	if err != nil {
		return state, err
	}
	servers, err := c.printRows(ctx, "/ip/hotspot/print")
	if err != nil {
		return state, err
	}
	profiles, err := c.printRows(ctx, "/ip/hotspot/user/profile/print")
	if err != nil {
		return state, err
	}
	pools, err := c.printRows(ctx, "/ip/pool/print")
	if err != nil {
		return state, err
	}
	active, err := c.printRows(ctx, "/ip/hotspot/active/print")
	if err != nil {
		active = nil
	}

	state.Interfaces = make([]InterfaceState, 0, len(interfaces))
	for _, row := range interfaces {
		name := strings.TrimSpace(row["name"])
		if name == "" {
			continue
		}
		state.Interfaces = append(state.Interfaces, InterfaceState{
			Name:    name,
			Type:    strings.TrimSpace(row["type"]),
			Running: routerBool(row["running"]),
		})
	}
	state.Servers = make([]HotspotServer, 0, len(servers))
	for _, row := range servers {
		state.Servers = append(state.Servers, HotspotServer{
			Name:      optionalString(row["name"]),
			Interface: optionalString(row["interface"]),
			Profile:   optionalString(row["profile"]),
		})
	}
	state.Profiles = namesFromRows(profiles)
	state.Pools = namesFromRows(pools)
	state.ActiveSessions = len(active)
	return state, nil
}

func (c *Client) ReadLive(ctx context.Context) (LiveRead, error) {
	state := LiveRead{
		Leases:       []Row{},
		PPPSessions:  []Row{},
		HotspotUsers: []Row{},
		RxBytes:      "0",
		TxBytes:      "0",
	}
	if resource, err := c.SystemResource(ctx); err == nil {
		state.Resource = resource
	}
	if identity, err := c.SystemIdentity(ctx); err == nil {
		state.IdentityName = identity
	}
	if rows, err := c.printRows(ctx, "/ip/dhcp-server/lease/print"); err == nil {
		state.Leases = rows
	}
	if rows, err := c.printRows(ctx, "/ppp/active/print"); err == nil {
		state.PPPSessions = rows
	}
	if rows, err := c.printRows(ctx, "/ip/hotspot/active/print"); err == nil {
		state.HotspotUsers = rows
	}
	if rows, err := c.printRows(ctx, "/interface/print"); err == nil {
		state.RxBytes, state.TxBytes = sumInterfaceCounters(rows)
	}
	return state, nil
}

// DiscoveryTables is the fixed set of router tables used by seed and site
// discovery. It lets discovery run over the LAN gateway instead of requiring
// the hosted platform to open a socket to the router.
type DiscoveryTables struct {
	Neighbors  []Row `json:"neighbors"`
	Leases     []Row `json:"leases"`
	ARP        []Row `json:"arp"`
	Addresses  []Row `json:"addresses"`
	Interfaces []Row `json:"interfaces"`
}

func (c *Client) ReadDiscoveryTables(ctx context.Context) (DiscoveryTables, error) {
	tables := DiscoveryTables{}
	var firstErr error
	succeeded := 0
	load := func(path string) []Row {
		rows, err := c.printRows(ctx, path)
		if err != nil {
			if firstErr == nil {
				firstErr = err
			}
			return []Row{}
		}
		succeeded++
		return rows
	}
	tables.Neighbors = load("/ip/neighbor/print")
	tables.Leases = load("/ip/dhcp-server/lease/print")
	tables.ARP = load("/ip/arp/print")
	tables.Addresses = load("/ip/address/print")
	tables.Interfaces = load("/interface/print")
	if succeeded == 0 && firstErr != nil {
		return DiscoveryTables{}, firstErr
	}
	return tables, nil
}

func (c *Client) printRows(ctx context.Context, path string) ([]Row, error) {
	rows, _, err := c.command(ctx, []string{path})
	if err != nil {
		return nil, err
	}
	if rows == nil {
		rows = []Row{}
	}
	return rows, nil
}

func optionalString(value string) *string {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

func namesFromRows(rows []Row) []string {
	names := make([]string, 0, len(rows))
	for _, row := range rows {
		name := strings.TrimSpace(row["name"])
		if name != "" {
			names = append(names, name)
		}
	}
	return names
}

func routerBool(value string) bool {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "false", "no", "0", "disabled":
		return false
	default:
		return true
	}
}

func sumInterfaceCounters(rows []Row) (string, string) {
	var rx, tx uint64
	for _, row := range rows {
		if value, err := strconv.ParseUint(strings.TrimSpace(row["rx-byte"]), 10, 64); err == nil {
			rx += value
		}
		if value, err := strconv.ParseUint(strings.TrimSpace(row["tx-byte"]), 10, 64); err == nil {
			tx += value
		}
	}
	return strconv.FormatUint(rx, 10), strconv.FormatUint(tx, 10)
}

// ProbeAPI fingerprints a RouterOS API listener without logging in or writing
// anything. A RouterOS listener rejects an unauthenticated command with
// !trap/!fatal/!done, which is the identification signal. TLS on 8729 is used
// only for this unauthenticated fingerprint, so certificate verification is
// intentionally skipped here; credential reads still require a trusted CA.
func ProbeAPI(host string, port int, timeout time.Duration) bool {
	if timeout <= 0 {
		timeout = 1200 * time.Millisecond
	}
	dialer := net.Dialer{Timeout: timeout}
	raw, err := dialer.Dial("tcp", net.JoinHostPort(host, strconv.Itoa(port)))
	if err != nil {
		return false
	}
	defer raw.Close()
	conn := net.Conn(raw)
	if port == 8729 {
		tlsConn := tls.Client(raw, &tls.Config{InsecureSkipVerify: true, ServerName: host}) // #nosec G402 -- unauthenticated fingerprint only
		_ = tlsConn.SetDeadline(time.Now().Add(timeout))
		if err := tlsConn.Handshake(); err != nil {
			return false
		}
		conn = tlsConn
	}
	_ = conn.SetDeadline(time.Now().Add(timeout))
	if err := writeSentence(conn, []string{"/system/resource/print"}); err != nil {
		return false
	}
	reader := bufio.NewReader(conn)
	for i := 0; i < 8; i++ {
		sentence, err := readSentence(reader)
		if err != nil {
			return false
		}
		if len(sentence) == 0 {
			continue
		}
		switch sentence[0] {
		case "!re", "!done", "!empty", "!trap", "!fatal":
			// RouterOS API sentences start with a control word. Older
			// RouterOS builds answer an unauthenticated read with !re,
			// newer builds refuse it with !trap. Both fingerprints are
			// RouterOS; an HTTP or other TCP service does not speak this.
			return true
		default:
			return false
		}
	}
	return false
}

func (c *Client) command(ctx context.Context, words []string) ([]Row, Row, error) {
	if c.conn == nil {
		if err := c.Connect(ctx); err != nil {
			return nil, nil, err
		}
	}
	if err := c.setDeadline(); err != nil {
		return nil, nil, err
	}
	rows, done, err := c.roundTrip(words)
	if err != nil {
		var trap *trapError
		if errors.As(err, &trap) {
			return nil, nil, &ProtocolError{Message: trap.Message}
		}
		return nil, nil, err
	}
	return rows, done, nil
}

type trapError struct {
	Message string
}

func (e *trapError) Error() string { return e.Message }

func (c *Client) roundTrip(words []string) ([]Row, Row, error) {
	if c.conn == nil || c.reader == nil {
		return nil, nil, &ProtocolError{Message: "not connected"}
	}
	if err := writeSentence(c.conn, words); err != nil {
		return nil, nil, err
	}
	var rows []Row
	var done Row
	trapMessage := ""
	finished := false
	for i := 0; i < maxSentences; i++ {
		reply, err := readSentence(c.reader)
		if err != nil {
			return nil, nil, err
		}
		if len(reply) == 0 {
			continue
		}
		switch reply[0] {
		case "!re":
			if len(rows) >= maxRows {
				return nil, nil, &ProtocolError{Message: "RouterOS sent too many rows"}
			}
			rows = append(rows, parseAttributes(reply[1:]))
		case "!trap":
			attrs := parseAttributes(reply[1:])
			message := attrs["message"]
			if message == "" {
				message = "request rejected"
			}
			if trapMessage == "" {
				trapMessage = message
			}
		case "!fatal":
			attrs := parseAttributes(reply[1:])
			message := attrs["message"]
			if message == "" && len(reply) > 1 {
				message = reply[1]
			}
			if message == "" {
				message = "router closed the session"
			}
			return nil, nil, &trapError{Message: message}
		case "!done":
			done = parseAttributes(reply[1:])
			finished = true
		default:
			// Unknown tags are ignored, but the reply still needs a !done.
		}
		if finished {
			if trapMessage != "" {
				return nil, nil, &trapError{Message: trapMessage}
			}
			return rows, done, nil
		}
	}
	return nil, nil, &ProtocolError{Message: "RouterOS reply did not finish"}
}

func (c *Client) setDeadline() error {
	if c.conn == nil {
		return &ProtocolError{Message: "not connected"}
	}
	return c.conn.SetDeadline(time.Now().Add(c.opts.Timeout))
}

func parseAttributes(words []string) Row {
	row := Row{}
	for _, word := range words {
		if !strings.HasPrefix(word, "=") {
			continue
		}
		eq := strings.IndexByte(word[1:], '=')
		if eq <= 0 {
			continue
		}
		key := word[1 : 1+eq]
		value := word[2+eq:]
		row[key] = value
	}
	return row
}

func encodeLength(out *[]byte, length int) error {
	if length < 0 || length >= 0x10000000 {
		return errors.New("RouterOS word is too large")
	}
	switch {
	case length < 0x80:
		*out = append(*out, byte(length))
	case length < 0x4000:
		v := length | 0x8000
		*out = append(*out, byte(v>>8), byte(v))
	case length < 0x200000:
		v := length | 0xC00000
		*out = append(*out, byte(v>>16), byte(v>>8), byte(v))
	default:
		v := uint32(length) | 0xE0000000
		*out = append(*out, byte(v>>24), byte(v>>16), byte(v>>8), byte(v))
	}
	return nil
}

func encodeSentence(words []string) ([]byte, error) {
	var out []byte
	for _, word := range words {
		if len(word) > maxWordBytes {
			return nil, &ProtocolError{Message: "RouterOS word is too large"}
		}
		if err := encodeLength(&out, len(word)); err != nil {
			return nil, err
		}
		out = append(out, word...)
	}
	out = append(out, 0)
	return out, nil
}

func writeSentence(w io.Writer, words []string) error {
	payload, err := encodeSentence(words)
	if err != nil {
		return err
	}
	_, err = w.Write(payload)
	return err
}

func readLength(r *bufio.Reader) (int, error) {
	first, err := r.ReadByte()
	if err != nil {
		return 0, err
	}
	switch {
	case first&0x80 == 0:
		return int(first), nil
	case first&0xC0 == 0x80:
		second, err := r.ReadByte()
		if err != nil {
			return 0, err
		}
		return int(first&0x3F)<<8 | int(second), nil
	case first&0xE0 == 0xC0:
		var b [2]byte
		if _, err := io.ReadFull(r, b[:]); err != nil {
			return 0, err
		}
		return int(first&0x1F)<<16 | int(b[0])<<8 | int(b[1]), nil
	case first&0xF0 == 0xE0:
		var b [3]byte
		if _, err := io.ReadFull(r, b[:]); err != nil {
			return 0, err
		}
		return int(first&0x0F)<<24 | int(b[0])<<16 | int(b[1])<<8 | int(b[2]), nil
	default:
		var b [4]byte
		if _, err := io.ReadFull(r, b[:]); err != nil {
			return 0, err
		}
		v := uint64(b[0])<<24 | uint64(b[1])<<16 | uint64(b[2])<<8 | uint64(b[3])
		if v > uint64(maxWordBytes) {
			return 0, &ProtocolError{Message: "RouterOS word is too large"}
		}
		return int(v), nil
	}
}

func readSentence(r *bufio.Reader) ([]string, error) {
	var words []string
	for {
		length, err := readLength(r)
		if err != nil {
			return nil, err
		}
		if length == 0 {
			if len(words) == 0 {
				continue
			}
			return words, nil
		}
		if length > maxWordBytes {
			return nil, &ProtocolError{Message: "RouterOS word is too large"}
		}
		if len(words) >= maxWords {
			return nil, &ProtocolError{Message: "RouterOS sentence has too many words"}
		}
		buf := make([]byte, length)
		if _, err := io.ReadFull(r, buf); err != nil {
			return nil, err
		}
		words = append(words, string(buf))
	}
}

func ParseUptimeSeconds(value string) *int {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil
	}
	total := 0
	matched := false
	numberStart := -1
	for i := 0; i < len(value); i++ {
		ch := value[i]
		if ch >= '0' && ch <= '9' {
			if numberStart < 0 {
				numberStart = i
			}
			continue
		}
		if numberStart < 0 {
			continue
		}
		amount, err := strconv.Atoi(value[numberStart:i])
		if err != nil {
			numberStart = -1
			continue
		}
		multiplier := 0
		switch ch {
		case 'w':
			multiplier = 604800
		case 'd':
			multiplier = 86400
		case 'h':
			multiplier = 3600
		case 'm':
			multiplier = 60
		case 's':
			multiplier = 1
		}
		if multiplier > 0 {
			total += amount * multiplier
			matched = true
		}
		numberStart = -1
	}
	if !matched {
		return nil
	}
	return &total
}

func ParseInt(value string) *int {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil
	}
	parsed, err := strconv.Atoi(value)
	if err != nil {
		return nil
	}
	return &parsed
}
