# Site VPN lab setup plan (read-only first test)

Status: plan and guide. No VPN host and no live router have been touched yet.

Scope of the first test: one lab router, read-only probe only. No RouterOS
writes. No connector removal. Existing connector-bound routers stay
authoritative and are skipped by the Go service.

## Where we are

- Go service and migration `0068_site_vpn_readonly_milestone` are in
  `services/network` and the branch `feat/go-vpn-readonly-milestone-2026-12`.
- Migration `0068` is applied on the Tenvik Supabase database
  `hsumpiehjghaiotmqgcm` (ledger checksum matches the file; RLS and grants
  verified as `app_user`).
- CI is green on the branch, including a fresh-database migration and RLS run.
- Not done yet: WireGuard host, site gateway host, MikroTik lab router
  configuration and the first live probe.

## Topology

```text
Tenvik cloud (Vercel)            Cloud VPN host (always on, Linux)
  Next.js app, Supabase DB  <--  tenvik-networkd serve + worker
                                     |  UDP 51820 WireGuard
                                     |  overlay 100.64.0.0/16 (server: 100.64.0.1)
                                     |
                              ISP site gateway (small Linux box, outbound only)
                                     |  wg0 overlay address, e.g. 100.64.0.2
                                     |  relay ports 20000..29999 on overlay only
                                     |
                              Lab router: MikroTik hAP lite RB941-2nD
                              RouterOS 6.47.9, management 192.168.50.1
                              API-SSL 8729, read-only account
```

The cloud VPN host is a long-running Linux service, not a Vercel function.
The gateway box dials out to the cloud; no inbound port is opened at the ISP
site. RouterOS API/API-SSL is never exposed to the internet.

## Step 1 — Build the binaries (cloud host)

Go 1.24 is required.

```bash
cd services/network
go build -o /usr/local/bin/tenvik-networkd ./cmd/tenvik-networkd
go build -o /usr/local/bin/tenvik-site-gateway ./cmd/tenvik-site-gateway
```

The install script does the build and installs the systemd units for one role:

```bash
sudo services/network/deploy/install.sh cloud    # cloud VPN host: tenvik-networkd serve + worker
sudo services/network/deploy/install.sh gateway  # ISP site gateway: tenvik-site-gateway run
```

Unit files are in `services/network/deploy/systemd/`. On the cloud host the
script creates `/etc/tenvik/networkd/networkd.env` from
`services/network/deploy/networkd.env.example` (without overwriting an
existing file) and enables nothing until you edit it. Both the serve and the
worker units read `ROUTEROS_API_TLS` and `ROUTEROS_API_CA` from that same
environment file.

Install `wireguard-tools` (`wg`, `wg-quick`) and `iproute2` on both hosts.

## Step 2 — Prepare the cloud VPN host

1. Choose a host with a fixed public address and open **UDP only** on
   `TENVIK_WIREGUARD_LISTEN_PORT` (default `51820`). Do not open relay ports
   `20000..29999` or the RouterOS ports.
2. Create the server WireGuard key pair:

   ```bash
   umask 077
   wg genkey > /etc/tenvik/networkd/wireguard.key
   wg pubkey < /etc/tenvik/networkd/wireguard.key
   ```

3. Keep the WireGuard apply switch off until the maintenance window:
   `TENVIK_WIREGUARD_APPLY=false`. The service still writes
   `TENVIK_WIREGUARD_CONFIG_PATH` (mode `0600`). Start `tenvik-networkd` and
   `tenvik-networkd-worker` with
   `systemctl enable --now tenvik-networkd tenvik-networkd-worker` once the
   environment file is filled in.
4. Use the **same `APP_ENCRYPTION_KEY`** as the Next.js app. The worker needs
   it to decrypt the per-router credentials stored in `nas_devices`.
5. Use a database login that can `SET ROLE app_user` (the same runtime role
   the Next.js app uses). The Go store switches every tenant transaction to
   `app_user` and sets transaction-local `app.tenant_id` / `app.token_hash`.

Example environment file (`/etc/tenvik/networkd/networkd.env`, mode `0600`):

```bash
TENVIK_NETWORK_DATABASE_URL=postgresql://<runtime-login>:<password>@<host>:5432/postgres
APP_ENCRYPTION_KEY=<same 64-hex key as the Next.js app>
TENVIK_NETWORK_ADMIN_TOKEN=<at least 32 random characters>
TENVIK_WIREGUARD_ENDPOINT=vpn.example.net:51820
TENVIK_WIREGUARD_PRIVATE_KEY_FILE=/etc/tenvik/networkd/wireguard.key
TENVIK_WIREGUARD_CONFIG_PATH=/etc/wireguard/wg0.conf
TENVIK_WIREGUARD_INTERFACE=wg0
TENVIK_VPN_OVERLAY_CIDR=100.64.0.0/16
TENVIK_WIREGUARD_SERVER_ADDRESS=100.64.0.1
TENVIK_WIREGUARD_LISTEN_PORT=51820
TENVIK_WIREGUARD_APPLY=false
TENVIK_NETWORK_PROBE_INTERVAL=5m

# RouterOS read-only probe transport
ROUTEROS_API_TLS=true
ROUTEROS_API_CA=/etc/tenvik/networkd/routeros-ca.pem
```

Start the control plane behind TLS or on loopback. The server refuses
plaintext HTTP on a non-loopback address unless
`TENVIK_NETWORK_ALLOW_INSECURE_HTTP=true` or TLS cert/key are set.

## Step 3 — Prepare the lab router (owner / ISP administrator)

Lab router: MikroTik hAP lite RB941-2nD, RouterOS 6.47.9, management
`192.168.50.1`. Do the router-side steps in a local maintenance window.

1. Create a dedicated read-only group and user. Do not use an admin account.

   ```routeros
   /user group add name=tenvik-readonly policy=read,api,test
   /user add name=tenvik-probe group=tenvik-readonly password="<strong-password>"
   ```

   If this RouterOS build refuses login with `test`, use `policy=read,api`
   only. The probe needs only the two fixed reads.

2. Enable API-SSL with a certificate and restrict the source address to the
   gateway LAN address:

   ```routeros
   /certificate add name=tenvik-api common-name=192.168.50.1 days-valid=365 key-usage=tls-server
   /certificate sign tenvik-api
   /ip service set api-ssl address=192.168.50.0/24 certificate=tenvik-api disabled=no
   /ip service set api disabled=yes
   /ip service set www disabled=yes
   ```

   Adjust `address=` to the single gateway LAN address when it is fixed.

3. Export the router certificate (public part only) and copy it to the cloud
   host as `/etc/tenvik/networkd/routeros-ca.pem` (mode `0644`, PEM). The
   worker requires `ROUTEROS_API_CA` when `ROUTEROS_API_TLS=true`. Plaintext
   API is refused unless `ROUTEROS_API_ALLOW_PLAINTEXT=true` is set on
   purpose for an isolated lab.

4. In the Tenvik app, create the site and the router (`nas_devices`) record
   with address `192.168.50.1` and API port `8729`, and save the probe
   credentials there so they are encrypted with `APP_ENCRYPTION_KEY`. Keep
   the password out of chat and out of the gateway host. The Go gateway never
   receives RouterOS credentials.

   Confirm the router is **not** bound to a connector (`router_connector_bindings`).
   A connector-bound router is refused by the Go service.

## Step 4 — Enroll the site gateway (ISP network)

The gateway host needs outbound UDP to the cloud WireGuard endpoint and HTTPS
to the control-plane URL. It stores no RouterOS credentials.

1. Create a one-time token on the cloud host (shown once):

   ```bash
   tenvik-networkd create-enrollment \
     -tenant <TENANT_UUID> -site <SITE_UUID> \
     -router <NAS_DEVICE_UUID> \
     -name "site-a gateway" -ttl 15m > /root/enroll.json
   ```

   Or use the admin API `POST /v1/admin/tenants/{tenantId}/site-vpn/enrollments`
   with the bearer token from `TENVIK_NETWORK_ADMIN_TOKEN`.

2. Move only the token value to a root/owner-only file on the gateway, e.g.
   `/run/tenvik/enroll.token` (mode `0600`), then delete the file after
   enrollment. Never pass the token as a command-line argument.

3. On the gateway:

   ```bash
   tenvik-site-gateway enroll \
     -control-url https://network.example.net \
     -token-file /run/tenvik/enroll.token \
     -gateway-name "site-a gateway" \
     -state-dir /var/lib/tenvik/site-gateway \
     -interface wg0
   ```

   This writes `wg0.conf` and `state.json` with owner-only permissions.
   Start the WireGuard interface and the relay now and at every boot:

   ```bash
   systemctl enable --now tenvik-site-gateway-wg tenvik-site-gateway
   ```

   `tenvik-site-gateway-wg.service` is a one-shot unit that runs
   `wg-quick up /var/lib/tenvik/site-gateway/wg0.conf` when `wg0` is not
   already up. `tenvik-site-gateway.service` has `Requires=` and `After=` on
   it, so the interface comes up before the relay starts after a reboot.
   The unit skips itself while `wg0.conf` does not exist (before enrollment)
   and fails without starting the relay if `wg0` cannot be brought up.

   For a manual start without systemd, bring the interface up with
   `wg-quick up /var/lib/tenvik/site-gateway/wg0.conf` and then run
   `tenvik-site-gateway run -state-dir /var/lib/tenvik/site-gateway`.

   The relay binds only on the gateway overlay address and accepts only the
   VPN server overlay IP (`100.64.0.1`).

## Step 5 — First read-only probe

1. On the cloud host, keep `TENVIK_WIREGUARD_APPLY=false` until the interface
   exists and the maintenance window is agreed. Run `tenvik-networkd serve`
   to keep the peer list in sync; enable `TENVIK_WIREGUARD_APPLY=true` only
   in the window.
2. Run one probe tick:

   ```bash
   tenvik-networkd worker -once
   ```

   The worker skips connector-bound routers, connects through the relay to
   `192.168.50.1:8729` over WireGuard, runs only
   `/system/resource/print` and `/system/identity/print`, then records one
   `router_health` row and updates the router health state.
3. Check the result:

   - `router_health` gained a healthy row for the lab router.
   - The router shows only the read-only API-SSL login from the gateway path.
   - No RouterOS write command exists in the Go client.
   - With the gateway stopped, the probe fails cleanly and does not fall back
     to a connector or open port.

## Step 6 — Revoke and roll back

- Revoke the lab peer:

  ```bash
  tenvik-networkd revoke-peer -tenant <TENANT_UUID> -peer <PEER_UUID>
  tenvik-networkd wireguard-sync
  ```

  The peer is hidden from probes immediately in the database; the WireGuard
  config drops it on sync or on the next service loop.
- Rollback of the host side: `systemctl disable --now tenvik-site-gateway tenvik-site-gateway-wg`
  (the WireGuard unit brings `wg0` down on stop), stop `tenvik-networkd`,
  delete the temporary token file.
- The migration is additive. Do not drop the three `site_vpn_*` tables as a
  rollback step; keep them until a later cleanup decision.

## What is needed before the live lab test

1. Cloud VPN host: provider, OS, SSH access or owner-run commands, public
   DNS name for the control plane.
2. ISP site gateway host: hardware/OS and LAN address that can reach
   `192.168.50.1:8729`.
3. Lab router: router-side configuration applied by the owner or ISP
   administrator, the exported API-SSL certificate, and the read-only account
   saved in the app (never in chat).
4. A maintenance window before `TENVIK_WIREGUARD_APPLY=true`.
