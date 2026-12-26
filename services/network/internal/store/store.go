// Package store is the PostgreSQL adapter for the Go network service.
//
// Every tenant-owned operation runs in a transaction as app_user with a
// transaction-local tenant context. Enrollment token lookup first sets only
// app.token_hash, then switches to app.tenant_id before touching site, router
// or peer rows. The Go service never reads tenant data with a privileged role.
package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/netip"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tenvik/tenvik-keyd/services/network/internal/model"
	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
	"github.com/tenvik/tenvik-keyd/services/network/internal/vpn"
)

var uuidPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type Options struct {
	DatabaseURL    string
	OverlayCIDR    netip.Prefix
	ServerAddress  netip.Addr
	Now            func() time.Time
}

type Store struct {
	pool          *pgxpool.Pool
	overlayCIDR   netip.Prefix
	serverAddress netip.Addr
	now           func() time.Time
}

func Open(ctx context.Context, opts Options) (*Store, error) {
	if strings.TrimSpace(opts.DatabaseURL) == "" {
		return nil, errors.New("database URL is required")
	}
	if !opts.OverlayCIDR.IsValid() {
		return nil, errors.New("overlay CIDR is required")
	}
	cfg, err := pgxpool.ParseConfig(opts.DatabaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse database URL: %w", err)
	}
	if cfg.MaxConns < 4 {
		cfg.MaxConns = 4
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("connect to database: %w", err)
	}
	now := opts.Now
	if now == nil {
		now = time.Now
	}
	return &Store{
		pool:          pool,
		overlayCIDR:   opts.OverlayCIDR,
		serverAddress: opts.ServerAddress,
		now:           now,
	}, nil
}

func (s *Store) Close() {
	if s != nil && s.pool != nil {
		s.pool.Close()
	}
}

func isUUID(value string) bool {
	return uuidPattern.MatchString(value)
}

func mapDBError(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return model.ErrNotFound
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		switch pgErr.Code {
		case "23505":
			return model.ErrConflict
		case "22P02", "23514":
			return model.ErrInvalid
		case "23503":
			return model.ErrNotFound
		}
	}
	return err
}

func setTenant(ctx context.Context, tx pgx.Tx, tenantID string) error {
	if _, err := tx.Exec(ctx, `SET LOCAL ROLE app_user`); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `SELECT set_config('app.tenant_id', $1, true)`, tenantID); err != nil {
		return err
	}
	return nil
}

func (s *Store) withTenantTx(ctx context.Context, tenantID string, fn func(pgx.Tx) error) error {
	if !isUUID(tenantID) {
		return model.ErrInvalid
	}
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if err := setTenant(ctx, tx, tenantID); err != nil {
		return mapDBError(err)
	}
	if err := fn(tx); err != nil {
		return mapDBError(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return mapDBError(err)
	}
	return nil
}

func cleanName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" || len(name) > 128 {
		return "", model.ErrInvalid
	}
	return name, nil
}

func dedupeIDs(ids []string) ([]string, error) {
	if len(ids) == 0 || len(ids) > 100 {
		return nil, model.ErrInvalid
	}
	seen := make(map[string]struct{}, len(ids))
	out := make([]string, 0, len(ids))
	for _, raw := range ids {
		id := strings.TrimSpace(raw)
		if !isUUID(id) {
			return nil, model.ErrInvalid
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	if len(out) == 0 {
		return nil, model.ErrInvalid
	}
	return out, nil
}

func (s *Store) CreateEnrollmentToken(ctx context.Context, in model.CreateEnrollmentTokenInput) (model.EnrollmentToken, error) {
	if !isUUID(in.ID) || !isUUID(in.TenantID) || !isUUID(in.SiteID) {
		return model.EnrollmentToken{}, model.ErrInvalid
	}
	name, err := cleanName(in.Name)
	if err != nil {
		return model.EnrollmentToken{}, err
	}
	routerIDs, err := dedupeIDs(in.RouterIDs)
	if err != nil {
		return model.EnrollmentToken{}, err
	}
	if strings.TrimSpace(in.TokenHash) == "" || strings.TrimSpace(in.TokenPrefix) == "" {
		return model.EnrollmentToken{}, model.ErrInvalid
	}
	if !in.ExpiresAt.After(s.now()) {
		return model.EnrollmentToken{}, model.ErrInvalid
	}
	now := s.now().UTC()
	token := model.EnrollmentToken{
		ID:          in.ID,
		TenantID:    in.TenantID,
		SiteID:      in.SiteID,
		Name:        name,
		TokenHash:   in.TokenHash,
		TokenPrefix: in.TokenPrefix,
		RouterIDs:   routerIDs,
		ExpiresAt:   in.ExpiresAt.UTC(),
	}
	err = s.withTenantTx(ctx, in.TenantID, func(tx pgx.Tx) error {
		var siteID string
		if err := tx.QueryRow(ctx, `
			SELECT id::text FROM sites
			WHERE tenant_id = $1::text::uuid AND id = $2::text::uuid AND is_active = true
			FOR UPDATE`, in.TenantID, in.SiteID).Scan(&siteID); err != nil {
			return err
		}
		var activePeer string
		err := tx.QueryRow(ctx, `
			SELECT id::text FROM site_vpn_peers
			WHERE tenant_id = $1::text::uuid AND site_id = $2::text::uuid AND status = 'active'
			LIMIT 1`, in.TenantID, in.SiteID).Scan(&activePeer)
		if err == nil {
			return fmt.Errorf("%w: the site already has an active VPN peer", model.ErrConflict)
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		rows, err := tx.Query(ctx, `
			SELECT n.id::text,
			       EXISTS (
			         SELECT 1 FROM router_connector_bindings b
			         WHERE b.tenant_id = n.tenant_id AND b.nas_device_id = n.id
			       )
			FROM nas_devices n
			WHERE n.tenant_id = $1::text::uuid
			  AND n.site_id = $2::text::uuid
			  AND n.is_active = true
			  AND n.id::text = ANY($3::text[])`,
			in.TenantID, in.SiteID, routerIDs)
		if err != nil {
			return err
		}
		found := 0
		bound := false
		for rows.Next() {
			var id string
			var hasBinding bool
			if err := rows.Scan(&id, &hasBinding); err != nil {
				rows.Close()
				return err
			}
			found++
			if hasBinding {
				bound = true
			}
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()
		if found != len(routerIDs) {
			return fmt.Errorf("%w: every router must be active and belong to the selected site", model.ErrInvalid)
		}
		if bound {
			return model.ErrConnectorBound
		}

		var existingRoute string
		err = tx.QueryRow(ctx, `
			SELECT id::text FROM site_vpn_router_routes
			WHERE tenant_id = $1::text::uuid AND status = 'active'
			  AND nas_device_id::text = ANY($2::text[])
			LIMIT 1`, in.TenantID, routerIDs).Scan(&existingRoute)
		if err == nil {
			return fmt.Errorf("%w: a router already has an active VPN route", model.ErrConflict)
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		routerJSON, err := json.Marshal(routerIDs)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO site_vpn_enrollment_tokens
			  (id, tenant_id, site_id, name, token_hash, token_prefix, router_ids, expires_at, created_at, updated_at)
			VALUES ($1::text::uuid, $2::text::uuid, $3::text::uuid, $4, $5, $6, $7::jsonb, $8, $9, $9)`,
			in.ID, in.TenantID, in.SiteID, name, in.TokenHash, in.TokenPrefix, string(routerJSON), token.ExpiresAt, now)
		return err
	})
	if err != nil {
		return model.EnrollmentToken{}, err
	}
	return token, nil
}

func privateManagementTarget(ipAddress, nasName string) (string, error) {
	target := strings.TrimSpace(ipAddress)
	if target == "" {
		target = strings.TrimSpace(nasName)
	}
	if target == "" {
		return "", model.ErrPrivateManagement
	}
	addr, err := netip.ParseAddr(target)
	if err != nil || !isPrivateManagementIP(addr) {
		return "", model.ErrPrivateManagement
	}
	return addr.String(), nil
}

func isPrivateManagementIP(addr netip.Addr) bool {
	if !addr.IsValid() {
		return false
	}
	if addr.Is4In6() {
		addr = addr.Unmap()
	}
	if addr.IsPrivate() || addr.IsLoopback() || addr.IsLinkLocalUnicast() {
		return true
	}
	// 100.64.0.0/10 is shared address space used by some ISP LANs and CGNAT.
	if addr.Is4() {
		b := addr.As4()
		return b[0] == 100 && b[1] >= 64 && b[1] <= 127
	}
	return false
}

type routerTargetRow struct {
	ID             string
	TargetHost     string
	APIPort        int
	ConnectorBound bool
}

func (s *Store) loadRouterTargets(ctx context.Context, tx pgx.Tx, tenantID, siteID string, routerIDs []string) (map[string]routerTargetRow, error) {
	rows, err := tx.Query(ctx, `
		SELECT n.id::text, COALESCE(n.ip_address, ''), n.nas_name, n.api_port,
		       EXISTS (
		         SELECT 1 FROM router_connector_bindings b
		         WHERE b.tenant_id = n.tenant_id AND b.nas_device_id = n.id
		       )
		FROM nas_devices n
		WHERE n.tenant_id = $1::text::uuid
		  AND n.site_id = $2::text::uuid
		  AND n.is_active = true
		  AND n.id::text = ANY($3::text[])`, tenantID, siteID, routerIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]routerTargetRow, len(routerIDs))
	for rows.Next() {
		var row routerTargetRow
		var ipAddress, nasName string
		if err := rows.Scan(&row.ID, &ipAddress, &nasName, &row.APIPort, &row.ConnectorBound); err != nil {
			return nil, err
		}
		target, err := privateManagementTarget(ipAddress, nasName)
		if err != nil {
			return nil, err
		}
		if row.APIPort < 1 || row.APIPort > 65535 {
			return nil, model.ErrInvalid
		}
		row.TargetHost = target
		out[row.ID] = row
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(out) != len(routerIDs) {
		return nil, fmt.Errorf("%w: every router must be active, private and belong to the selected site", model.ErrInvalid)
	}
	for _, row := range out {
		if row.ConnectorBound {
			return nil, model.ErrConnectorBound
		}
	}
	return out, nil
}

func (s *Store) allocateOverlay(ctx context.Context, tx pgx.Tx) (string, error) {
	for attempt := 0; attempt < 4; attempt++ {
		var ordinal int64
		if err := tx.QueryRow(ctx, `SELECT nextval('public.site_vpn_overlay_seq')`).Scan(&ordinal); err != nil {
			return "", err
		}
		addr, err := vpn.AddressForOffset(s.overlayCIDR, ordinal)
		if err != nil {
			return "", model.ErrOverlayExhausted
		}
		if s.serverAddress.IsValid() && addr == s.serverAddress {
			continue
		}
		return addr.String(), nil
	}
	return "", model.ErrOverlayExhausted
}

func (s *Store) Enroll(ctx context.Context, in model.EnrollInput) (model.EnrollmentResult, error) {
	if !isUUID(in.PeerID) || strings.TrimSpace(in.GatewayName) == "" || len(in.GatewayName) > 128 {
		return model.EnrollmentResult{}, model.ErrInvalid
	}
	if in.TokenHash == "" || in.PublicKey == "" || in.PresharedKeyCiphertext == "" {
		return model.EnrollmentResult{}, model.ErrInvalid
	}
	now := s.now().UTC()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return model.EnrollmentResult{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `SET LOCAL ROLE app_user`); err != nil {
		return model.EnrollmentResult{}, mapDBError(err)
	}
	if _, err := tx.Exec(ctx, `SELECT set_config('app.token_hash', $1, true)`, in.TokenHash); err != nil {
		return model.EnrollmentResult{}, mapDBError(err)
	}

	var tokenID, tenantID, siteID, name, tokenHash, tokenPrefix string
	var routerJSON []byte
	var expiresAt time.Time
	var consumedAt, revokedAt *time.Time
	err = tx.QueryRow(ctx, `
		SELECT id::text, tenant_id::text, site_id::text, name, token_hash, token_prefix,
		       router_ids, expires_at, consumed_at, revoked_at
		FROM site_vpn_enrollment_tokens
		WHERE token_hash = $1
		FOR UPDATE`, in.TokenHash).Scan(
		&tokenID, &tenantID, &siteID, &name, &tokenHash, &tokenPrefix,
		&routerJSON, &expiresAt, &consumedAt, &revokedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return model.EnrollmentResult{}, model.ErrTokenUnavailable
		}
		return model.EnrollmentResult{}, mapDBError(err)
	}
	if revokedAt != nil || consumedAt != nil || !expiresAt.After(now) {
		return model.EnrollmentResult{}, model.ErrTokenUnavailable
	}
	var routerIDs []string
	if err := json.Unmarshal(routerJSON, &routerIDs); err != nil || len(routerIDs) == 0 {
		return model.EnrollmentResult{}, model.ErrInvalid
	}
	routerIDs, err = dedupeIDs(routerIDs)
	if err != nil {
		return model.EnrollmentResult{}, err
	}

	if _, err := tx.Exec(ctx, `SELECT set_config('app.tenant_id', $1, true)`, tenantID); err != nil {
		return model.EnrollmentResult{}, mapDBError(err)
	}

	var lockedSite string
	if err := tx.QueryRow(ctx, `
		SELECT id::text FROM sites
		WHERE tenant_id = $1::text::uuid AND id = $2::text::uuid AND is_active = true
		FOR UPDATE`, tenantID, siteID).Scan(&lockedSite); err != nil {
		return model.EnrollmentResult{}, mapDBError(err)
	}
	var activePeer string
	err = tx.QueryRow(ctx, `
		SELECT id::text FROM site_vpn_peers
		WHERE tenant_id = $1::text::uuid AND site_id = $2::text::uuid AND status = 'active'
		LIMIT 1`, tenantID, siteID).Scan(&activePeer)
	if err == nil {
		return model.EnrollmentResult{}, fmt.Errorf("%w: the site already has an active VPN peer", model.ErrConflict)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return model.EnrollmentResult{}, mapDBError(err)
	}

	targets, err := s.loadRouterTargets(ctx, tx, tenantID, siteID, routerIDs)
	if err != nil {
		return model.EnrollmentResult{}, err
	}
	overlayIP, err := s.allocateOverlay(ctx, tx)
	if err != nil {
		return model.EnrollmentResult{}, err
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO site_vpn_peers
		  (id, tenant_id, site_id, name, public_key, preshared_key_ciphertext, overlay_ip,
		   status, enrolled_at, created_at, updated_at)
		VALUES ($1::text::uuid, $2::text::uuid, $3::text::uuid, $4, $5, $6, $7,
		        'active', $8, $8, $8)`,
		in.PeerID, tenantID, siteID, strings.TrimSpace(in.GatewayName), in.PublicKey,
		in.PresharedKeyCiphertext, overlayIP, now)
	if err != nil {
		return model.EnrollmentResult{}, mapDBError(err)
	}

	routes := make([]model.EnrollmentRoute, 0, len(routerIDs))
	for index, routerID := range routerIDs {
		row := targets[routerID]
		port, err := vpn.RelayPort(index)
		if err != nil {
			return model.EnrollmentResult{}, model.ErrInvalid
		}
		routeID, err := secure.NewUUID()
		if err != nil {
			return model.EnrollmentResult{}, err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO site_vpn_router_routes
			  (id, tenant_id, site_id, peer_id, nas_device_id, overlay_port, status, created_at, updated_at)
			VALUES ($1::text::uuid, $2::text::uuid, $3::text::uuid, $4::text::uuid, $5::text::uuid, $6,
			        'active', $7, $7)`,
			routeID, tenantID, siteID, in.PeerID, routerID, port, now)
		if err != nil {
			return model.EnrollmentResult{}, mapDBError(err)
		}
		routes = append(routes, model.EnrollmentRoute{
			RouteID:    routeID,
			RouterID:   routerID,
			ListenPort: port,
			TargetHost: row.TargetHost,
			TargetPort: row.APIPort,
		})
	}

	tag, err := tx.Exec(ctx, `
		UPDATE site_vpn_enrollment_tokens
		SET consumed_at = $1, updated_at = $1
		WHERE tenant_id = $2::text::uuid AND id = $3::text::uuid
		  AND consumed_at IS NULL AND revoked_at IS NULL`, now, tenantID, tokenID)
	if err != nil {
		return model.EnrollmentResult{}, mapDBError(err)
	}
	if tag.RowsAffected() != 1 {
		return model.EnrollmentResult{}, model.ErrTokenUnavailable
	}

	if err := tx.Commit(ctx); err != nil {
		return model.EnrollmentResult{}, mapDBError(err)
	}
	return model.EnrollmentResult{
		PeerID:      in.PeerID,
		TenantID:    tenantID,
		SiteID:      siteID,
		OverlayIP:   overlayIP,
		OverlayCIDR: s.overlayCIDR.String(),
		Routes:      routes,
	}, nil
}

func (s *Store) RevokePeer(ctx context.Context, tenantID, peerID string) (model.RevokedPeer, error) {
	if !isUUID(tenantID) || !isUUID(peerID) {
		return model.RevokedPeer{}, model.ErrInvalid
	}
	now := s.now().UTC()
	var revoked model.RevokedPeer
	err := s.withTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var id string
		var revokedAt time.Time
		if err := tx.QueryRow(ctx, `
			UPDATE site_vpn_peers
			SET status = 'revoked', revoked_at = $3, updated_at = $3
			WHERE tenant_id = $1::text::uuid AND id = $2::text::uuid AND status = 'active'
			RETURNING id::text, revoked_at`, tenantID, peerID, now).Scan(&id, &revokedAt); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			UPDATE site_vpn_router_routes
			SET status = 'revoked', revoked_at = $3, updated_at = $3
			WHERE tenant_id = $1::text::uuid AND peer_id = $2::text::uuid AND status = 'active'`,
			tenantID, peerID, now); err != nil {
			return err
		}
		revoked = model.RevokedPeer{PeerID: id, Status: "revoked", RevokedAt: revokedAt.UTC()}
		return nil
	})
	if err != nil {
		return model.RevokedPeer{}, err
	}
	return revoked, nil
}

func (s *Store) ListTenantIDs(ctx context.Context) ([]string, error) {
	rows, err := s.pool.Query(ctx, `SELECT id::text FROM tenants WHERE status <> 'suspended' ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		if isUUID(id) {
			ids = append(ids, id)
		}
	}
	return ids, rows.Err()
}

func (s *Store) ListActivePeers(ctx context.Context) ([]model.WireGuardPeer, error) {
	tenants, err := s.ListTenantIDs(ctx)
	if err != nil {
		return nil, err
	}
	var all []model.WireGuardPeer
	for _, tenantID := range tenants {
		err := s.withTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
			rows, err := tx.Query(ctx, `
				SELECT id::text, tenant_id::text, site_id::text, name, public_key,
				       preshared_key_ciphertext, overlay_ip
				FROM site_vpn_peers
				WHERE status = 'active'
				ORDER BY id`)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var peer model.WireGuardPeer
				if err := rows.Scan(&peer.PeerID, &peer.TenantID, &peer.SiteID, &peer.Name,
					&peer.PublicKey, &peer.PresharedKeyCiphertext, &peer.OverlayIP); err != nil {
					return err
				}
				all = append(all, peer)
			}
			return rows.Err()
		})
		if err != nil {
			return nil, err
		}
	}
	return all, nil
}

func (s *Store) ListProbeTargets(ctx context.Context, tenantID string) ([]model.ProbeTarget, error) {
	var targets []model.ProbeTarget
	err := s.withTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT p.tenant_id::text, p.id::text, p.site_id::text, r.id::text, n.id::text,
			       n.name, p.overlay_ip, r.overlay_port,
			       COALESCE(NULLIF(n.ip_address, ''), n.nas_name),
			       n.api_port, COALESCE(n.router_username, ''), COALESCE(n.router_password, ''),
			       EXISTS (
			         SELECT 1 FROM router_connector_bindings b
			         WHERE b.tenant_id = p.tenant_id AND b.nas_device_id = n.id
			       ) AS connector_bound,
			       n.is_active
			FROM site_vpn_peers p
			JOIN site_vpn_router_routes r
			  ON r.tenant_id = p.tenant_id AND r.peer_id = p.id AND r.status = 'active'
			JOIN nas_devices n
			  ON n.tenant_id = r.tenant_id AND n.id = r.nas_device_id AND n.is_active = true
			WHERE p.tenant_id = $1::text::uuid AND p.status = 'active'
			ORDER BY p.id, n.id`, tenantID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var target model.ProbeTarget
			if err := rows.Scan(
				&target.TenantID, &target.PeerID, &target.SiteID, &target.RouteID, &target.NasDeviceID,
				&target.Name, &target.OverlayIP, &target.OverlayPort, &target.RouterHost,
				&target.APIPort, &target.RouterUsername, &target.RouterPassword,
				&target.ConnectorBound, &target.RouterIsActive,
			); err != nil {
				return err
			}
			targets = append(targets, target)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return targets, nil
}

func nullableInt(value *int) any {
	if value == nil {
		return nil
	}
	return *value
}

func nullableString(value string) any {
	if value == "" {
		return nil
	}
	return value
}

func (s *Store) RecordProbe(ctx context.Context, record model.ProbeRecord) error {
	if !isUUID(record.TenantID) || !isUUID(record.NasDeviceID) {
		return model.ErrInvalid
	}
	checkedAt := record.CheckedAt
	if checkedAt.IsZero() {
		checkedAt = s.now().UTC()
	}
	return s.withTenantTx(ctx, record.TenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			INSERT INTO router_health
			  (tenant_id, nas_device_id, ok, cpu, memory, free_disk_kb, uptime_seconds,
			   version, rx_bytes, tx_bytes, error, checked_at)
			VALUES ($1::text::uuid, $2::text::uuid, $3, $4, $5, $6, $7, $8, 0, 0, $9, $10)`,
			record.TenantID, record.NasDeviceID, record.OK,
			nullableInt(record.CPU), nullableInt(record.Memory), nullableInt(record.FreeDiskKb),
			nullableInt(record.UptimeSeconds), nullableString(record.Version),
			nullableString(record.HealthError), checkedAt)
		if err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `
			UPDATE nas_devices
			SET health_status = $3,
			    health_checked_at = $4,
			    health_error = $5,
			    model = COALESCE(NULLIF($6, ''), model),
			    os_version = COALESCE(NULLIF($7, ''), os_version),
			    router_identity = COALESCE(NULLIF($8, ''), router_identity),
			    last_synced_at = CASE WHEN $9 THEN $4 ELSE last_synced_at END,
			    updated_at = $4
			WHERE tenant_id = $1::text::uuid AND id = $2::text::uuid`,
			record.TenantID, record.NasDeviceID, record.HealthStatus, checkedAt,
			nullableString(record.HealthError), record.Model, record.Version,
			record.RouterIdentity, record.OK)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return model.ErrNotFound
		}
		return nil
	})
}
