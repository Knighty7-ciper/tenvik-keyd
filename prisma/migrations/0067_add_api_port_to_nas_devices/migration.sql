-- 0067_add_api_port_to_nas_devices
--
-- Store the RouterOS API port on the router record, so the platform
-- connects on the port the router actually answers on and the Manage
-- routers table can show it instead of the CoA port.

ALTER TABLE nas_devices
  ADD COLUMN IF NOT EXISTS api_port INTEGER NOT NULL DEFAULT 8728;
