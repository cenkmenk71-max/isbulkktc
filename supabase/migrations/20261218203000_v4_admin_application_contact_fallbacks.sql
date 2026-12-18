-- Route admin-published applications through the contact channels already
-- shown on the listing/company profile. WhatsApp Business API remains opt-in
-- and separate; when it is not configured, candidates can complete a
-- candidate-initiated wa.me handoff using a short-lived signed CV URL.

begin;

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.apply_to_job(uuid,text,boolean,uuid,boolean)'::pg_catalog.regprocedure
  );

  v_old := $old$  v_whatsapp_opted_in boolean;$old$;
  v_new := $new$  v_whatsapp_opted_in boolean;
  v_meta_whatsapp_phone text;
  v_meta_whatsapp_opted_in boolean;$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not extend the application delivery function variables.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old$    recipient.recipient_email,
    recipient.recipient_whatsapp_phone,
    (
      recipient.whatsapp_opt_in_confirmed_at is not null
      and recipient.whatsapp_opt_in_confirmed_by is not null
    )$old$;
  v_new := $new$    coalesce(
      recipient.recipient_email,
      j.application_contact_email,
      c.public_email
    ),
    coalesce(
      recipient.recipient_whatsapp_phone,
      j.application_contact_phone,
      c.phone
    ),
    (
      (
        recipient.recipient_whatsapp_phone is not null
        and recipient.whatsapp_opt_in_confirmed_at is not null
        and recipient.whatsapp_opt_in_confirmed_by is not null
      )
      or j.application_contact_phone is not null
      or c.phone is not null
    ),
    recipient.recipient_whatsapp_phone,
    (
      recipient.recipient_whatsapp_phone is not null
      and recipient.whatsapp_opt_in_confirmed_at is not null
      and recipient.whatsapp_opt_in_confirmed_by is not null
    )$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not add public listing contact fallbacks to application delivery.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old$    v_recipient_email,
    v_phone,
    v_whatsapp_opted_in
  from public.jobs j$old$;
  v_new := $new$    v_recipient_email,
    v_phone,
    v_whatsapp_opted_in,
    v_meta_whatsapp_phone,
    v_meta_whatsapp_opted_in
  from public.jobs j$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not bind the new application delivery variables.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old$    if v_phone is not null and v_whatsapp_opted_in
       and not public.is_whatsapp_application_delivery_enabled()
       and v_recipient_email is null then
      raise exception 'WhatsApp delivery is not enabled for this platform.'
        using errcode = '22023';
    end if;
$old$;
  if pg_catalog.strpos(v_definition, v_old) > 0 then
    v_definition := pg_catalog.replace(v_definition, v_old, '');
  end if;

  v_old := 'and v_whatsapp_opted_in and public.is_whatsapp_application_delivery_enabled()';
  v_new := 'and v_whatsapp_opted_in';
  v_definition := pg_catalog.replace(v_definition, v_old, v_new);

  v_old := $old$    if _allow_whatsapp_delivery and v_phone is not null and v_whatsapp_opted_in
       and public.is_whatsapp_application_delivery_enabled() then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_phone);
    end if;$old$;
  v_new := $new$    if _allow_whatsapp_delivery
       and v_meta_whatsapp_phone is not null
       and v_meta_whatsapp_opted_in
       and public.is_whatsapp_application_delivery_enabled() then
      insert into public.direct_application_whatsapp_outbox(application_id, recipient_phone)
      values (v_application_id, v_meta_whatsapp_phone);
    end if;$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not separate WhatsApp Business delivery from candidate handoff.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  execute v_definition;
end;
$migration$;

-- A consented candidate-initiated WhatsApp handoff is not an API delivery.
-- Keep it visibly pending until the candidate sends the prepared WhatsApp
-- message; never report it as sent/delivered by the platform.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.list_my_applications()'::pg_catalog.regprocedure
  );
  v_old := $old$        when a.resume_id is null then 'resume_missing'
        else 'not_configured'
      end$old$;
  v_new := $new$        when a.resume_id is null then 'resume_missing'
        else 'handoff_required'
      end$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not update the candidate WhatsApp handoff status.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end;
$migration$;

-- Public job details expose only availability booleans. Private admin
-- recipients remain in the private table and are never returned to candidates.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'public.get_public_job_details(text)'::pg_catalog.regprocedure
  );

  v_old := $old$    'email_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_email is not null
    ),$old$;
  v_new := $new$    'email_application_available', (
      exists (
        select 1
        from public.admin_job_application_recipients recipient
        where recipient.job_id = j.id
          and recipient.recipient_email is not null
      )
      or (
        (j.admin_published or j.admin_application_delivery)
        and not exists (
          select 1
          from public.company_members member
          where member.company_id = j.company_id
            and member.status = 'active'
            and member.membership_role in ('owner','recruiter')
        )
        and (j.application_contact_email is not null or c.public_email is not null)
      )
    ),$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose admin listing e-mail availability.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old$    'whatsapp_application_available', exists (
      select 1
      from public.admin_job_application_recipients recipient
      where recipient.job_id = j.id
        and recipient.recipient_whatsapp_phone is not null
        and recipient.whatsapp_opt_in_confirmed_at is not null
        and public.is_whatsapp_application_delivery_enabled()
    ),$old$;
  v_new := $new$    'whatsapp_application_available', (
      exists (
        select 1
        from public.admin_job_application_recipients recipient
        where recipient.job_id = j.id
          and recipient.recipient_whatsapp_phone is not null
          and recipient.whatsapp_opt_in_confirmed_at is not null
          and public.is_whatsapp_application_delivery_enabled()
      )
      or (
        (j.admin_published or j.admin_application_delivery)
        and not exists (
          select 1
          from public.company_members member
          where member.company_id = j.company_id
            and member.status = 'active'
            and member.membership_role in ('owner','recruiter')
        )
        and coalesce(j.application_contact_phone, c.phone) is not null
      )
    ),$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose admin listing WhatsApp handoff availability.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;
  execute v_definition;

  v_definition := pg_catalog.pg_get_functiondef(
    'public.search_public_jobs(text,text,text,text,integer)'::pg_catalog.regprocedure
  );

  v_old := $old$            'email_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_email is not null
            ),$old$;
  v_new := $new$            'email_application_available', (
              exists (
                select 1
                from public.admin_job_application_recipients recipient
                where recipient.job_id = p.id
                  and recipient.recipient_email is not null
              )
              or (
                (p.admin_published or p.admin_application_delivery)
                and not exists (
                  select 1
                  from public.company_members member
                  where member.company_id = p.company_id
                    and member.status = 'active'
                    and member.membership_role in ('owner','recruiter')
                )
                and (p.application_contact_email is not null or p.company_public_email is not null)
              )
            ),$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose admin listing e-mail availability in search.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;

  v_old := $old$            'whatsapp_application_available', exists (
              select 1
              from public.admin_job_application_recipients recipient
              where recipient.job_id = p.id
                and recipient.recipient_whatsapp_phone is not null
                and recipient.whatsapp_opt_in_confirmed_at is not null
                and public.is_whatsapp_application_delivery_enabled()
            ),$old$;
  v_new := $new$            'whatsapp_application_available', (
              exists (
                select 1
                from public.admin_job_application_recipients recipient
                where recipient.job_id = p.id
                  and recipient.recipient_whatsapp_phone is not null
                  and recipient.whatsapp_opt_in_confirmed_at is not null
                  and public.is_whatsapp_application_delivery_enabled()
              )
              or (
                (p.admin_published or p.admin_application_delivery)
                and not exists (
                  select 1
                  from public.company_members member
                  where member.company_id = p.company_id
                    and member.status = 'active'
                    and member.membership_role in ('owner','recruiter')
                )
                and coalesce(p.application_contact_phone, p.company_phone) is not null
              )
            ),$new$;
  if pg_catalog.strpos(v_definition, v_new) = 0 then
    if pg_catalog.strpos(v_definition, v_old) = 0 then
      raise exception 'Could not expose admin listing WhatsApp handoff availability in search.';
    end if;
    v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  end if;
  execute v_definition;
end;
$migration$;

comment on function public.apply_to_job(uuid,text,boolean,uuid,boolean) is
  'Candidate application: queues CV e-mail to a configured or published employer contact e-mail; candidate-consented listing phone can use a short-lived signed CV link in a WhatsApp handoff. Meta outbox delivery still requires explicit employer opt-in and enabled provider.';

commit;
