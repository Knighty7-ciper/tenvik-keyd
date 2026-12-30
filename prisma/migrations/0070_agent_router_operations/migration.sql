-- 0070_agent_router_operations
--
-- Allow the LAN-agent job queue to carry fixed, allowlisted router
-- operations (hotspot setup/portal/live and RADIUS wiring) in addition to
-- subscriber account writes. Additive and safe to run more than once.

ALTER TABLE public.agent_jobs DROP CONSTRAINT IF EXISTS agent_jobs_kind_check;
ALTER TABLE public.agent_jobs ADD CONSTRAINT agent_jobs_kind_check
  CHECK (kind IN ('account_apply', 'account_disable', 'account_remove', 'router_operation'));
