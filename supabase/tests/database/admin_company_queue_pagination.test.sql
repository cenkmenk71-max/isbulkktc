begin;

select plan(14);

insert into auth.users (id, email, raw_user_meta_data)
values
  ('84000000-0000-4000-8000-000000000001', 'company-queue-admin@example.test', '{"display_name":"Queue Admin"}'),
  ('84000000-0000-4000-8000-000000000002', 'company-queue-aal1@example.test', '{"display_name":"Queue AAL1 Admin"}'),
  ('84000000-0000-4000-8000-000000000003', 'company-queue-member@example.test', '{"display_name":"Queue Member"}');

insert into public.user_roles (user_id, role)
values
  ('84000000-0000-4000-8000-000000000001', 'platform_admin'),
  ('84000000-0000-4000-8000-000000000002', 'platform_admin');

insert into public.companies (id, name, slug, verification_status)
select
  ('85000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  'Queue Company ' || lpad(n::text, 2, '0'),
  'queue-company-' || n::text,
  case when n = 27 then 'rejected'::public.company_verification_status
       else 'verified'::public.company_verification_status end
from generate_series(1, 27) as n;

insert into public.companies (id, name, slug, verification_status)
values
  ('85000000-0000-4000-8000-000000000028', 'Queue Suspended Company', 'queue-suspended-company', 'suspended'),
  ('85000000-0000-4000-8000-000000000029', 'Queue Ownerless Company', 'queue-ownerless-company', 'pending');

insert into public.company_members (company_id, user_id, membership_role, status)
select
  ('85000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  '84000000-0000-4000-8000-000000000003',
  'owner',
  'active'
from generate_series(1, 28) as n;

select ok(
  not has_function_privilege(
    'anon',
    'public.admin_list_company_records_page(text, text, integer, integer)',
    'EXECUTE'
  ),
  'anonymous callers cannot execute the private company queue'
);

select ok(
  has_function_privilege(
    'authenticated',
    'public.admin_list_company_records_page(text, text, integer, integer)',
    'EXECUTE'
  ),
  'authenticated callers reach the internally guarded company queue'
);

set local role authenticated;
set local "request.jwt.claims" =
  '{"sub":"84000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}';

select throws_ok(
  $$select public.admin_list_company_records_page(null, 'all', 25, 0)$$,
  '42501',
  null,
  'an AAL1 platform administrator cannot inspect the paginated company queue'
);

set local "request.jwt.claims" =
  '{"sub":"84000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal2"}';

select throws_ok(
  $$select public.admin_list_company_records_page(null, 'all', 25, 0)$$,
  '42501',
  null,
  'an AAL2 non-admin cannot inspect the company queue'
);

set local "request.jwt.claims" =
  '{"sub":"84000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}';

select is(
  (public.admin_list_company_records_page(null, 'all', 25, 0)->>'totalCount')::integer,
  27,
  'the result includes all eligible owned companies, not just the first 25'
);

select is(
  pg_catalog.jsonb_array_length(
    public.admin_list_company_records_page(null, 'all', 25, 0)->'items'
  ),
  25,
  'the first company page is bounded to 25 rows'
);

select is(
  pg_catalog.jsonb_array_length(
    public.admin_list_company_records_page(null, 'all', 25, 25)->'items'
  ),
  2,
  'the second company page contains the remaining two records'
);

select is(
  (public.admin_list_company_records_page('Queue Company 27', 'all', 25, 0)->>'totalCount')::integer,
  1,
  'the company search matches a company name'
);

select is(
  public.admin_list_company_records_page('Queue Company 27', 'all', 25, 0)->'items'->0->>'slug',
  'queue-company-27',
  'the search result contains the matching company record'
);

select is(
  (public.admin_list_company_records_page(null, 'rejected', 25, 0)->>'totalCount')::integer,
  1,
  'the verification status filter returns rejected companies only'
);

select is(
  (public.admin_list_company_records_page(null, 'verified', 25, 0)->>'totalCount')::integer,
  26,
  'the verification status filter returns verified companies only'
);

select throws_ok(
  $$select public.admin_list_company_records_page(null, 'suspended', 25, 0)$$,
  '22023',
  null,
  'unsupported status filters are rejected'
);

select throws_ok(
  $$select public.admin_list_company_records_page(null, 'all', 101, 0)$$,
  '22023',
  null,
  'page sizes above 100 are rejected'
);

select throws_ok(
  $$select public.admin_list_company_records_page(null, 'all', 25, -1)$$,
  '22023',
  null,
  'negative offsets are rejected'
);

reset role;
select * from finish();
rollback;
