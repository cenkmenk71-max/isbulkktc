begin;

-- Source adverts do not always declare employment type or workplace mode.
-- Keep "unspecified" explicit instead of silently turning unknown values into
-- full-time / on-site listings.
alter table public.jobs
  drop constraint if exists jobs_job_type_check,
  add constraint jobs_job_type_check
    check (job_type in (
      'full_time', 'part_time', 'contract', 'temporary',
      'internship', 'freelance', 'unspecified'
    ));

alter table public.jobs
  drop constraint if exists jobs_workplace_mode_check,
  add constraint jobs_workplace_mode_check
    check (workplace_mode in ('on_site', 'hybrid', 'remote', 'unspecified'));

-- Keep source-site scraped logos isolated from independently verified
-- platform-company logos. Only reviewed local assets and exact official asset
-- URLs are accepted in this field.
alter table public.companies
  add column if not exists verified_logo_url text;

alter table public.companies
  drop constraint if exists companies_verified_logo_url_check;

alter table public.companies
  add constraint companies_verified_logo_url_check
  check (
    verified_logo_url is null
    or verified_logo_url ~ '^/logos/[a-z0-9-]+[.]svg$'
    or verified_logo_url in (
      'https://www.taskinhomes.com/images/logo.png',
      'https://www.akfinansbank.com.tr/img/logo-dark.png'
    )
  );

comment on column public.companies.verified_logo_url is
  'Admin-reviewed logo for platform company listings; never populated from source-site scraped logo_url.';

commit;
