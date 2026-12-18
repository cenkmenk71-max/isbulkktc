-- Normal employer-owned listing workflow requires both verified company
-- status and a confirmed Auth email. The platform-admin manual path remains
-- separate and deliberately does not inherit this requirement.

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.submit_job_for_review(uuid)'::pg_catalog.regprocedure
  );

  v_old := $old$
  if not exists (
    select 1 from public.companies as c
    where c.id = v_job.company_id
      and c.verification_status = 'verified'
  ) then
    raise exception 'The company must be verified before job review.'
      using errcode = '42501';
  end if;
$old$;

  v_new := $new$
  if not exists (
    select 1 from public.companies as c
    where c.id = v_job.company_id
      and c.verification_status = 'verified'
  ) then
    raise exception 'The company must be verified before job review.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from auth.users as employer_user
    where employer_user.id = v_actor
      and employer_user.email_confirmed_at is not null
  ) then
    raise exception 'A verified employer email address is required before submitting a job for review.'
      using errcode = '42501';
  end if;
$new$;

  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected company verification guard was not found in submit_job_for_review.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.publish_approved_job(uuid)'::pg_catalog.regprocedure
  );

  v_old := $old$
  if not found or v_company.verification_status <> 'verified' then
    raise exception 'The company must be verified to publish a job.'
      using errcode = '42501';
  end if;
$old$;

  v_new := $new$
  if not found or v_company.verification_status <> 'verified' then
    raise exception 'The company must be verified to publish a job.'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from auth.users as employer_user
    where employer_user.id = v_actor
      and employer_user.email_confirmed_at is not null
  ) then
    raise exception 'A verified employer email address is required before publishing a job.'
      using errcode = '42501';
  end if;
$new$;

  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Expected company verification guard was not found in publish_approved_job.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;
$migration$;
