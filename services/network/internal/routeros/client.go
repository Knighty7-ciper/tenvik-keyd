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
	maxRows        = 8
	maxSentences   = 128
	maxWords       = 512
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
