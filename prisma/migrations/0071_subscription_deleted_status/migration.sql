-- 0071_subscription_deleted_status
--
-- Deleting a subscriber keeps the row, the invoices and the billing history by
-- marking the subscription `deleted` and releasing its login name. The status
-- CHECK constraint predates that state and only allowed active, grace, pending,
-- suspended, expired and cancelled, so every delete was rejected by Postgres
-- and surfaced as a 500 with the subscriber left in service.
--
-- Widen the vocabulary to include `deleted`. Additive and safe to run more than
-- once.

ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_status_check;
ALTER TABLE public.subscriptions ADD CONSTRAINT subscriptions_status_check
  CHECK (status IN ('active', 'grace', 'pending', 'suspended', 'expired', 'cancelled', 'deleted'));
