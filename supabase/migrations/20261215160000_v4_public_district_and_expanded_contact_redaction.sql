begin;

-- Keep the employer's general district public. Only a street/full address,
-- phone number and public e-mail are member-only.
create or replace function public.redact_unregistered_job_contacts(_value text)
returns text
language sql
immutable
strict
set search_path = ''
as $function$
  select
    pg_catalog.regexp_replace(
      pg_catalog.regexp_replace(
        pg_catalog.regexp_replace(
          pg_catalog.regexp_replace(
            pg_catalog.regexp_replace(
              _value,
              '(^|[^[:alnum:]_])((Açık[[:space:]]+adres|Açık[[:space:]]+konum|Tam[[:space:]]+adres|Şirket(in)?[[:space:]]+adresi|İş[[:space:]]*yeri[[:space:]]+adresi|İşyeri[[:space:]]+adresi|Adres|Address|Full[[:space:]]+address|Office[[:space:]]+address|Company[[:space:]]+address|Registered[[:space:]]+address|Head[[:space:]]+office)[[:space:]]*[:：-][[:space:]]*)[^;.!?\r\n]+',
              '\1[Tam konum üyeler için gizlidir]',
              'gi'
            ),
            '(^|[^[:alnum:]_])((İletişim([[:space:]]+ve[[:space:]]+başvuru)?|Başvuru([[:space:]]+Tel)?|WhatsApp([[:space:]]+CV)?([[:space:]]+Başvuru)?|Telefon([[:space:]]+numarası)?|Tel\.?|GSM|Phone([[:space:]]+number)?|Telephone|Call|E-?posta|Email)[[:space:]]*[:：-][[:space:]]*)[^;.!?\r\n]+',
            '\1[İletişim bilgileri üyeler için gizlidir]',
            'gi'
          ),
          '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}',
          '[E-posta üyeler için gizlidir]',
          'gi'
        ),
        '(^|[^[:digit:]])((\+|00)[[:space:].()/-]*[1-9][0-9]{0,2}[[:space:].()/-]*[0-9][0-9[:space:].()/-]{4,}[0-9])([^[:digit:]]|$)',
        '\1[Telefon üyeler için gizlidir]\4',
        'g'
      ),
      '(^|[^[:digit:]])(0?5[0-9]{2}[[:space:].()/-]*[0-9]{3}[[:space:].()/-]*[0-9]{2}[[:space:].()/-]*[0-9]{2}|0?392[[:space:].()/-]*[0-9]{3}[[:space:].()/-]*[0-9]{2}[[:space:].()/-]*[0-9]{2})([^[:digit:]]|$)',
      '\1[Telefon üyeler için gizlidir]\3',
      'g'
    );
$function$;

revoke all on function public.redact_unregistered_job_contacts(text)
  from public, anon, authenticated, service_role;


create or replace function public.get_public_job_details(_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_has_active_account boolean := false;
  v_result jsonb;
begin
  select exists (
    select 1
    from public.profiles as actor_profile
    where actor_profile.id = v_actor_id
      and actor_profile.status = 'active'
  )
  into v_has_active_account;
  if _slug is null
    or pg_catalog.char_length(_slug) not between 2 and 100
    or _slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  then
    raise exception using
      errcode = '22023',
      message = 'Invalid public job slug.';
  end if;

  select pg_catalog.jsonb_build_object(
    'id', j.id,
    'company_id', j.company_id,
    'title', j.title,
    'slug', j.slug,
    'summary',
      case
        when v_has_active_account then j.summary
        else public.redact_unregistered_job_contacts(j.summary)
      end,
    'description',
      case
        when v_has_active_account then j.description
        else public.redact_unregistered_job_contacts(j.description)
      end,
    'requirements',
      case
        when v_has_active_account then j.requirements
        else public.redact_unregistered_job_contacts(j.requirements)
      end,
    'responsibilities',
      case
        when v_has_active_account then j.responsibilities
        else public.redact_unregistered_job_contacts(j.responsibilities)
      end,
    'job_type', j.job_type,
    'workplace_mode', j.workplace_mode,
    'district', j.district,
    'published_at', j.published_at,
    'expires_at', j.expires_at,
    'modified_at',
      case
        when j.publication_source = 'platform' then j.updated_at
        else coalesce(
          source_import.source_updated_at,
          source_import.source_published_at,
          j.published_at
        )
      end,
    'publication_source', j.publication_source,
    'source_site', source_import.source,
    'source_listing_url',
      case
        when source_import.source = 'iskibris'
          and source_import.source_job_id ~ '^[0-9]{1,18}$'
          then 'https://www.iskibris.com/jobs/' || source_import.source_job_id
        when source_import.source = 'isbulkibris'
          and source_import.source_job_id ~
            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then 'https://isbulkibris.com/jobs/' || source_import.source_job_id
        else null
      end,
    'company', pg_catalog.jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'slug', c.slug,
      'phone',
        case when v_has_active_account then c.phone else null end,
      'public_email',
        case when v_has_active_account then c.public_email else null end,
      'address',
        case when v_has_active_account then c.address else null end,
      'profile_description',
        nullif(
          case
            when v_has_active_account then c.profile_description
            else public.redact_unregistered_job_contacts(c.profile_description)
          end,
          ''
        ),
      'categories', c.categories,
      'website', c.website,
      'municipality', c.municipality,
      'source_profile_url',
        case
          when j.publication_source = 'source_site' then c.source_profile_url
          else null
        end,
      'logo_url',
        case
          when j.publication_source = 'source_site' then c.logo_url
          else null
        end
    )
  )
  into v_result
  from public.jobs as j
  join public.companies as c on c.id = j.company_id
  left join public.job_source_imports as source_import
    on source_import.job_id = j.id
  where j.slug = _slug
    and j.status = 'published'
    and j.published_at <= pg_catalog.now()
    and j.expires_at > pg_catalog.now()
    and (
      (
        j.publication_source = 'platform'
        and c.verification_status = 'verified'
      )
      or (
        j.publication_source = 'source_site'
        and public.is_public_source_job(j.id)
      )
    );

  return v_result;
end;
$$;




revoke all on function public.get_public_job_details(text)
  from public, anon, authenticated;
grant execute on function public.get_public_job_details(text)
  to public, anon, authenticated;

commit;
