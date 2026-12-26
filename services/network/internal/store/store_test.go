package store

import (
	"errors"
	"net/netip"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/tenvik/tenvik-keyd/services/network/internal/model"
)

func TestPrivateManagementIP(t *testing.T) {
	allowed := []string{
		"192.168.50.1", "10.0.0.1", "172.16.0.1", "100.64.0.1", "100.127.255.254",
		"169.254.1.1", "127.0.0.1", "fd00::1", "fe80::1", "::ffff:192.168.50.1",
	}
	for _, raw := range allowed {
		if !isPrivateManagementIP(netip.MustParseAddr(raw)) {
			t.Fatalf("%s was rejected as a private management address", raw)
		}
	}
	denied := []string{"8.8.8.8", "1.1.1.1", "100.63.255.255", "100.128.0.0", "2001:4860:4860::8888"}
	for _, raw := range denied {
		if isPrivateManagementIP(netip.MustParseAddr(raw)) {
			t.Fatalf("%s was accepted as a private management address", raw)
		}
	}
	if isPrivateManagementIP(netip.Addr{}) {
		t.Fatal("zero address was accepted")
	}
}

func TestPrivateManagementTarget(t *testing.T) {
	target, err := privateManagementTarget("192.168.50.1", "router.lan")
	if err != nil || target != "192.168.50.1" {
		t.Fatalf("target = %q, %v", target, err)
	}
	target, err = privateManagementTarget("", "10.20.30.40")
	if err != nil || target != "10.20.30.40" {
		t.Fatalf("nas_name fallback = %q, %v", target, err)
	}
	for _, pair := range [][2]string{{"", ""}, {"", "router.example.com"}, {"8.8.8.8", ""}, {"", "8.8.8.8"}} {
		if _, err := privateManagementTarget(pair[0], pair[1]); !errors.Is(err, model.ErrPrivateManagement) {
			t.Fatalf("pair %v error = %v, want ErrPrivateManagement", pair, err)
		}
	}
}

func TestMapDBError(t *testing.T) {
	if mapDBError(nil) != nil {
		t.Fatal("nil error changed")
	}
	if !errors.Is(mapDBError(pgx.ErrNoRows), model.ErrNotFound) {
		t.Fatal("no rows not mapped to ErrNotFound")
	}
	cases := []struct {
		code string
		want error
	}{
		{"23505", model.ErrConflict},
		{"22P02", model.ErrInvalid},
		{"23514", model.ErrInvalid},
		{"23503", model.ErrNotFound},
	}
	for _, tc := range cases {
		err := mapDBError(&pgconn.PgError{Code: tc.code})
		if !errors.Is(err, tc.want) {
			t.Fatalf("code %s mapped to %v, want %v", tc.code, err, tc.want)
		}
	}
	other := errors.New("connection lost")
	if !errors.Is(mapDBError(other), other) {
		t.Fatal("unknown database error was replaced")
	}
}

func TestValidateHelpers(t *testing.T) {
	if !isUUID("11111111-1111-4111-8111-111111111111") || isUUID("not-a-uuid") {
		t.Fatal("UUID validation is wrong")
	}
	if name, err := cleanName("  site-a  "); err != nil || name != "site-a" {
		t.Fatalf("cleanName = %q, %v", name, err)
	}
	if _, err := cleanName(""); !errors.Is(err, model.ErrInvalid) {
		t.Fatalf("empty name error = %v", err)
	}
	ids, err := dedupeIDs([]string{
		"44444444-4444-4444-8444-444444444444",
		"44444444-4444-4444-8444-444444444444",
		"55555555-5555-4555-8555-555555555555",
	})
	if err != nil || len(ids) != 2 {
		t.Fatalf("dedupeIDs = %v, %v", ids, err)
	}
	if _, err := dedupeIDs([]string{"bad"}); !errors.Is(err, model.ErrInvalid) {
		t.Fatalf("bad id error = %v", err)
	}
	if _, err := dedupeIDs(nil); !errors.Is(err, model.ErrInvalid) {
		t.Fatalf("empty ids error = %v", err)
	}
}
