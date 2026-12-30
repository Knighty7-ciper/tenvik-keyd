-- 0069_agent_write_jobs
--
-- Queue for allowlisted RouterOS account writes that must run on the LAN
-- agent at a site. Passwords are stored encrypted and only decrypted when the
-- collector poll hands a claimed job to the agent over HTTPS.
--
-- Additive and safe to run more than once.

CREATE TABLE IF NOT EXISTS public.agent_jobs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  site_id         uuid NOT NULL,
  router_id       uuid NOT NULL,
  subscription_id uuid,
  kind            text NOT NULL,
  status          text NOT NULL DEFAULT 'pending',
  request         jsonb NOT NULL,
  result          jsonb,
  error           text,
  created_at      timestamptz(6) NOT NULL DEFAULT now(),
  started_at      timestamptz(6),
  finished_at     timestamptz(6),
  updated_at      timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT agent_jobs_kind_check
    CHECK (kind IN ('account_apply', 'account_disable', 'account_remove')),
  CONSTRAINT agent_jobs_status_check
    CHECK (status IN ('pending', 'running', 'succeeded', 'failed'))
);

CREATE INDEX IF NOT EXISTS agent_jobs_tenant_site_status_idx
  ON public.agent_jobs (tenant_id, site_id, status, created_at);
CREATE INDEX IF NOT EXISTS agent_jobs_tenant_status_idx
  ON public.agent_jobs (tenant_id, status, created_at);

ALTER TABLE public.agent_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_jobs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON public.agent_jobs;
CREATE POLICY tenant_isolation ON public.agent_jobs
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_jobs TO app_user;
