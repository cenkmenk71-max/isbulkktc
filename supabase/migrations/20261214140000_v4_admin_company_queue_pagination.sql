begin;

-- A single, bounded admin query powers company verification and deletion lists.
-- The result carries its total count even when the requested page is empty,
-- so pagination cannot confuse an out-of-range page with an empty catalogue.
create or replace function public.admin_list_company_records_page(
  _search text default null,
  _status text default 'all',
  _limit integer default 25,
  _offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := left(btrim(coalesce(_search, '')), 80);
  v_status text := coalesce(nullif(_status, ''), 'all');
  v_total bigint := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if not public.has_platform_role('platform_admin') then
    raise exception 'An active, MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;

  if v_status not in ('all', 'pending', 'rejected', 'verified')
     or _limit is null or _limit < 1 or _limit > 100
     or _offset is null or _offset < 0 then
    raise exception 'The company queue page or filter is invalid.'
      using errcode = '22023';
  end if;

  select count(*)::bigint
  into v_total
  from public.companies as company
  where company.verification_status::text in ('pending', 'rejected', 'verified')
    and (v_status = 'all' or company.verification_status::text = v_status)
    and exists (
      select 1
      from public.company_members as member
      where member.company_id = company.id
        and member.membership_role = 'owner'
        and member.status = 'active'
    )
    and (
      v_search = ''
      or pg_catalog.position(
        pg_catalog.lower(v_search)
        in pg_catalog.lower(pg_catalog.concat_ws(
          ' ',
          company.name,
          company.slug,
          company.website,
          company.phone,
          company.public_email,
          company.address,
          company.municipality
        ))
      ) > 0
    );

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.to_jsonb(page_rows)
      order by page_rows.created_at asc, page_rows.id asc
    ),
    '[]'::jsonb
  )
  into v_items
  from (
    select
      company.id,
      company.name,
      company.slug,
      company.verification_status,
      company.website,
      company.phone,
      company.public_email,
      company.address,
      company.municipality,
      company.created_at
    from public.companies as company
    where company.verification_status::text in ('pending', 'rejected', 'verified')
      and (v_status = 'all' or company.verification_status::text = v_status)
      and exists (
        select 1
        from public.company_members as member
        where member.company_id = company.id
          and member.membership_role = 'owner'
          and member.status = 'active'
      )
      and (
        v_search = ''
        or pg_catalog.position(
          pg_catalog.lower(v_search)
          in pg_catalog.lower(pg_catalog.concat_ws(
            ' ',
            company.name,
            company.slug,
            company.website,
            company.phone,
            company.public_email,
            company.address,
            company.municipality
          ))
        ) > 0
      )
    order by company.created_at asc, company.id asc
    limit _limit
    offset _offset
  ) as page_rows;

  return pg_catalog.jsonb_build_object(
    'totalCount', v_total,
    'items', v_items
  );
end;
$$;

revoke all on function public.admin_list_company_records_page(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.admin_list_company_records_page(text, text, integer, integer)
  to authenticated;

commit;
