-- 0068_site_vpn_readonly_milestone
--
-- First read-only Go/VPN milestone.
--
-- The Go network service enrolls one site gateway at a time with a one-time
-- token. Each enrolled gateway gets a unique overlay address. Each router on
-- that gateway gets a unique relay port. The gateway dials out to the cloud
-- WireGuard endpoint, and its relay can only connect to the router management
-- address recorded here.
--
-- Existing connector tables and routes are not changed. A router that is bound
-- to an existing connector is refused by the Go service so the connector path
-- stays authoritative until an operator explicitly moves the router.
--
-- This migration is additive and safe to run more than once.

-- Composite tenant/site key for the new foreign keys. Existing site rows are
-- already unique by primary key, so this cannot fail on valid data.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sites_tenant_id_id_key'
      AND conrelid = 'public.sites'::regclass
  ) THEN
    ALTER TABLE public.sites
      ADD CONSTRAINT sites_tenant_id_id_key UNIQUE (tenant_id, id);
  END IF;
END $$;

-- Overlay addresses are allocated by ordinal across all tenants, so two sites
-- in different tenants cannot receive the same address. The sequence is only
-- an allocator counter; it does not expose tenant data.
CREATE SEQUENCE IF NOT EXISTS public.site_vpn_overlay_seq AS bigint
  START WITH 2 INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS public.site_vpn_enrollment_tokens (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  site_id       uuid NOT NULL,
  name          text NOT NULL,
  token_hash    text NOT NULL,
  token_prefix  text NOT NULL,
  router_ids    jsonb NOT NULL DEFAULT '[]'::jsonb,
  expires_at    timestamptz(6) NOT NULL,
  consumed_at   timestamptz(6),
  revoked_at    timestamptz(6),
  created_at    timestamptz(6) NOT NULL DEFAULT now(),
  updated_at    timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT site_vpn_enrollment_tokens_name_check
    CHECK (char_length(name) BETWEEN 1 AND 128),
  CONSTRAINT site_vpn_enrollment_tokens_router_ids_check
    CHECK (jsonb_typeof(router_ids) = 'array' AND jsonb_array_length(router_ids) > 0),
  CONSTRAINT site_vpn_enrollment_tokens_token_hash_key UNIQUE (token_hash),
  CONSTRAINT site_vpn_enrollment_tokens_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants (id) ON DELETE CASCADE,
  CONSTRAINT site_vpn_enrollment_tokens_tenant_site_fkey
    FOREIGN KEY (tenant_id, site_id)
    REFERENCES public.sites (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS site_vpn_enrollment_tokens_tenant_site_idx
  ON public.site_vpn_enrollment_tokens (tenant_id, site_id, expires_at);
CREATE INDEX IF NOT EXISTS site_vpn_enrollment_tokens_expires_idx
  ON public.site_vpn_enrollment_tokens (expires_at);

CREATE TABLE IF NOT EXISTS public.site_vpn_peers (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                  uuid NOT NULL,
  site_id                    uuid NOT NULL,
  name                       text NOT NULL,
  public_key                 text NOT NULL,
  preshared_key_ciphertext   text NOT NULL,
  overlay_ip                 text NOT NULL,
  status                     text NOT NULL DEFAULT 'active',
  enrolled_at                timestamptz(6) NOT NULL DEFAULT now(),
  revoked_at                 timestamptz(6),
  created_at                 timestamptz(6) NOT NULL DEFAULT now(),
  updated_at                 timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT site_vpn_peers_name_check
    CHECK (char_length(name) BETWEEN 1 AND 128),
  CONSTRAINT site_vpn_peers_status_check
    CHECK (status IN ('active', 'revoked')),
  CONSTRAINT site_vpn_peers_public_key_format_check
    CHECK (public_key ~ '^[A-Za-z0-9+/]{43}=$'),
  CONSTRAINT site_vpn_peers_overlay_ip_format_check
    CHECK (overlay_ip ~ '^[0-9]{1,3}(\.[0-9]{1,3}){3}$'),
  CONSTRAINT site_vpn_peers_public_key_key UNIQUE (public_key),
  CONSTRAINT site_vpn_peers_overlay_ip_key UNIQUE (overlay_ip),
  CONSTRAINT site_vpn_peers_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT site_vpn_peers_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants (id) ON DELETE CASCADE,
  CONSTRAINT site_vpn_peers_tenant_site_fkey
    FOREIGN KEY (tenant_id, site_id)
    REFERENCES public.sites (tenant_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS site_vpn_peers_one_active_per_site_idx
  ON public.site_vpn_peers (site_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS site_vpn_peers_tenant_status_idx
  ON public.site_vpn_peers (tenant_id, status);
CREATE INDEX IF NOT EXISTS site_vpn_peers_tenant_site_idx
  ON public.site_vpn_peers (tenant_id, site_id);
CREATE INDEX IF NOT EXISTS site_vpn_peers_site_status_idx
  ON public.site_vpn_peers (site_id, status);

CREATE TABLE IF NOT EXISTS public.site_vpn_router_routes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  site_id       uuid NOT NULL,
  peer_id       uuid NOT NULL,
  nas_device_id uuid NOT NULL,
  overlay_port  integer NOT NULL,
  status        text NOT NULL DEFAULT 'active',
  created_at    timestamptz(6) NOT NULL DEFAULT now(),
  updated_at    timestamptz(6) NOT NULL DEFAULT now(),
  revoked_at    timestamptz(6),
  CONSTRAINT site_vpn_router_routes_port_check
    CHECK (overlay_port BETWEEN 20000 AND 29999),
  CONSTRAINT site_vpn_router_routes_status_check
    CHECK (status IN ('active', 'revoked')),
  CONSTRAINT site_vpn_router_routes_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT site_vpn_router_routes_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants (id) ON DELETE CASCADE,
  CONSTRAINT site_vpn_router_routes_tenant_site_fkey
    FOREIGN KEY (tenant_id, site_id)
    REFERENCES public.sites (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT site_vpn_router_routes_tenant_peer_fkey
    FOREIGN KEY (tenant_id, peer_id)
    REFERENCES public.site_vpn_peers (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT site_vpn_router_routes_tenant_device_fkey
    FOREIGN KEY (tenant_id, nas_device_id)
    REFERENCES public.nas_devices (tenant_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS site_vpn_router_routes_active_port_idx
  ON public.site_vpn_router_routes (peer_id, overlay_port) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS site_vpn_router_routes_one_active_per_device_idx
  ON public.site_vpn_router_routes (nas_device_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS site_vpn_router_routes_tenant_site_idx
  ON public.site_vpn_router_routes (tenant_id, site_id);
CREATE INDEX IF NOT EXISTS site_vpn_router_routes_tenant_peer_status_idx
  ON public.site_vpn_router_routes (tenant_id, peer_id, status);
CREATE INDEX IF NOT EXISTS site_vpn_router_routes_tenant_device_status_idx
  ON public.site_vpn_router_routes (tenant_id, nas_device_id, status);

-- Tenant-scoped token lookup uses app.token_hash only to find the presented
-- token; after that the Go service sets app.tenant_id before touching any
-- tenant-owned row. The token row itself remains forced under RLS.
ALTER TABLE public.site_vpn_enrollment_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_vpn_enrollment_tokens FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS site_vpn_enrollment_tokens_select ON public.site_vpn_enrollment_tokens;
CREATE POLICY site_vpn_enrollment_tokens_select
  ON public.site_vpn_enrollment_tokens FOR SELECT TO app_user
  USING (
    token_hash = nullif(current_setting('app.token_hash', true), '')
    OR tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  );
DROP POLICY IF EXISTS site_vpn_enrollment_tokens_insert ON public.site_vpn_enrollment_tokens;
CREATE POLICY site_vpn_enrollment_tokens_insert
  ON public.site_vpn_enrollment_tokens FOR INSERT TO app_user
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
DROP POLICY IF EXISTS site_vpn_enrollment_tokens_update ON public.site_vpn_enrollment_tokens;
CREATE POLICY site_vpn_enrollment_tokens_update
  ON public.site_vpn_enrollment_tokens FOR UPDATE TO app_user
  USING (
    token_hash = nullif(current_setting('app.token_hash', true), '')
    OR tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  )
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE public.site_vpn_peers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_vpn_peers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS site_vpn_peers_tenant_isolation ON public.site_vpn_peers;
CREATE POLICY site_vpn_peers_tenant_isolation
  ON public.site_vpn_peers FOR ALL TO app_user
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE public.site_vpn_router_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_vpn_router_routes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS site_vpn_router_routes_tenant_isolation ON public.site_vpn_router_routes;
CREATE POLICY site_vpn_router_routes_tenant_isolation
  ON public.site_vpn_router_routes FOR ALL TO app_user
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON public.site_vpn_enrollment_tokens TO app_user;
GRANT SELECT, INSERT, UPDATE ON public.site_vpn_peers TO app_user;
GRANT SELECT, INSERT, UPDATE ON public.site_vpn_router_routes TO app_user;
GRANT USAGE, SELECT ON SEQUENCE public.site_vpn_overlay_seq TO app_user;
