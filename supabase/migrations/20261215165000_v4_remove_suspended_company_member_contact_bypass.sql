begin;

-- This legacy permissive policy checked only company_members.status through
-- is_active_company_member(). It did not check profiles.status, so a suspended
-- user whose membership row remained active could still read their company's
-- private phone, public e-mail and street address from the Data API.
--
-- The replacement policies already present on companies require an active
-- profile for verified-company reads, active company-member reads and admin
-- reads. Remove the older OR policy so it cannot bypass those account checks.
drop policy if exists companies_read_member_or_admin on public.companies;

commit;
