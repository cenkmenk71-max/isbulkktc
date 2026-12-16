begin;

alter table public.jobs
  add column if not exists work_location_address text,
  add column if not exists application_contact_name text,
  add column if not exists application_contact_phone text,
  add column if not exists application_contact_email text,
  add column if not exists application_url text,
  add column if not exists application_instructions text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.jobs'::regclass and conname='jobs_work_location_address_check') then
    alter table public.jobs add constraint jobs_work_location_address_check
      check (work_location_address is null or char_length(work_location_address) between 1 and 300);
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.jobs'::regclass and conname='jobs_application_contact_name_check') then
    alter table public.jobs add constraint jobs_application_contact_name_check
      check (application_contact_name is null or char_length(application_contact_name) between 1 and 120);
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.jobs'::regclass and conname='jobs_application_contact_phone_check') then
    alter table public.jobs add constraint jobs_application_contact_phone_check
      check (
        application_contact_phone is null
        or (
          char_length(application_contact_phone) between 7 and 32
          and application_contact_phone ~ '^[+0-9][0-9 +()/-]{5,30}$'
        )
      );
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.jobs'::regclass and conname='jobs_application_contact_email_check') then
    alter table public.jobs add constraint jobs_application_contact_email_check
      check (
        application_contact_email is null
        or (
          char_length(application_contact_email) <= 254
          and application_contact_email ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
        )
      );
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.jobs'::regclass and conname='jobs_application_url_check') then
    alter table public.jobs add constraint jobs_application_url_check
      check (
        application_url is null
        or (
          char_length(application_url) <= 2048
          and application_url ~ '^https://[^[:space:]]+$'
        )
      );
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.jobs'::regclass and conname='jobs_application_instructions_check') then
    alter table public.jobs add constraint jobs_application_instructions_check
      check (application_instructions is null or char_length(application_instructions) <= 500);
  end if;
end;
$$;

alter table public.companies
  drop constraint if exists companies_verified_logo_url_check;
alter table public.companies
  add constraint companies_verified_logo_url_check
  check (
    verified_logo_url is null
    or verified_logo_url ~ '^/logos/[a-z0-9-]+[.]svg$'
    or verified_logo_url = any(array[
      'https://www.taskinhomes.com/images/logo.png'::text,
      'https://www.akfinansbank.com.tr/img/logo-dark.png'::text,
      'https://static.wixstatic.com/media/a3c153_b79a53f203ca4892958a2fe6e0c9a822~mv2.png/v1/fill/w_58%2Ch_74%2Cal_c%2Cq_85%2Cusm_0.66_1.00_0.01%2Cenc_avif%2Cquality_auto/a3c153_b79a53f203ca4892958a2fe6e0c9a822~mv2.png'::text,
      'https://www.ozokgroup.com/images/ozok-logo.png'::text
    ])
  );

CREATE OR REPLACE FUNCTION public.search_public_jobs(_query text DEFAULT ''::text, _district text DEFAULT NULL::text, _job_type text DEFAULT NULL::text, _workplace_mode text DEFAULT NULL::text, _page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_query text := pg_catalog.btrim(coalesce(_query, ''));
  v_like_query text;
  v_result jsonb;
  v_can_view_employer_contacts boolean := public.can_view_employer_contacts();
begin
  if pg_catalog.char_length(v_query) > 160
    or _page is null
    or _page < 1
    or _page > 1000
    or (
      _district is not null
      and _district not in (
        'Lefkoşa', 'Mağusa', 'Girne', 'İskele', 'Güzelyurt', 'Lefke'
      )
    )
    or (
      _job_type is not null
      and _job_type not in (
        'full_time', 'part_time', 'contract', 'temporary', 'internship', 'freelance'
      )
    )
    or (
      _workplace_mode is not null
      and _workplace_mode not in ('on_site', 'hybrid', 'remote')
    )
  then
    raise exception using
      errcode = '22023',
      message = 'Invalid public job search filters.';
  end if;

  v_like_query := '%' ||
    pg_catalog.replace(
      pg_catalog.replace(
        pg_catalog.replace(v_query, E'\\', E'\\\\'),
        '%',
        E'\\%'
      ),
      '_',
      E'\\_'
    ) || '%';

  with filtered_jobs as materialized (
    select
      j.id,
      j.company_id,
      j.title,
      j.slug,
      j.summary,
      j.description,
      j.requirements,
      j.responsibilities,
      j.job_type,
      j.workplace_mode,
      j.district,
      j.work_location_address,
      j.application_contact_name,
      j.application_contact_phone,
      j.application_contact_email,
      j.application_url,
      j.application_instructions,
      j.published_at,
      j.expires_at,
      case
        when j.publication_source = 'platform' then j.updated_at
        else coalesce(
          source_import.source_updated_at,
          source_import.source_published_at,
          j.published_at
        )
      end as modified_at,
      j.publication_source,
      source_import.source as source_site,
      source_import.source_job_id,
      c.name as company_name,
      c.slug as company_slug,
      c.profile_description as company_profile_description,
      c.categories as company_categories,
      c.website as company_website,
      c.municipality as company_municipality,
      c.phone as company_phone,
      c.public_email as company_public_email,
      c.address as company_address,
      c.source_profile_url as company_source_profile_url,
      case
        when j.publication_source = 'source_site' then c.logo_url
        when j.publication_source = 'platform'
          and c.verification_status = 'verified' then c.verified_logo_url
        else null
      end as company_logo_url
    from public.jobs as j
    join public.companies as c on c.id = j.company_id
    left join public.job_source_imports as source_import
      on source_import.job_id = j.id
    where j.status = 'published'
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
      )
      and (_district is null or j.district = _district)
      and (_job_type is null or j.job_type = _job_type)
      and (_workplace_mode is null or j.workplace_mode = _workplace_mode)
      and (
        v_query = ''
        or j.search_vector @@ pg_catalog.websearch_to_tsquery(
          'public.job_search_unaccent'::pg_catalog.regconfig,
          v_query
        )
        or c.name ilike v_like_query escape E'\\'
      )
  ),
  result_count as (
    select pg_catalog.count(*) as total_count
    from filtered_jobs
  ),
  ordered_jobs as (
    select
      f.*,
      pg_catalog.row_number() over (
        order by f.published_at desc, f.id desc
      ) as row_number
    from filtered_jobs as f
  ),
  page_jobs as (
    select o.*
    from ordered_jobs as o
    cross join result_count as c
    where o.row_number > (
      least(
        _page,
        greatest(
          1,
          pg_catalog.ceil(c.total_count::numeric / 20)::integer
        )
      ) - 1
    ) * 20
      and o.row_number <= least(
        _page,
        greatest(
          1,
          pg_catalog.ceil(c.total_count::numeric / 20)::integer
        )
      ) * 20
  )
  select pg_catalog.jsonb_build_object(
    'jobs',
    coalesce(
      (
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', p.id,
            'company_id', p.company_id,
            'title', p.title,
            'slug', p.slug,
            'summary',
              case
                when v_can_view_employer_contacts then p.summary
                else public.redact_unregistered_job_contacts(p.summary)
              end,
            'job_type', p.job_type,
            'workplace_mode', p.workplace_mode,
            'district', p.district,
            -- Exact worksite addresses and application channels follow the same
            -- active-candidate visibility boundary as employer contact details.
            'work_location_address',
              case when v_can_view_employer_contacts then p.work_location_address else null end,
            'application_contact_name',
              case when v_can_view_employer_contacts then p.application_contact_name else null end,
            'application_contact_phone',
              case when v_can_view_employer_contacts then p.application_contact_phone else null end,
            'application_contact_email',
              case when v_can_view_employer_contacts then p.application_contact_email else null end,
            'application_url',
              case when v_can_view_employer_contacts then p.application_url else null end,
            'application_instructions',
              case when v_can_view_employer_contacts then p.application_instructions else null end,
            'published_at', p.published_at,
            'expires_at', p.expires_at,
            'modified_at', p.modified_at,
            'publication_source', p.publication_source,
            'source_site', p.source_site,
            'source_listing_url',
              case
                when p.source_site = 'iskibris'
                  and p.source_job_id ~ '^[0-9]{1,18}$'
                  then 'https://www.iskibris.com/jobs/' || p.source_job_id
                when p.source_site = 'isbulkibris'
                  and p.source_job_id ~
                    '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  then 'https://isbulkibris.com/jobs/' || p.source_job_id
                else null
              end,
            'company', pg_catalog.jsonb_build_object(
              'id', p.company_id,
              'name', p.company_name,
              'slug', p.company_slug,
              'profile_description',
                nullif(
                  case
                    when v_can_view_employer_contacts then p.company_profile_description
                    else public.redact_unregistered_job_contacts(p.company_profile_description)
                  end,
                  ''
                ),
              'categories', p.company_categories,
              'website', p.company_website,
              'municipality', p.company_municipality,
              'phone',
                case when v_can_view_employer_contacts then p.company_phone else null end,
              'public_email',
                case when v_can_view_employer_contacts then p.company_public_email else null end,
              'address',
                case when v_can_view_employer_contacts then p.company_address else null end,
              'source_profile_url',
                case
                  when p.publication_source = 'source_site'
                    then p.company_source_profile_url
                  else null
                end,
              'logo_url', p.company_logo_url
            )
          )
          order by p.published_at desc, p.id desc
        )
        from page_jobs as p
      ),
      '[]'::jsonb
    ),
    'total', c.total_count,
    'page',
    least(
      _page,
      greatest(
        1,
        pg_catalog.ceil(c.total_count::numeric / 20)::integer
      )
    ),
    'pageSize', 20
  )
  into v_result
  from result_count as c;

  return v_result;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.get_public_job_details(_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_can_view_employer_contacts boolean := false;
  v_result jsonb;
begin
  v_can_view_employer_contacts := public.can_view_employer_contacts();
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
        when v_can_view_employer_contacts then j.summary
        else public.redact_unregistered_job_contacts(j.summary)
      end,
    'description',
      case
        when v_can_view_employer_contacts then j.description
        else public.redact_unregistered_job_contacts(j.description)
      end,
    'requirements',
      case
        when v_can_view_employer_contacts then j.requirements
        else public.redact_unregistered_job_contacts(j.requirements)
      end,
    'responsibilities',
      case
        when v_can_view_employer_contacts then j.responsibilities
        else public.redact_unregistered_job_contacts(j.responsibilities)
      end,
    'job_type', j.job_type,
    'workplace_mode', j.workplace_mode,
    'district', j.district,
    'work_location_address', j.work_location_address,
    'application_contact_name', j.application_contact_name,
    'application_contact_phone', j.application_contact_phone,
    'application_contact_email', j.application_contact_email,
    'application_url', j.application_url,
    'application_instructions', j.application_instructions,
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
        case when v_can_view_employer_contacts then c.phone else null end,
      'public_email',
        case when v_can_view_employer_contacts then c.public_email else null end,
      'address',
        case when v_can_view_employer_contacts then c.address else null end,
      'profile_description',
        nullif(
          case
            when v_can_view_employer_contacts then c.profile_description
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
          when j.publication_source = 'platform'
            and c.verification_status = 'verified' then c.verified_logo_url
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
$function$
;

-- Company phone fields are reserved for official corporate channels.
-- Recruitment poster contacts are stored on the individual job instead.
update public.companies
set website = 'https://www.adadil.online/',
    phone = '0 850 888 0 238',
    address = 'Girne: İstanbul Sokak No:3; Lefkoşa: Dereboyu, Burger King üstü',
    municipality = null,
    verified_logo_url = 'https://static.wixstatic.com/media/a3c153_b79a53f203ca4892958a2fe6e0c9a822~mv2.png/v1/fill/w_58%2Ch_74%2Cal_c%2Cq_85%2Cusm_0.66_1.00_0.01%2Cenc_avif%2Cquality_auto/a3c153_b79a53f203ca4892958a2fe6e0c9a822~mv2.png',
    updated_at = pg_catalog.now()
where slug = 'ada-dil';

update public.companies
set name = 'AgriTech Trading Ltd. (AgriMar Süpermarket)',
    website = 'https://www.agritechtradingltd.com/',
    phone = '+90 548 868 27 46',
    public_email = null,
    address = 'Dila Dükkanları No:1, Güzelyurt–Kalkanlı Caddesi, Güzelyurt, KKTC',
    municipality = 'Güzelyurt',
    profile_description = 'AgriTech Trading Ltd. şirketinin AgriMar Süpermarket markası. Kaynak ilanlarda kasiyer, raf, depo ve muhasebe pozisyonları yer alıyor.',
    updated_at = pg_catalog.now()
where slug = 'agrimar-supermarket';

update public.companies
set address = '130 Girne Caddesi, Lefkoşa, KKTC',
    municipality = 'Lefkoşa',
    website = 'https://www.akfinansbank.com.tr/',
    updated_at = pg_catalog.now()
where slug = 'akfinans-bank-ltd';

update public.companies
set phone = null,
    public_email = null,
    updated_at = pg_catalog.now()
where slug in (
  'burj-guzellik-merkezi',
  'dortyol-isletmesi-unvan-teyidi-gerekli',
  'ercan-havalimani-kafe-restoran-isvereni-unvan-teyidi',
  'girne-ozel-hane-isvereni-kimlik-teyidi',
  'girne-sosyal-medya-isvereni-unvan-teyidi',
  'kacar-motors-cyp',
  'lefkosa-aluminyum-isvereni-unvan-teyidi',
  'lefkosa-kafeterya-isvereni-unvan-teyidi',
  'viral-hair-club'
);

update public.companies
set website = 'https://www.ozokgroup.com/',
    address = 'Mağusa Anayolu Üzeri, Haspolat Kavşağı, Özok Hyundai Plaza, Lefkoşa, KKTC',
    municipality = 'Lefkoşa',
    phone = '+90 (392) 444 90 09',
    verified_logo_url = 'https://www.ozokgroup.com/images/ozok-logo.png',
    updated_at = pg_catalog.now()
where slug = 'alasia-ozok-group-isveren-tuzel-kisilik-teyidi';

-- Exact worksite and job-specific application channels are independent of
-- company HQ details and only populated when supported by the poster or official site.
update public.jobs set
  work_location_address = 'Girne: İstanbul Sokak No:3; Lefkoşa: Dereboyu, Burger King üstü. İlanda hangi şubede görevlendirme yapılacağı belirtilmemiştir; online ders seçeneği de vardır.',
  workplace_mode = 'unspecified',
  application_contact_name = 'Ada Dil işe alım',
  application_contact_phone = '0548 885 48 48',
  application_instructions = 'Kaynak afişte CV başvurusu için bu telefon numarası belirtilmiştir.'
where slug in ('ingilizce-ogretmeni-ada-dil','ingilizce-ogretmeni-tam-zamanli-ada-dil');

update public.jobs set
  work_location_address = '62C5+FG, Kalkanlı Caddesi, AgriMar Süpermarket, Kalkanlı, Güzelyurt 99750, KKTC',
  application_contact_name = 'AgriMar işe alım',
  application_contact_phone = '0546 998 90 09',
  application_contact_email = 'ibrahim@agritechtradingltd.com',
  application_instructions = 'Kaynak işe alım afişinde başvuru için telefon ve e-posta iletişim kanalı verilmiştir.'
where slug in (
  'kasiyer-agrimar-supermarket',
  'raf-personeli-agrimar-supermarket',
  'depo-personeli-agrimar-supermarket',
  'muhasebe-personeli-agrimar-supermarket'
);

update public.jobs set work_location_address = '130 Girne Caddesi, Lefkoşa, KKTC'
where slug = 'sube-sefi-banka-memuru-lefkosa-akfinans-bank';

update public.jobs set work_location_address = 'Girne Merkez Şubesi, Girne, KKTC'
where slug = 'banka-memuru-girne-akfinans-bank';

update public.jobs set
  work_location_address = 'Çatalköy, Girne, KKTC',
  application_contact_name = 'Burj Güzellik Merkezi',
  application_contact_phone = '0533 856 92 02',
  application_instructions = 'Kaynak ilanda bilgi ve başvuru için WhatsApp üzerinden mesaj gönderilmesi istenmiştir.'
where slug = 'manikur-pedikur-uzmani-burj-guzellik';

update public.jobs set
  work_location_address = 'Dörtyol, Gazimağusa, KKTC',
  application_contact_phone = null,
  application_instructions = 'İlan paylaşımı Dörtyol konumunu belirtir; işverenin resmî unvanı ve başvuru hattı, numaranın başka bir işletmenin KKTC şube numarasıyla eşleşmesi nedeniyle doğrulama beklemektedir.'
where slug = 'isletme-yoneticisi-dortyol';

update public.jobs set
  work_location_address = 'Ercan Havalimanı terminali, Lefkoşa, KKTC',
  application_contact_name = 'MÜNHAL Kıbrıs (ilan yayımlayıcısı; işveren değil)',
  application_contact_phone = '0533 857 58 58',
  application_instructions = 'MÜNHAL ilanında fotoğraflı CV’nin WhatsApp üzerinden gönderilmesi istenmektedir. İşveren işletmenin adı kaynak ilanda belirtilmemiştir.'
where slug in ('barista-ercan-havalimani-kafe','asci-ercan-havalimani-kafe');

update public.jobs set
  work_location_address = 'Girne, KKTC',
  application_contact_phone = '0533 880 88 05',
  application_instructions = 'Kaynak ilanda WhatsApp üzerinden iletişim kurulması istenmiştir. Özel hane işvereninin adı ve açık adresi kamuya açıklanmamıştır.'
where slug = 'rusca-bilen-yatili-ev-yardimcisi-girne';

update public.jobs set
  work_location_address = 'Girne Merkez, Girne, KKTC',
  application_contact_phone = '+90 548 883 82 42',
  application_instructions = 'Kaynak ilanda CV için belirtilen numaraya WhatsApp üzerinden ulaşılması istenmiştir. İşverenin resmî unvanı doğrulama beklemektedir.'
where slug = 'sosyal-medya-uzmani-girne-isveren-teyit';

update public.jobs set
  work_location_address = 'Gönyeli, Lefkoşa, KKTC',
  application_contact_phone = null,
  application_instructions = 'Kaynak paylaşımında yalnızca “No” etiketiyle bir numara yer aldığından bunun başvuru hattı olduğu doğrulanmamış; adaylara gösterilmez.'
where slug = 'sarkuteri-personeli-gonyeli-isveren-teyit';

update public.jobs set
  work_location_address = 'Minareliköy, Lefkoşa, KKTC',
  application_contact_phone = null
where slug in ('yemek-meze-hazirlik-personeli-minarelikoy','sarkuteri-personeli-minarelikoy');

update public.jobs set workplace_mode = 'unspecified'
where slug in (
  'sekreter-insaat-sirketi-unvan-teyidi',
  'temizlik-gorevlisi-insaat-sirketi-unvan-teyidi',
  'cocuk-bakim-personeli-insaat-sirketi-unvan-teyidi',
  'ehliyetli-surucu-insaat-sirketi-unvan-teyidi',
  'guvenlik-gorevlisi-insaat-sirketi-unvan-teyidi',
  'cay-kahve-servis-personeli-insaat-sirketi-unvan-teyidi'
);

update public.jobs set
  work_location_address = '3. Cadde, Organize Sanayi Bölgesi, Gazimağusa, KKTC',
  application_contact_name = 'Kaçar Motors Cyp işe alım',
  application_contact_phone = '0542 857 77 98',
  application_instructions = 'Kaynak münhal afişinde bu numara iletişim ve başvuru kanalı olarak verilmiştir.'
where slug = 'on-muhasebe-personeli-kacar-motors';

update public.jobs set
  work_location_address = 'Lefkoşa, KKTC (işyerinin açık adresi kaynak ilanda belirtilmemiştir)',
  application_contact_phone = '0533 843 18 20',
  application_instructions = 'Kaynak ilanda telefon/WhatsApp başvuru iletişim bilgisi verilmiştir.'
where slug = 'aluminyum-ustasi-lefkosa-isveren-teyit';

update public.jobs set
  work_location_address = 'Lefkoşa, KKTC (kafeteryanın açık adresi kaynak ilanda belirtilmemiştir)',
  application_contact_phone = '0542 868 51 97',
  application_instructions = 'CV ve referans bilgilerinizi WhatsApp üzerinden 0542 868 51 97 veya 0542 851 51 97 numaralarına gönderin.'
where slug = 'asci-lefkosa-kafeterya-isveren-teyit';

update public.jobs set
  work_location_address = 'Haspolat 9002 Sokak No:2, Haspolat, Lefkoşa, KKTC',
  application_contact_name = 'Mida Gıda Ltd. işe alım',
  application_contact_phone = '0548 829 71 74',
  application_contact_email = 'infomida@midagida.com',
  application_instructions = 'Kaynak ilanda adaylardan detaylı CV’nin infomida@midagida.com adresine gönderilmesi veya afişteki WhatsApp numarasından başvuru yapılması istenmiştir. İlan tarihi eski olduğundan pozisyonun güncelliği işveren tarafından teyit edilmelidir.'
where slug = 'grafik-tasarim-uzmani-mida-gida';

update public.jobs set
  work_location_address = 'Girne ofisi: Ecevit Caddesi, Ata Tower, Kat:7, Daire:720, Hirondel Çemberi, Girne, KKTC',
  application_contact_name = 'Taşkın Homes',
  application_contact_phone = '+90 533 885 65 45',
  application_instructions = 'Kaynak ilanda Girne irtibat telefonu belirtilmiştir; şirketin resmî iletişim sayfasıyla eşleşmektedir.'
where slug = 'yonetici-asistani-girne-isveren-teyit';

update public.jobs set
  work_location_address = 'Girne Merkez, Girne, KKTC',
  application_contact_name = 'Viral Hair Club işe alım',
  application_contact_phone = '0542 875 07 89',
  application_instructions = 'Kaynak işe alım afişinde iletişim numarası verilmiştir. Sokak adresi afişte yayımlanmamıştır.'
where slug in ('erkek-kuaforu-viral-hair-club','kuafor-asistani-viral-hair-club');

update public.jobs set
  work_location_address = null,
  application_contact_phone = null
where slug in (
  'grafik-tasarim-uzmani-alasia-ozok-group',
  'mobilya-aluminyum-ustasi-yeni-cag',
  'mobilya-atolyesi-personeli-vasifli-vasifsiz'
);

update public.jobs set
  application_url = 'https://www.ozokkariyer.com/',
  application_instructions = 'Özok Group, iş başvurularının özgeçmiş ile resmî Özok Kariyer kanalı üzerinden iletilmesini önerir. Bu pozisyonun hangi grup şirketinde/işyerinde olduğu ilanda belirtilmemiştir.'
where slug = 'grafik-tasarim-uzmani-alasia-ozok-group';


-- Keep the detail-page RPC aligned with the search projection. The new
-- exact worksite and application channels are visible only to active candidate
-- workspaces, never to anonymous or employer-mode sessions.
create or replace function public.get_public_job_details(_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $
declare
  v_actor_id uuid := (select auth.uid());
  v_can_view_employer_contacts boolean := false;
  v_result jsonb;
begin
  v_can_view_employer_contacts := public.can_view_employer_contacts();
  if _slug is null
    or pg_catalog.char_length(_slug) not between 2 and 100
    or _slug !~ '^[a-z0-9]+(-[a-z0-9]+)*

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
        when v_can_view_employer_contacts then j.summary
        else public.redact_unregistered_job_contacts(j.summary)
      end,
    'description',
      case
        when v_can_view_employer_contacts then j.description
        else public.redact_unregistered_job_contacts(j.description)
      end,
    'requirements',
      case
        when v_can_view_employer_contacts then j.requirements
        else public.redact_unregistered_job_contacts(j.requirements)
      end,
    'responsibilities',
      case
        when v_can_view_employer_contacts then j.responsibilities
        else public.redact_unregistered_job_contacts(j.responsibilities)
      end,
    'job_type', j.job_type,
    'workplace_mode', j.workplace_mode,
    'district', j.district,
    'work_location_address',
      case when v_can_view_employer_contacts then j.work_location_address else null end,
    'application_contact_name',
      case when v_can_view_employer_contacts then j.application_contact_name else null end,
    'application_contact_phone',
      case when v_can_view_employer_contacts then j.application_contact_phone else null end,
    'application_contact_email',
      case when v_can_view_employer_contacts then j.application_contact_email else null end,
    'application_url',
      case when v_can_view_employer_contacts then j.application_url else null end,
    'application_instructions',
      case when v_can_view_employer_contacts then j.application_instructions else null end,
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
          and source_import.source_job_id ~ '^[0-9]{1,18}

          then 'https://www.iskibris.com/jobs/' || source_import.source_job_id
        when source_import.source = 'isbulkibris'
          and source_import.source_job_id ~
            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}

          then 'https://isbulkibris.com/jobs/' || source_import.source_job_id
        else null
      end,
    'company', pg_catalog.jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'slug', c.slug,
      'phone',
        case when v_can_view_employer_contacts then c.phone else null end,
      'public_email',
        case when v_can_view_employer_contacts then c.public_email else null end,
      'address',
        case when v_can_view_employer_contacts then c.address else null end,
      'profile_description',
        nullif(
          case
            when v_can_view_employer_contacts then c.profile_description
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
          when j.publication_source = 'platform'
            and c.verification_status = 'verified' then c.verified_logo_url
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
$;

commit;
