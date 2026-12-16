begin;

alter table public.oauth_callback_receipts
  drop constraint if exists oauth_callback_receipts_state_check;

alter table public.oauth_callback_receipts
  add constraint oauth_callback_receipts_state_check
  check (state in ('processing', 'completed', 'failed', 'blocked'));

commit;
