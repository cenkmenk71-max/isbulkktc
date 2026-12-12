-- Remove a stale legacy overload left behind by production schema drift.
--
-- The supported API consists of the two-argument wrapper and the four-argument
-- implementation (whose final resume_id argument is optional). Keeping the
-- legacy three-argument function alongside the four-argument function makes
-- PostgREST's named-argument RPC resolution ambiguous (PGRST203).
-- Dropping only this obsolete signature preserves the supported call shapes.
begin;

drop function if exists public.apply_to_job(uuid, text, boolean);

notify pgrst, 'reload schema';

commit;
