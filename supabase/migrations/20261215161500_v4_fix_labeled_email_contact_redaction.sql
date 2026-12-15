begin;

-- Keep e-mail labels intact so the complete address is redacted by the e-mail
-- matcher below; treating "E-posta:" as a generic phone/contact label first
-- truncated addresses at the first dot (e.g. ".test").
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
            '(^|[^[:alnum:]_])((İletişim([[:space:]]+ve[[:space:]]+başvuru)?|Başvuru([[:space:]]+Tel)?|WhatsApp([[:space:]]+CV)?([[:space:]]+Başvuru)?|Telefon([[:space:]]+numarası)?|Tel\.?|GSM|Phone([[:space:]]+number)?|Telephone|Call)[[:space:]]*[:：-][[:space:]]*)[^;.!?\r\n]+',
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

commit;
