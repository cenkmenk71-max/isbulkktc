begin;

-- Keep the FK from payment confirmations to auth.users index-backed for
-- ON DELETE SET NULL, joins, and retention maintenance.
create index if not exists payment_confirmations_transfer_submitted_by_idx
  on public.payment_confirmations (transfer_submitted_by);

commit;
