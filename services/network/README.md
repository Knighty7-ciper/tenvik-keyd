# Tenvik network service (Go)

First read-only Go/VPN milestone. This service owns the cloud VPN edge, one-time site gateway enrollment and the read-only RouterOS worker. It is additive: existing TypeScript connector routes, connector tables and Windows connector customers are unchanged.

## LAN router gateway (`tenvik-router-gateway`)

`tenvik-router-gateway` is the small Go service that runs on the operator's own network. A hosted Next.js deployment cannot open TCP sockets to private MikroTik addresses, so this service does the discovery sweep and fixed RouterOS reads from inside the LAN and exposes them over a bearer-protected HTTP API. Publish it to the platform only through an existing VPN or private tunnel; never expose it directly to the internet.

Endpoints:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/healthz` | Liveness check, no auth. |
| `POST` | `/v1/discover` | Sweep a private IPv4 CIDR (`/24`–`/32`), single host, trailing-dot `/24`, or last-octet range for RouterOS API/web fingerprints. |
| `POST` | `/v1/router/read` | Fixed read-only operation: `system`, `hotspot_live`, `live` (leases, PPP/hotspot sessions, interface traffic), or `discovery_tables` (neighbour, DHCP lease, ARP, address and interface tables for seed/site discovery). No arbitrary RouterOS words are accepted. |

Run on the LAN host (Go 1.24+):

```bash
cd services/network
TENVIK_ROUTER_GATEWAY_TOKEN="$(openssl rand -hex 32)" \
TENVIK_ROUTER_GATEWAY_LISTEN_ADDR=127.0.0.1:8790 \
go run ./cmd/tenvik-router-gateway
```

Set `TENVIK_ROUTER_GATEWAY_TLS_CERT_FILE` and `TENVIK_ROUTER_GATEWAY_TLS_KEY_FILE` to serve HTTPS, or put it behind your private tunnel/reverse proxy. Set `ROUTEROS_API_CA` on the gateway host when using RouterOS API-SSL on port 8729. `TENVIK_ROUTER_GATEWAY_TOKEN` must be at least 32 characters. The service refuses non-private IP literals in discovery ranges and router targets.

On the Next.js deployment set `TENVIK_ROUTER_GATEWAY_URL`, `TENVIK_ROUTER_GATEWAY_TOKEN`, and optionally `TENVIK_ROUTER_GATEWAY_TIMEOUT_MS`. When configured, it takes priority over old connector bindings for subnet discovery, `/api/network/routers/[id]/check`, `/api/network/connect`, `/api/network/hotspot/live`, and router detail live reads. Direct RouterOS from Next.js remains only as a fallback when the gateway is not configured.

### Outbound discovery polling

A Vercel deployment normally cannot call an HTTP gateway on a private LAN, even with a bearer token. For discovery, the gateway can instead poll the platform over an outbound HTTPS connection using the existing site collector queue. Set both variables on the gateway host:

```bash
TENVIK_COLLECTOR_PLATFORM_URL=https://v0-tenvikisup.vercel.app \
TENVIK_COLLECTOR_TOKEN=isc_... \
TENVIK_COLLECTOR_POLL_SECONDS=30 \
go run ./cmd/tenvik-router-gateway
```

Create the collector token once for the site (`POST /api/network/collectors` with `siteId` and `name`), then select that site in the Routers page and press **Scan LAN**. The platform queues a collector job; the Go gateway claims it, sweeps the private range locally, and posts the findings back. No inbound LAN access from Vercel is required. The token is collector-scoped: it can report discovery for its own site only.

## What is in this milestone

- **Site gateway enrollment.** An admin creates a one-time token for one site and one or more active routers. The site gateway exchanges the token once for a WireGuard peer config and a route list.
- **VPN-first reachability.** Each site peer gets one unique overlay IP. Each router gets one unique relay port in `20000..29999`. The gateway dials out to the cloud WireGuard endpoint and binds relay listeners only on its overlay IP.
- **No RouterOS credentials on the gateway.** The gateway receives only router management IP/port relay targets. It never receives or stores RouterOS usernames or passwords.
- **Read-only probe.** The worker connects through the gateway relay to each router's RouterOS API/API-SSL and runs only two fixed reads:
  - `/system/resource/print`
  - `/system/identity/print`
  There is no command method in the Go RouterOS client that accepts arbitrary words.
- **Existing connectors stay authoritative.** A router bound in `router_connector_bindings` is rejected when creating a token or enrolling, and skipped by the worker.
- **Tenant isolation.** Migration `0068_site_vpn_readonly_milestone` adds forced-RLS tables for VPN tokens, peers and routes. Go transactions run as `app_user` with transaction-local `app.tenant_id` and `app.token_hash`. Enrollment looks up a token by hash and only then sets tenant context.

## Safety boundaries

- RouterOS management ports are never exposed publicly. Gateway relays bind inside WireGuard only, accept only the VPN server overlay IP, and dial only private/link-local targets saved by enrollment.
- RouterOS API-SSL is required by default and verifies the router certificate against `ROUTEROS_API_CA`. Plaintext API is refused unless `ROUTEROS_API_ALLOW_PLAINTEXT=true` is set deliberately for an isolated overlay/lab.
- `TENVIK_WIREGUARD_APPLY` defaults to `false`. The service writes `TENVIK_WIREGUARD_CONFIG_PATH` with mode `0600`; it only calls `wg-quick up` / `wg syncconf` when apply is explicitly enabled.
- The gateway enrollment token is shown once. Only its SHA-256 hash is stored. Pass the token to the gateway through a file, not a command-line argument.

## Layout

```text
services/network/
  cmd/tenvik-networkd/       serve, worker, create-enrollment, revoke-peer, wireguard-sync
  cmd/tenvik-site-gateway/   enroll, run
  internal/config/           environment and endpoint validation
  internal/secure/           enc:v1 AES-256-GCM, token, UUID and WireGuard key helpers
  internal/store/            PostgreSQL/pgx store under app_user + RLS
  internal/enrollment/       token creation, enrollment, revocation, WireGuard sync
  internal/vpn/              overlay allocation, config rendering, 0600 writes, wg apply
  internal/httpapi/          enrollment and admin HTTP API
  internal/routeros/         fixed-read RouterOS API client
  internal/worker/           read-only probe worker
  internal/gateway/          site gateway enrollment/state
  internal/relay/            overlay-only TCP relay
  deploy/                    systemd units, networkd.env.example, install.sh
```

The WireGuard module path is `github.com/tenvik/tenvik-keyd/services/network` and targets Go 1.24. Dependencies are `github.com/jackc/pgx/v5` and `golang.org/x/crypto`.

## Configuration

See the Go network section in `.env.example`. Required values:

| Variable | Purpose |
| --- | --- |
| `TENVIK_NETWORK_DATABASE_URL` | PostgreSQL URL for the Go service. Falls back to `POSTGRES_URL_NON_POOLING` or `DATABASE_URL`. |
| `APP_ENCRYPTION_KEY` | Same format as the Next.js app: 64 hex characters (or passphrase using scrypt). Used for VPN preshared keys and tenant/field-bound RouterOS credentials. |
| `TENVIK_WIREGUARD_ENDPOINT` | Public `host:port` gateways dial for WireGuard. |
| `TENVIK_WIREGUARD_PRIVATE_KEY` or `..._PRIVATE_KEY_FILE` | Server WireGuard private key (base64, 32 bytes). |
| `TENVIK_WIREGUARD_CONFIG_PATH` | Server WireGuard config file path. Required for sync/apply. |
| `TENVIK_NETWORK_ADMIN_TOKEN` | Bearer token for admin endpoints; at least 32 characters. Admin endpoints reject all requests when unset. |

Defaults: `TENVIK_NETWORK_LISTEN_ADDR=127.0.0.1:8085`, `TENVIK_VPN_OVERLAY_CIDR=100.64.0.0/16`, `TENVIK_WIREGUARD_SERVER_ADDRESS=100.64.0.1`, `TENVIK_WIREGUARD_LISTEN_PORT=51820`, `TENVIK_WIREGUARD_INTERFACE=wg0`. The control plane refuses plaintext HTTP on a non-loopback listener unless `TENVIK_NETWORK_ALLOW_INSECURE_HTTP=true` or TLS cert/key are set.

Worker values: `ROUTEROS_API_TLS=true` and `ROUTEROS_API_CA=<PEM file or inline PEM>` for API-SSL, or explicit `ROUTEROS_API_ALLOW_PLAINTEXT=true` for a controlled overlay/lab. The worker falls back to `ROUTEROS_USER`/`ROUTEROS_PASSWORD` only for legacy rows without per-router credentials, matching the existing app behavior.

## Runbook (staged, no live router writes)

1. **Apply the additive migration.** Run the normal Prisma migration deployment for `0068_site_vpn_readonly_milestone`. It adds `sites_tenant_id_id_key`, `site_vpn_overlay_seq`, and the three forced-RLS tables. It does not alter connector tables or existing routes.
2. **Prepare the VPN host.** Create a server WireGuard key pair, set the WireGuard variables, and allow UDP `TENVIK_WIREGUARD_LISTEN_PORT` on the server firewall. Do not open relay ports publicly; they bind on the gateway overlay and only accept the VPN server overlay address. Do not expose RouterOS API/API-SSL to the internet.
3. **Start the control plane.** Run `tenvik-networkd serve`. Put TLS in front of it if it is not loopback-only. The WireGuard sync loop reconciles the server peer list every 15 seconds, and immediately after enrollment/revocation.
4. **Create a one-time token.** Admin API (returns the raw token once):

   ```bash
   curl -fsS -X POST "https://network.example.com/v1/admin/tenants/$TENANT/site-vpn/enrollments" \
     -H "Authorization: Bearer $TENVIK_NETWORK_ADMIN_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"siteId":"'"$SITE"'","name":"site-a gateway","routerIds":["'"$ROUTER"'"],"expiresInMinutes":15}'
   ```

   Or use the CLI:

   ```bash
   tenvik-networkd create-enrollment -tenant "$TENANT" -site "$SITE" \
     -router "$ROUTER" -name "site-a gateway" -ttl 15m
   ```

   Keep the token in a root/owner-only temporary file on the gateway and delete it after enrollment.
5. **Enroll the site gateway.** On the gateway host:

   ```bash
   tenvik-site-gateway enroll \
     -control-url https://network.example.com \
     -token-file /run/tenvik/enroll.token \
     -gateway-name "site-a gateway" \
     -state-dir /var/lib/tenvik/site-gateway \
     -interface wg0
   ```

   This writes `wg0.conf` and `state.json` with owner-only permissions. The units in `deploy/systemd/` bring up `wg0` through `tenvik-site-gateway-wg.service` before `tenvik-site-gateway.service` starts, also after a reboot (`systemctl enable --now tenvik-site-gateway-wg tenvik-site-gateway`). For a manual run, bring the interface up with `wg-quick up /var/lib/tenvik/site-gateway/wg0.conf` (or rerun enrollment with `-apply`) and then run `tenvik-site-gateway run`. The relay binds only on the assigned overlay address.
6. **Run the read-only worker.** On the server, with `ROUTEROS_API_TLS=true` and `ROUTEROS_API_CA` pointing at the router CA:

   ```bash
   tenvik-networkd worker -once    # one validation tick
   tenvik-networkd worker          # loop every TENVIK_NETWORK_PROBE_INTERVAL
   ```

   Each probe records a `router_health` row and updates the router's health state. Connector-bound routers are skipped and never contacted.
7. **Revoke.** Use the admin API `POST /v1/admin/tenants/{tenantId}/site-vpn/peers/{peerId}/revoke` or `tenvik-networkd revoke-peer -tenant ... -peer ...`. Revocation hides the peer from probes immediately in the database; run `tenvik-networkd wireguard-sync` or keep the service running so the WireGuard config drops the peer. The next worker tick skips the revoked route.

For the lab, use a dedicated RouterOS user with read-only permissions (for example policy `read,api` plus `test` only if required by that RouterOS version), bound to the gateway/VPN management path. Do not use an admin user. Keep the lab router off until the VPN host, gateway, CA and firewall path are ready, and do not run `TENVIK_WIREGUARD_APPLY=true` until a maintenance window is agreed.

## Tests run locally

From `services/network`:

```bash
go test ./...
go vet ./...
```

Unit tests cover the `enc:v1` format against a TypeScript-generated vector, WireGuard config rendering and apply command order with a fake runner, the RouterOS client against a fake API server (including refused login and legacy challenge), the worker's fixed reads and connector-bound skip, gateway enrollment/config/state validation against a local HTTP test server, the relay forwarding/rejection behavior, and HTTP API auth/error handling. They do not contact a real router, a real WireGuard interface or a real PostgreSQL server. The migration and RLS should also be verified against a disposable Postgres before a live rollout.

## Not in this milestone

- No RouterOS writes or write-capable Go client.
- No changes to Windows connector clients, connector routes or existing connector data.
- No console UI changes for VPN enrollment.
- No merge, deploy or live lab-router change.
