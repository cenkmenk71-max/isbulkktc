create or replace function public.admin_list_payment_instruction_versions()
returns table (
  id uuid,
  beneficiary_name text,
  bank_name text,
  iban_restricted_value text,
  currency text,
  instructions text,
  active_from timestamptz,
  active_to timestamptz,
  created_by uuid,
  created_at timestamptz,
  is_active boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.has_platform_role('platform_admin') then
    raise exception 'An active, MFA-verified platform administrator is required.'
      using errcode = '42501';
  end if;
  return query
    select instruction.id, instruction.beneficiary_name, instruction.bank_name,
           instruction.iban_restricted_value, instruction.currency, instruction.instructions,
           instruction.active_from, instruction.active_to, instruction.created_by,
           instruction.created_at,
           (instruction.active_from <= pg_catalog.now()
             and (instruction.active_to is null or instruction.active_to > pg_catalog.now())) as is_active
    from public.payment_instruction_versions instruction
    order by instruction.active_from desc, instruction.created_at desc;
end;
$function$;
revoke all on function public.admin_list_payment_instruction_versions() from public, anon, authenticated;
grant execute on function public.admin_list_payment_instruction_versions() to authenticated;
