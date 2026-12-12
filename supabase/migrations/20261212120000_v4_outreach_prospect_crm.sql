-- Private employer-prospect CRM for source-backed hiring signals.
-- Imported contacts are recruitment contacts, not marketing permission.
-- This migration deliberately does not insert rows into sales_leads or companies.

begin;

create table public.outreach_prospects (
  id uuid primary key default gen_random_uuid(),
  identity_key text not null unique
    check (identity_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  prospect_type text not null
    check (prospect_type in ('company', 'anonymous_employer')),
  display_name text,
  description text not null default '',
  status text not null default 'needs_review'
    check (status in ('needs_review', 'researching', 'qualified', 'contacted', 'converted', 'archived')),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint outreach_prospects_name_by_type check (
    (prospect_type = 'company' and nullif(btrim(display_name), '') is not null)
    or (prospect_type = 'anonymous_employer' and display_name is null)
  )
);

comment on table public.outreach_prospects is
  'Private CRM records for employer prospects. These are not registered companies or sales-lead consent records.';
comment on column public.outreach_prospects.status is
  'Administrative pipeline status only; it does not indicate a current/open vacancy or marketing eligibility.';

create table public.outreach_prospect_sources (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.outreach_prospects(id) on delete cascade,
  source_type text not null check (source_type in ('uploaded_pdf', 'public_post', 'official_site', 'manual_note', 'consent_evidence')),
  source_label text not null check (char_length(btrim(source_label)) between 1 and 200),
  source_file_name text,
  source_file_sha256 text,
  page_number integer,
  publisher_name text,
  source_excerpt text not null default '',
  captured_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint outreach_source_pdf_provenance check (
    (source_type <> 'uploaded_pdf')
    or (
      source_file_name is not null
      and source_file_sha256 is not null
      and char_length(source_file_sha256) = 64
      and source_file_sha256 ~ '^[0-9a-f]+$'
      and page_number is not null
      and page_number between 1 and 1000
    )
  ),
  constraint outreach_source_page_positive check (page_number is null or page_number > 0),
  unique (prospect_id, source_type, source_file_sha256, page_number),
  unique (prospect_id, id)
);

comment on table public.outreach_prospect_sources is
  'Immutable source references (including file hash and page) supporting each CRM fact.';

create table public.outreach_prospect_contacts (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.outreach_prospects(id) on delete cascade,
  source_id uuid not null,
  contact_kind text not null check (contact_kind in ('phone', 'email', 'website')),
  contact_role text not null check (contact_role in ('employer', 'intermediary', 'source')),
  contact_display_name text,
  contact_purpose text not null default 'recruitment_application'
    check (contact_purpose in ('recruitment_application', 'general_contact', 'unknown')),
  value_original text not null check (char_length(btrim(value_original)) between 3 and 320),
  normalized_value text not null check (char_length(btrim(normalized_value)) between 3 and 320),
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'verified', 'invalid', 'superseded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint outreach_contact_source_matches_prospect
    foreign key (prospect_id, source_id)
    references public.outreach_prospect_sources(prospect_id, id) on delete restrict,
  constraint outreach_contact_email_format check (
    contact_kind <> 'email'
    or value_original ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  constraint outreach_contact_phone_digits check (
    contact_kind <> 'phone'
    or char_length(regexp_replace(value_original, '[^0-9]', '', 'g')) between 7 and 15
  ),
  unique (prospect_id, contact_kind, contact_role, normalized_value),
  unique (prospect_id, id)
);

comment on column public.outreach_prospect_contacts.value_original is
  'Verbatim value as it appeared in the cited source. Never overwrite it with an external lookup.';
comment on column public.outreach_prospect_contacts.contact_role is
  'intermediary is not the employer contact; preserve that distinction in all UI and exports.';
comment on column public.outreach_prospect_contacts.contact_purpose is
  'A hiring/application contact does not establish permission for promotional messaging.';

create table public.outreach_prospect_job_needs (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.outreach_prospects(id) on delete cascade,
  source_id uuid not null,
  position_title text not null check (char_length(btrim(position_title)) between 1 and 160),
  location_text text,
  employment_type text check (employment_type in ('full_time', 'part_time', 'temporary', 'unknown')),
  description text not null default '',
  deadline_local_text text,
  status text not null default 'needs_verification'
    check (status in ('needs_verification', 'open_confirmed', 'closed', 'filled', 'unknown')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (prospect_id, source_id, position_title),
  constraint outreach_need_source_matches_prospect
    foreign key (prospect_id, source_id)
    references public.outreach_prospect_sources(prospect_id, id) on delete restrict
);

comment on table public.outreach_prospect_job_needs is
  'Source-backed hiring signals. Imported vacancies remain needs_verification until re-confirmed with the employer.';

create table public.outreach_contact_permissions (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null,
  contact_id uuid not null unique,
  channel text not null check (channel in ('email', 'phone', 'sms')),
  purpose text not null default 'marketing' check (purpose = 'marketing'),
  permission_status text not null default 'not_established'
    check (permission_status in ('not_established', 'pending_confirmation', 'confirmed', 'withdrawn')),
  evidence_source_id uuid,
  consent_text_version text,
  consent_text text,
  consent_capture_method text check (consent_capture_method in ('signed_form', 'email_reply', 'recorded_verbal', 'web_form')),
  consent_actor_id uuid references auth.users(id) on delete set null,
  consent_proof_reference text,
  consented_at timestamptz,
  withdrawn_at timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint outreach_permission_contact_matches_prospect
    foreign key (prospect_id, contact_id)
    references public.outreach_prospect_contacts(prospect_id, id) on delete cascade,
  constraint outreach_permission_evidence_matches_prospect
    foreign key (prospect_id, evidence_source_id)
    references public.outreach_prospect_sources(prospect_id, id) on delete restrict,
  constraint outreach_permission_confirmation_evidence check (
    permission_status <> 'confirmed'
    or (
      evidence_source_id is not null
      and consent_text_version is not null
      and char_length(btrim(consent_text_version)) between 1 and 64
      and consent_text is not null
      and char_length(btrim(consent_text)) between 10 and 4000
      and consent_capture_method is not null
      and consent_actor_id is not null
      and consent_proof_reference is not null
      and char_length(consent_proof_reference) = 64
      and translate(consent_proof_reference, '0123456789abcdef', '') = ''
      and consented_at is not null
    )
  ),
  constraint outreach_permission_withdrawn_timestamp check (
    permission_status <> 'withdrawn' or withdrawn_at is not null
  )
);

comment on table public.outreach_contact_permissions is
  'Channel-specific permission ledger. An imported recruitment contact starts not_established and is never campaign-eligible by itself.';

create or replace function public.validate_outreach_contact_permission_evidence()
returns trigger
language plpgsql
set search_path = ''
as $outreach_permission_guard$
declare
  evidence_source_type text;
  evidence_file_name text;
  evidence_sha256 text;
begin
  if new.permission_status = 'confirmed' then
    if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
      raise exception 'AAL2 is required to confirm marketing permission.'
        using errcode = '42501';
    end if;

    if auth.uid() is null or new.consent_actor_id is distinct from auth.uid() then
      raise exception 'The authenticated consent-capture actor must match the current user.'
        using errcode = '42501';
    end if;

    select source_row.source_type, source_row.source_file_name, source_row.source_file_sha256
      into evidence_source_type, evidence_file_name, evidence_sha256
    from public.outreach_prospect_sources as source_row
    where source_row.id = new.evidence_source_id
      and source_row.prospect_id = new.prospect_id;

    if evidence_source_type is distinct from 'consent_evidence'
       or nullif(btrim(evidence_file_name), '') is null
       or evidence_sha256 is null
       or char_length(evidence_sha256) <> 64
       or translate(evidence_sha256, '0123456789abcdef', '') <> ''
       or new.consent_proof_reference is distinct from evidence_sha256 then
      raise exception 'Confirmed marketing permission requires a separately stored, hash-identified consent evidence artifact.'
        using errcode = '23514';
    end if;

    if new.consent_text is null
       or char_length(btrim(new.consent_text)) < 10
       or new.consent_capture_method is null
       or new.consent_proof_reference is null
       or char_length(new.consent_proof_reference) <> 64
       or translate(new.consent_proof_reference, '0123456789abcdef', '') <> ''
       or new.consented_at is null then
      raise exception 'Complete affirmative consent evidence is required.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$outreach_permission_guard$;

revoke all on function public.validate_outreach_contact_permission_evidence()
  from public, anon, authenticated;

create trigger outreach_contact_permission_requires_artifact_evidence
before insert or update of permission_status, evidence_source_id, consent_text_version,
  consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at
on public.outreach_contact_permissions
for each row
execute function public.validate_outreach_contact_permission_evidence();

create index outreach_prospects_status_idx
  on public.outreach_prospects(status, created_at desc);
create index outreach_prospects_created_by_idx
  on public.outreach_prospects(created_by);
create index outreach_sources_prospect_idx
  on public.outreach_prospect_sources(prospect_id, page_number);
create index outreach_contacts_prospect_idx
  on public.outreach_prospect_contacts(prospect_id);
create index outreach_contacts_source_fk_idx
  on public.outreach_prospect_contacts(prospect_id, source_id);
create index outreach_job_needs_prospect_idx
  on public.outreach_prospect_job_needs(prospect_id, status);
create index outreach_job_needs_source_fk_idx
  on public.outreach_prospect_job_needs(prospect_id, source_id);
create index outreach_contact_permissions_actor_fk_idx
  on public.outreach_contact_permissions (consent_actor_id);
create index outreach_contact_permissions_status_idx
  on public.outreach_contact_permissions(permission_status, channel);
create index outreach_contact_permissions_contact_fk_idx
  on public.outreach_contact_permissions(prospect_id, contact_id);
create index outreach_contact_permissions_source_fk_idx
  on public.outreach_contact_permissions(prospect_id, evidence_source_id);

-- All CRM tables are private. Keep the security posture explicit in SQL
-- so both PostgreSQL and the repository's static hardening gate can verify it.
alter table public.outreach_prospects enable row level security;
alter table public.outreach_prospects force row level security;
alter table public.outreach_prospect_sources enable row level security;
alter table public.outreach_prospect_sources force row level security;
alter table public.outreach_prospect_contacts enable row level security;
alter table public.outreach_prospect_contacts force row level security;
alter table public.outreach_prospect_job_needs enable row level security;
alter table public.outreach_prospect_job_needs force row level security;
alter table public.outreach_contact_permissions enable row level security;
alter table public.outreach_contact_permissions force row level security;

revoke all on table
  public.outreach_prospects,
  public.outreach_prospect_sources,
  public.outreach_prospect_contacts,
  public.outreach_prospect_job_needs,
  public.outreach_contact_permissions
from public, anon, authenticated;

grant select, insert on table public.outreach_prospects to authenticated;
grant update (status, description, updated_at) on table public.outreach_prospects to authenticated;
grant all on table public.outreach_prospects to service_role;
create policy outreach_prospects_platform_admin_all
  on public.outreach_prospects for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_sources to authenticated;
grant all on table public.outreach_prospect_sources to service_role;
create policy outreach_prospect_sources_platform_admin_all
  on public.outreach_prospect_sources for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_contacts to authenticated;
grant update (normalized_value, verification_status, updated_at)
  on public.outreach_prospect_contacts to authenticated;
grant all on table public.outreach_prospect_contacts to service_role;
create policy outreach_prospect_contacts_platform_admin_all
  on public.outreach_prospect_contacts for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_job_needs to authenticated;
grant update (location_text, employment_type, description, deadline_local_text, status, updated_at)
  on public.outreach_prospect_job_needs to authenticated;
grant all on table public.outreach_prospect_job_needs to service_role;
create policy outreach_prospect_job_needs_platform_admin_all
  on public.outreach_prospect_job_needs for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_contact_permissions to authenticated;
grant update (permission_status, evidence_source_id, consent_text_version, consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at, withdrawn_at, notes, updated_at)
  on public.outreach_contact_permissions to authenticated;
grant all on table public.outreach_contact_permissions to service_role;
create policy outreach_contact_permissions_platform_admin_all
  on public.outreach_contact_permissions for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');
commit;

      and consented_at is not null
    )
  ),
  constraint outreach_permission_withdrawn_timestamp check (
    permission_status <> 'withdrawn' or withdrawn_at is not null
  )
);

comment on table public.outreach_contact_permissions is
  'Channel-specific permission ledger. An imported recruitment contact starts not_established and is never campaign-eligible by itself.';

create or replace function public.validate_outreach_contact_permission_evidence()
returns trigger
language plpgsql
set search_path = ''
as $outreach_permission_guard$
declare
  evidence_source_type text;
begin
  if new.permission_status = 'confirmed' then
    if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
      raise exception 'AAL2 is required to confirm marketing permission.'
        using errcode = '42501';
    end if;

    if auth.uid() is null or new.consent_actor_id is distinct from auth.uid() then
      raise exception 'The authenticated consent-capture actor must match the current user.'
        using errcode = '42501';
    end if;

    select source_row.source_type
      into evidence_source_type
    from public.outreach_prospect_sources as source_row
    where source_row.id = new.evidence_source_id
      and source_row.prospect_id = new.prospect_id;

    if evidence_source_type is distinct from 'manual_note' then
      raise exception 'Confirmed marketing permission requires explicit, separately recorded consent evidence.'
        using errcode = '23514';
    end if;

    if new.consent_text is null
       or char_length(btrim(new.consent_text)) < 10
       or new.consent_capture_method is null
       or new.consent_proof_reference is null
       or new.consented_at is null then
      raise exception 'Complete affirmative consent evidence is required.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$outreach_permission_guard$;

revoke all on function public.validate_outreach_contact_permission_evidence()
  from public, anon, authenticated;

create trigger outreach_contact_permission_requires_manual_evidence
before insert or update of permission_status, evidence_source_id, consent_text_version,
  consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at
on public.outreach_contact_permissions
for each row
execute function public.validate_outreach_contact_permission_evidence();

create index outreach_prospects_status_idx
  on public.outreach_prospects(status, created_at desc);
create index outreach_prospects_created_by_idx
  on public.outreach_prospects(created_by);
create index outreach_sources_prospect_idx
  on public.outreach_prospect_sources(prospect_id, page_number);
create index outreach_contacts_prospect_idx
  on public.outreach_prospect_contacts(prospect_id);
create index outreach_contacts_source_fk_idx
  on public.outreach_prospect_contacts(prospect_id, source_id);
create index outreach_job_needs_prospect_idx
  on public.outreach_prospect_job_needs(prospect_id, status);
create index outreach_job_needs_source_fk_idx
  on public.outreach_prospect_job_needs(prospect_id, source_id);
create index outreach_contact_permissions_actor_fk_idx
  on public.outreach_contact_permissions (consent_actor_id);
create index outreach_contact_permissions_status_idx
  on public.outreach_contact_permissions(permission_status, channel);
create index outreach_contact_permissions_contact_fk_idx
  on public.outreach_contact_permissions(prospect_id, contact_id);
create index outreach_contact_permissions_source_fk_idx
  on public.outreach_contact_permissions(prospect_id, evidence_source_id);

-- All CRM tables are private. Keep the security posture explicit in SQL
-- so both PostgreSQL and the repository's static hardening gate can verify it.
alter table public.outreach_prospects enable row level security;
alter table public.outreach_prospects force row level security;
alter table public.outreach_prospect_sources enable row level security;
alter table public.outreach_prospect_sources force row level security;
alter table public.outreach_prospect_contacts enable row level security;
alter table public.outreach_prospect_contacts force row level security;
alter table public.outreach_prospect_job_needs enable row level security;
alter table public.outreach_prospect_job_needs force row level security;
alter table public.outreach_contact_permissions enable row level security;
alter table public.outreach_contact_permissions force row level security;

revoke all on table
  public.outreach_prospects,
  public.outreach_prospect_sources,
  public.outreach_prospect_contacts,
  public.outreach_prospect_job_needs,
  public.outreach_contact_permissions
from public, anon, authenticated;

grant select, insert on table public.outreach_prospects to authenticated;
grant update (status, description, updated_at) on table public.outreach_prospects to authenticated;
grant all on table public.outreach_prospects to service_role;
create policy outreach_prospects_platform_admin_all
  on public.outreach_prospects for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_sources to authenticated;
grant all on table public.outreach_prospect_sources to service_role;
create policy outreach_prospect_sources_platform_admin_all
  on public.outreach_prospect_sources for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_contacts to authenticated;
grant update (normalized_value, verification_status, updated_at)
  on public.outreach_prospect_contacts to authenticated;
grant all on table public.outreach_prospect_contacts to service_role;
create policy outreach_prospect_contacts_platform_admin_all
  on public.outreach_prospect_contacts for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_job_needs to authenticated;
grant update (location_text, employment_type, description, deadline_local_text, status, updated_at)
  on public.outreach_prospect_job_needs to authenticated;
grant all on table public.outreach_prospect_job_needs to service_role;
create policy outreach_prospect_job_needs_platform_admin_all
  on public.outreach_prospect_job_needs for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_contact_permissions to authenticated;
grant update (permission_status, evidence_source_id, consent_text_version, consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at, withdrawn_at, notes, updated_at)
  on public.outreach_contact_permissions to authenticated;
grant all on table public.outreach_contact_permissions to service_role;
create policy outreach_contact_permissions_platform_admin_all
  on public.outreach_contact_permissions for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');
commit;

       or new.consent_proof_reference is distinct from evidence_sha256 then
      raise exception 'Confirmed marketing permission requires a separately stored, hash-identified consent evidence artifact.'
        using errcode = '23514';
    end if;

    if new.consent_text is null
       or char_length(btrim(new.consent_text)) < 10
       or new.consent_capture_method is null
       or new.consent_proof_reference is null
       or new.consented_at is null then
      raise exception 'Complete affirmative consent evidence is required.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$outreach_permission_guard$;

revoke all on function public.validate_outreach_contact_permission_evidence()
  from public, anon, authenticated;

create trigger outreach_contact_permission_requires_manual_evidence
before insert or update of permission_status, evidence_source_id, consent_text_version,
  consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at
on public.outreach_contact_permissions
for each row
execute function public.validate_outreach_contact_permission_evidence();

create index outreach_prospects_status_idx
  on public.outreach_prospects(status, created_at desc);
create index outreach_prospects_created_by_idx
  on public.outreach_prospects(created_by);
create index outreach_sources_prospect_idx
  on public.outreach_prospect_sources(prospect_id, page_number);
create index outreach_contacts_prospect_idx
  on public.outreach_prospect_contacts(prospect_id);
create index outreach_contacts_source_fk_idx
  on public.outreach_prospect_contacts(prospect_id, source_id);
create index outreach_job_needs_prospect_idx
  on public.outreach_prospect_job_needs(prospect_id, status);
create index outreach_job_needs_source_fk_idx
  on public.outreach_prospect_job_needs(prospect_id, source_id);
create index outreach_contact_permissions_actor_fk_idx
  on public.outreach_contact_permissions (consent_actor_id);
create index outreach_contact_permissions_status_idx
  on public.outreach_contact_permissions(permission_status, channel);
create index outreach_contact_permissions_contact_fk_idx
  on public.outreach_contact_permissions(prospect_id, contact_id);
create index outreach_contact_permissions_source_fk_idx
  on public.outreach_contact_permissions(prospect_id, evidence_source_id);

-- All CRM tables are private. Keep the security posture explicit in SQL
-- so both PostgreSQL and the repository's static hardening gate can verify it.
alter table public.outreach_prospects enable row level security;
alter table public.outreach_prospects force row level security;
alter table public.outreach_prospect_sources enable row level security;
alter table public.outreach_prospect_sources force row level security;
alter table public.outreach_prospect_contacts enable row level security;
alter table public.outreach_prospect_contacts force row level security;
alter table public.outreach_prospect_job_needs enable row level security;
alter table public.outreach_prospect_job_needs force row level security;
alter table public.outreach_contact_permissions enable row level security;
alter table public.outreach_contact_permissions force row level security;

revoke all on table
  public.outreach_prospects,
  public.outreach_prospect_sources,
  public.outreach_prospect_contacts,
  public.outreach_prospect_job_needs,
  public.outreach_contact_permissions
from public, anon, authenticated;

grant select, insert on table public.outreach_prospects to authenticated;
grant update (status, description, updated_at) on table public.outreach_prospects to authenticated;
grant all on table public.outreach_prospects to service_role;
create policy outreach_prospects_platform_admin_all
  on public.outreach_prospects for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_sources to authenticated;
grant all on table public.outreach_prospect_sources to service_role;
create policy outreach_prospect_sources_platform_admin_all
  on public.outreach_prospect_sources for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_contacts to authenticated;
grant update (normalized_value, verification_status, updated_at)
  on public.outreach_prospect_contacts to authenticated;
grant all on table public.outreach_prospect_contacts to service_role;
create policy outreach_prospect_contacts_platform_admin_all
  on public.outreach_prospect_contacts for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_job_needs to authenticated;
grant update (location_text, employment_type, description, deadline_local_text, status, updated_at)
  on public.outreach_prospect_job_needs to authenticated;
grant all on table public.outreach_prospect_job_needs to service_role;
create policy outreach_prospect_job_needs_platform_admin_all
  on public.outreach_prospect_job_needs for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_contact_permissions to authenticated;
grant update (permission_status, evidence_source_id, consent_text_version, consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at, withdrawn_at, notes, updated_at)
  on public.outreach_contact_permissions to authenticated;
grant all on table public.outreach_contact_permissions to service_role;
create policy outreach_contact_permissions_platform_admin_all
  on public.outreach_contact_permissions for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');
commit;

      and consented_at is not null
    )
  ),
  constraint outreach_permission_withdrawn_timestamp check (
    permission_status <> 'withdrawn' or withdrawn_at is not null
  )
);

comment on table public.outreach_contact_permissions is
  'Channel-specific permission ledger. An imported recruitment contact starts not_established and is never campaign-eligible by itself.';

create or replace function public.validate_outreach_contact_permission_evidence()
returns trigger
language plpgsql
set search_path = ''
as $outreach_permission_guard$
declare
  evidence_source_type text;
begin
  if new.permission_status = 'confirmed' then
    if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
      raise exception 'AAL2 is required to confirm marketing permission.'
        using errcode = '42501';
    end if;

    if auth.uid() is null or new.consent_actor_id is distinct from auth.uid() then
      raise exception 'The authenticated consent-capture actor must match the current user.'
        using errcode = '42501';
    end if;

    select source_row.source_type
      into evidence_source_type
    from public.outreach_prospect_sources as source_row
    where source_row.id = new.evidence_source_id
      and source_row.prospect_id = new.prospect_id;

    if evidence_source_type is distinct from 'manual_note' then
      raise exception 'Confirmed marketing permission requires explicit, separately recorded consent evidence.'
        using errcode = '23514';
    end if;

    if new.consent_text is null
       or char_length(btrim(new.consent_text)) < 10
       or new.consent_capture_method is null
       or new.consent_proof_reference is null
       or new.consented_at is null then
      raise exception 'Complete affirmative consent evidence is required.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$outreach_permission_guard$;

revoke all on function public.validate_outreach_contact_permission_evidence()
  from public, anon, authenticated;

create trigger outreach_contact_permission_requires_manual_evidence
before insert or update of permission_status, evidence_source_id, consent_text_version,
  consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at
on public.outreach_contact_permissions
for each row
execute function public.validate_outreach_contact_permission_evidence();

create index outreach_prospects_status_idx
  on public.outreach_prospects(status, created_at desc);
create index outreach_prospects_created_by_idx
  on public.outreach_prospects(created_by);
create index outreach_sources_prospect_idx
  on public.outreach_prospect_sources(prospect_id, page_number);
create index outreach_contacts_prospect_idx
  on public.outreach_prospect_contacts(prospect_id);
create index outreach_contacts_source_fk_idx
  on public.outreach_prospect_contacts(prospect_id, source_id);
create index outreach_job_needs_prospect_idx
  on public.outreach_prospect_job_needs(prospect_id, status);
create index outreach_job_needs_source_fk_idx
  on public.outreach_prospect_job_needs(prospect_id, source_id);
create index outreach_contact_permissions_actor_fk_idx
  on public.outreach_contact_permissions (consent_actor_id);
create index outreach_contact_permissions_status_idx
  on public.outreach_contact_permissions(permission_status, channel);
create index outreach_contact_permissions_contact_fk_idx
  on public.outreach_contact_permissions(prospect_id, contact_id);
create index outreach_contact_permissions_source_fk_idx
  on public.outreach_contact_permissions(prospect_id, evidence_source_id);

-- All CRM tables are private. Keep the security posture explicit in SQL
-- so both PostgreSQL and the repository's static hardening gate can verify it.
alter table public.outreach_prospects enable row level security;
alter table public.outreach_prospects force row level security;
alter table public.outreach_prospect_sources enable row level security;
alter table public.outreach_prospect_sources force row level security;
alter table public.outreach_prospect_contacts enable row level security;
alter table public.outreach_prospect_contacts force row level security;
alter table public.outreach_prospect_job_needs enable row level security;
alter table public.outreach_prospect_job_needs force row level security;
alter table public.outreach_contact_permissions enable row level security;
alter table public.outreach_contact_permissions force row level security;

revoke all on table
  public.outreach_prospects,
  public.outreach_prospect_sources,
  public.outreach_prospect_contacts,
  public.outreach_prospect_job_needs,
  public.outreach_contact_permissions
from public, anon, authenticated;

grant select, insert on table public.outreach_prospects to authenticated;
grant update (status, description, updated_at) on table public.outreach_prospects to authenticated;
grant all on table public.outreach_prospects to service_role;
create policy outreach_prospects_platform_admin_all
  on public.outreach_prospects for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_sources to authenticated;
grant all on table public.outreach_prospect_sources to service_role;
create policy outreach_prospect_sources_platform_admin_all
  on public.outreach_prospect_sources for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_contacts to authenticated;
grant update (normalized_value, verification_status, updated_at)
  on public.outreach_prospect_contacts to authenticated;
grant all on table public.outreach_prospect_contacts to service_role;
create policy outreach_prospect_contacts_platform_admin_all
  on public.outreach_prospect_contacts for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_job_needs to authenticated;
grant update (location_text, employment_type, description, deadline_local_text, status, updated_at)
  on public.outreach_prospect_job_needs to authenticated;
grant all on table public.outreach_prospect_job_needs to service_role;
create policy outreach_prospect_job_needs_platform_admin_all
  on public.outreach_prospect_job_needs for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_contact_permissions to authenticated;
grant update (permission_status, evidence_source_id, consent_text_version, consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at, withdrawn_at, notes, updated_at)
  on public.outreach_contact_permissions to authenticated;
grant all on table public.outreach_contact_permissions to service_role;
create policy outreach_contact_permissions_platform_admin_all
  on public.outreach_contact_permissions for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');
commit;

       or new.consented_at is null then
      raise exception 'Complete affirmative consent evidence is required.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$outreach_permission_guard$;

revoke all on function public.validate_outreach_contact_permission_evidence()
  from public, anon, authenticated;

create trigger outreach_contact_permission_requires_manual_evidence
before insert or update of permission_status, evidence_source_id, consent_text_version,
  consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at
on public.outreach_contact_permissions
for each row
execute function public.validate_outreach_contact_permission_evidence();

create index outreach_prospects_status_idx
  on public.outreach_prospects(status, created_at desc);
create index outreach_prospects_created_by_idx
  on public.outreach_prospects(created_by);
create index outreach_sources_prospect_idx
  on public.outreach_prospect_sources(prospect_id, page_number);
create index outreach_contacts_prospect_idx
  on public.outreach_prospect_contacts(prospect_id);
create index outreach_contacts_source_fk_idx
  on public.outreach_prospect_contacts(prospect_id, source_id);
create index outreach_job_needs_prospect_idx
  on public.outreach_prospect_job_needs(prospect_id, status);
create index outreach_job_needs_source_fk_idx
  on public.outreach_prospect_job_needs(prospect_id, source_id);
create index outreach_contact_permissions_actor_fk_idx
  on public.outreach_contact_permissions (consent_actor_id);
create index outreach_contact_permissions_status_idx
  on public.outreach_contact_permissions(permission_status, channel);
create index outreach_contact_permissions_contact_fk_idx
  on public.outreach_contact_permissions(prospect_id, contact_id);
create index outreach_contact_permissions_source_fk_idx
  on public.outreach_contact_permissions(prospect_id, evidence_source_id);

-- All CRM tables are private. Keep the security posture explicit in SQL
-- so both PostgreSQL and the repository's static hardening gate can verify it.
alter table public.outreach_prospects enable row level security;
alter table public.outreach_prospects force row level security;
alter table public.outreach_prospect_sources enable row level security;
alter table public.outreach_prospect_sources force row level security;
alter table public.outreach_prospect_contacts enable row level security;
alter table public.outreach_prospect_contacts force row level security;
alter table public.outreach_prospect_job_needs enable row level security;
alter table public.outreach_prospect_job_needs force row level security;
alter table public.outreach_contact_permissions enable row level security;
alter table public.outreach_contact_permissions force row level security;

revoke all on table
  public.outreach_prospects,
  public.outreach_prospect_sources,
  public.outreach_prospect_contacts,
  public.outreach_prospect_job_needs,
  public.outreach_contact_permissions
from public, anon, authenticated;

grant select, insert on table public.outreach_prospects to authenticated;
grant update (status, description, updated_at) on table public.outreach_prospects to authenticated;
grant all on table public.outreach_prospects to service_role;
create policy outreach_prospects_platform_admin_all
  on public.outreach_prospects for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_sources to authenticated;
grant all on table public.outreach_prospect_sources to service_role;
create policy outreach_prospect_sources_platform_admin_all
  on public.outreach_prospect_sources for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_contacts to authenticated;
grant update (normalized_value, verification_status, updated_at)
  on public.outreach_prospect_contacts to authenticated;
grant all on table public.outreach_prospect_contacts to service_role;
create policy outreach_prospect_contacts_platform_admin_all
  on public.outreach_prospect_contacts for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_job_needs to authenticated;
grant update (location_text, employment_type, description, deadline_local_text, status, updated_at)
  on public.outreach_prospect_job_needs to authenticated;
grant all on table public.outreach_prospect_job_needs to service_role;
create policy outreach_prospect_job_needs_platform_admin_all
  on public.outreach_prospect_job_needs for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_contact_permissions to authenticated;
grant update (permission_status, evidence_source_id, consent_text_version, consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at, withdrawn_at, notes, updated_at)
  on public.outreach_contact_permissions to authenticated;
grant all on table public.outreach_contact_permissions to service_role;
create policy outreach_contact_permissions_platform_admin_all
  on public.outreach_contact_permissions for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');
commit;

      and consented_at is not null
    )
  ),
  constraint outreach_permission_withdrawn_timestamp check (
    permission_status <> 'withdrawn' or withdrawn_at is not null
  )
);

comment on table public.outreach_contact_permissions is
  'Channel-specific permission ledger. An imported recruitment contact starts not_established and is never campaign-eligible by itself.';

create or replace function public.validate_outreach_contact_permission_evidence()
returns trigger
language plpgsql
set search_path = ''
as $outreach_permission_guard$
declare
  evidence_source_type text;
begin
  if new.permission_status = 'confirmed' then
    if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
      raise exception 'AAL2 is required to confirm marketing permission.'
        using errcode = '42501';
    end if;

    if auth.uid() is null or new.consent_actor_id is distinct from auth.uid() then
      raise exception 'The authenticated consent-capture actor must match the current user.'
        using errcode = '42501';
    end if;

    select source_row.source_type
      into evidence_source_type
    from public.outreach_prospect_sources as source_row
    where source_row.id = new.evidence_source_id
      and source_row.prospect_id = new.prospect_id;

    if evidence_source_type is distinct from 'manual_note' then
      raise exception 'Confirmed marketing permission requires explicit, separately recorded consent evidence.'
        using errcode = '23514';
    end if;

    if new.consent_text is null
       or char_length(btrim(new.consent_text)) < 10
       or new.consent_capture_method is null
       or new.consent_proof_reference is null
       or new.consented_at is null then
      raise exception 'Complete affirmative consent evidence is required.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$outreach_permission_guard$;

revoke all on function public.validate_outreach_contact_permission_evidence()
  from public, anon, authenticated;

create trigger outreach_contact_permission_requires_manual_evidence
before insert or update of permission_status, evidence_source_id, consent_text_version,
  consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at
on public.outreach_contact_permissions
for each row
execute function public.validate_outreach_contact_permission_evidence();

create index outreach_prospects_status_idx
  on public.outreach_prospects(status, created_at desc);
create index outreach_prospects_created_by_idx
  on public.outreach_prospects(created_by);
create index outreach_sources_prospect_idx
  on public.outreach_prospect_sources(prospect_id, page_number);
create index outreach_contacts_prospect_idx
  on public.outreach_prospect_contacts(prospect_id);
create index outreach_contacts_source_fk_idx
  on public.outreach_prospect_contacts(prospect_id, source_id);
create index outreach_job_needs_prospect_idx
  on public.outreach_prospect_job_needs(prospect_id, status);
create index outreach_job_needs_source_fk_idx
  on public.outreach_prospect_job_needs(prospect_id, source_id);
create index outreach_contact_permissions_actor_fk_idx
  on public.outreach_contact_permissions (consent_actor_id);
create index outreach_contact_permissions_status_idx
  on public.outreach_contact_permissions(permission_status, channel);
create index outreach_contact_permissions_contact_fk_idx
  on public.outreach_contact_permissions(prospect_id, contact_id);
create index outreach_contact_permissions_source_fk_idx
  on public.outreach_contact_permissions(prospect_id, evidence_source_id);

-- All CRM tables are private. Keep the security posture explicit in SQL
-- so both PostgreSQL and the repository's static hardening gate can verify it.
alter table public.outreach_prospects enable row level security;
alter table public.outreach_prospects force row level security;
alter table public.outreach_prospect_sources enable row level security;
alter table public.outreach_prospect_sources force row level security;
alter table public.outreach_prospect_contacts enable row level security;
alter table public.outreach_prospect_contacts force row level security;
alter table public.outreach_prospect_job_needs enable row level security;
alter table public.outreach_prospect_job_needs force row level security;
alter table public.outreach_contact_permissions enable row level security;
alter table public.outreach_contact_permissions force row level security;

revoke all on table
  public.outreach_prospects,
  public.outreach_prospect_sources,
  public.outreach_prospect_contacts,
  public.outreach_prospect_job_needs,
  public.outreach_contact_permissions
from public, anon, authenticated;

grant select, insert on table public.outreach_prospects to authenticated;
grant update (status, description, updated_at) on table public.outreach_prospects to authenticated;
grant all on table public.outreach_prospects to service_role;
create policy outreach_prospects_platform_admin_all
  on public.outreach_prospects for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_sources to authenticated;
grant all on table public.outreach_prospect_sources to service_role;
create policy outreach_prospect_sources_platform_admin_all
  on public.outreach_prospect_sources for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_contacts to authenticated;
grant update (normalized_value, verification_status, updated_at)
  on public.outreach_prospect_contacts to authenticated;
grant all on table public.outreach_prospect_contacts to service_role;
create policy outreach_prospect_contacts_platform_admin_all
  on public.outreach_prospect_contacts for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_job_needs to authenticated;
grant update (location_text, employment_type, description, deadline_local_text, status, updated_at)
  on public.outreach_prospect_job_needs to authenticated;
grant all on table public.outreach_prospect_job_needs to service_role;
create policy outreach_prospect_job_needs_platform_admin_all
  on public.outreach_prospect_job_needs for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_contact_permissions to authenticated;
grant update (permission_status, evidence_source_id, consent_text_version, consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at, withdrawn_at, notes, updated_at)
  on public.outreach_contact_permissions to authenticated;
grant all on table public.outreach_contact_permissions to service_role;
create policy outreach_contact_permissions_platform_admin_all
  on public.outreach_contact_permissions for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');
commit;

       or new.consent_proof_reference is distinct from evidence_sha256 then
      raise exception 'Confirmed marketing permission requires a separately stored, hash-identified consent evidence artifact.'
        using errcode = '23514';
    end if;

    if new.consent_text is null
       or char_length(btrim(new.consent_text)) < 10
       or new.consent_capture_method is null
       or new.consent_proof_reference is null
       or new.consented_at is null then
      raise exception 'Complete affirmative consent evidence is required.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$outreach_permission_guard$;

revoke all on function public.validate_outreach_contact_permission_evidence()
  from public, anon, authenticated;

create trigger outreach_contact_permission_requires_manual_evidence
before insert or update of permission_status, evidence_source_id, consent_text_version,
  consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at
on public.outreach_contact_permissions
for each row
execute function public.validate_outreach_contact_permission_evidence();

create index outreach_prospects_status_idx
  on public.outreach_prospects(status, created_at desc);
create index outreach_prospects_created_by_idx
  on public.outreach_prospects(created_by);
create index outreach_sources_prospect_idx
  on public.outreach_prospect_sources(prospect_id, page_number);
create index outreach_contacts_prospect_idx
  on public.outreach_prospect_contacts(prospect_id);
create index outreach_contacts_source_fk_idx
  on public.outreach_prospect_contacts(prospect_id, source_id);
create index outreach_job_needs_prospect_idx
  on public.outreach_prospect_job_needs(prospect_id, status);
create index outreach_job_needs_source_fk_idx
  on public.outreach_prospect_job_needs(prospect_id, source_id);
create index outreach_contact_permissions_actor_fk_idx
  on public.outreach_contact_permissions (consent_actor_id);
create index outreach_contact_permissions_status_idx
  on public.outreach_contact_permissions(permission_status, channel);
create index outreach_contact_permissions_contact_fk_idx
  on public.outreach_contact_permissions(prospect_id, contact_id);
create index outreach_contact_permissions_source_fk_idx
  on public.outreach_contact_permissions(prospect_id, evidence_source_id);

-- All CRM tables are private. Keep the security posture explicit in SQL
-- so both PostgreSQL and the repository's static hardening gate can verify it.
alter table public.outreach_prospects enable row level security;
alter table public.outreach_prospects force row level security;
alter table public.outreach_prospect_sources enable row level security;
alter table public.outreach_prospect_sources force row level security;
alter table public.outreach_prospect_contacts enable row level security;
alter table public.outreach_prospect_contacts force row level security;
alter table public.outreach_prospect_job_needs enable row level security;
alter table public.outreach_prospect_job_needs force row level security;
alter table public.outreach_contact_permissions enable row level security;
alter table public.outreach_contact_permissions force row level security;

revoke all on table
  public.outreach_prospects,
  public.outreach_prospect_sources,
  public.outreach_prospect_contacts,
  public.outreach_prospect_job_needs,
  public.outreach_contact_permissions
from public, anon, authenticated;

grant select, insert on table public.outreach_prospects to authenticated;
grant update (status, description, updated_at) on table public.outreach_prospects to authenticated;
grant all on table public.outreach_prospects to service_role;
create policy outreach_prospects_platform_admin_all
  on public.outreach_prospects for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_sources to authenticated;
grant all on table public.outreach_prospect_sources to service_role;
create policy outreach_prospect_sources_platform_admin_all
  on public.outreach_prospect_sources for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_contacts to authenticated;
grant update (normalized_value, verification_status, updated_at)
  on public.outreach_prospect_contacts to authenticated;
grant all on table public.outreach_prospect_contacts to service_role;
create policy outreach_prospect_contacts_platform_admin_all
  on public.outreach_prospect_contacts for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_job_needs to authenticated;
grant update (location_text, employment_type, description, deadline_local_text, status, updated_at)
  on public.outreach_prospect_job_needs to authenticated;
grant all on table public.outreach_prospect_job_needs to service_role;
create policy outreach_prospect_job_needs_platform_admin_all
  on public.outreach_prospect_job_needs for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_contact_permissions to authenticated;
grant update (permission_status, evidence_source_id, consent_text_version, consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at, withdrawn_at, notes, updated_at)
  on public.outreach_contact_permissions to authenticated;
grant all on table public.outreach_contact_permissions to service_role;
create policy outreach_contact_permissions_platform_admin_all
  on public.outreach_contact_permissions for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');
commit;

      and consented_at is not null
    )
  ),
  constraint outreach_permission_withdrawn_timestamp check (
    permission_status <> 'withdrawn' or withdrawn_at is not null
  )
);

comment on table public.outreach_contact_permissions is
  'Channel-specific permission ledger. An imported recruitment contact starts not_established and is never campaign-eligible by itself.';

create or replace function public.validate_outreach_contact_permission_evidence()
returns trigger
language plpgsql
set search_path = ''
as $outreach_permission_guard$
declare
  evidence_source_type text;
begin
  if new.permission_status = 'confirmed' then
    if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
      raise exception 'AAL2 is required to confirm marketing permission.'
        using errcode = '42501';
    end if;

    if auth.uid() is null or new.consent_actor_id is distinct from auth.uid() then
      raise exception 'The authenticated consent-capture actor must match the current user.'
        using errcode = '42501';
    end if;

    select source_row.source_type
      into evidence_source_type
    from public.outreach_prospect_sources as source_row
    where source_row.id = new.evidence_source_id
      and source_row.prospect_id = new.prospect_id;

    if evidence_source_type is distinct from 'manual_note' then
      raise exception 'Confirmed marketing permission requires explicit, separately recorded consent evidence.'
        using errcode = '23514';
    end if;

    if new.consent_text is null
       or char_length(btrim(new.consent_text)) < 10
       or new.consent_capture_method is null
       or new.consent_proof_reference is null
       or new.consented_at is null then
      raise exception 'Complete affirmative consent evidence is required.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$outreach_permission_guard$;

revoke all on function public.validate_outreach_contact_permission_evidence()
  from public, anon, authenticated;

create trigger outreach_contact_permission_requires_manual_evidence
before insert or update of permission_status, evidence_source_id, consent_text_version,
  consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at
on public.outreach_contact_permissions
for each row
execute function public.validate_outreach_contact_permission_evidence();

create index outreach_prospects_status_idx
  on public.outreach_prospects(status, created_at desc);
create index outreach_prospects_created_by_idx
  on public.outreach_prospects(created_by);
create index outreach_sources_prospect_idx
  on public.outreach_prospect_sources(prospect_id, page_number);
create index outreach_contacts_prospect_idx
  on public.outreach_prospect_contacts(prospect_id);
create index outreach_contacts_source_fk_idx
  on public.outreach_prospect_contacts(prospect_id, source_id);
create index outreach_job_needs_prospect_idx
  on public.outreach_prospect_job_needs(prospect_id, status);
create index outreach_job_needs_source_fk_idx
  on public.outreach_prospect_job_needs(prospect_id, source_id);
create index outreach_contact_permissions_actor_fk_idx
  on public.outreach_contact_permissions (consent_actor_id);
create index outreach_contact_permissions_status_idx
  on public.outreach_contact_permissions(permission_status, channel);
create index outreach_contact_permissions_contact_fk_idx
  on public.outreach_contact_permissions(prospect_id, contact_id);
create index outreach_contact_permissions_source_fk_idx
  on public.outreach_contact_permissions(prospect_id, evidence_source_id);

-- All CRM tables are private. Keep the security posture explicit in SQL
-- so both PostgreSQL and the repository's static hardening gate can verify it.
alter table public.outreach_prospects enable row level security;
alter table public.outreach_prospects force row level security;
alter table public.outreach_prospect_sources enable row level security;
alter table public.outreach_prospect_sources force row level security;
alter table public.outreach_prospect_contacts enable row level security;
alter table public.outreach_prospect_contacts force row level security;
alter table public.outreach_prospect_job_needs enable row level security;
alter table public.outreach_prospect_job_needs force row level security;
alter table public.outreach_contact_permissions enable row level security;
alter table public.outreach_contact_permissions force row level security;

revoke all on table
  public.outreach_prospects,
  public.outreach_prospect_sources,
  public.outreach_prospect_contacts,
  public.outreach_prospect_job_needs,
  public.outreach_contact_permissions
from public, anon, authenticated;

grant select, insert on table public.outreach_prospects to authenticated;
grant update (status, description, updated_at) on table public.outreach_prospects to authenticated;
grant all on table public.outreach_prospects to service_role;
create policy outreach_prospects_platform_admin_all
  on public.outreach_prospects for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_sources to authenticated;
grant all on table public.outreach_prospect_sources to service_role;
create policy outreach_prospect_sources_platform_admin_all
  on public.outreach_prospect_sources for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_contacts to authenticated;
grant update (normalized_value, verification_status, updated_at)
  on public.outreach_prospect_contacts to authenticated;
grant all on table public.outreach_prospect_contacts to service_role;
create policy outreach_prospect_contacts_platform_admin_all
  on public.outreach_prospect_contacts for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_prospect_job_needs to authenticated;
grant update (location_text, employment_type, description, deadline_local_text, status, updated_at)
  on public.outreach_prospect_job_needs to authenticated;
grant all on table public.outreach_prospect_job_needs to service_role;
create policy outreach_prospect_job_needs_platform_admin_all
  on public.outreach_prospect_job_needs for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');

grant select, insert on table public.outreach_contact_permissions to authenticated;
grant update (permission_status, evidence_source_id, consent_text_version, consent_text, consent_capture_method, consent_actor_id, consent_proof_reference, consented_at, withdrawn_at, notes, updated_at)
  on public.outreach_contact_permissions to authenticated;
grant all on table public.outreach_contact_permissions to service_role;
create policy outreach_contact_permissions_platform_admin_all
  on public.outreach_contact_permissions for all to authenticated
  using (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2')
  with check (public.has_platform_role('platform_admin'::public.platform_role) and (auth.jwt() ->> 'aal') = 'aal2');
commit;
