begin;
select plan(18);
select ok(not has_table_privilege('anon','public.employer_prospects','SELECT'),'anon cannot read prospects');
select ok(not has_table_privilege('authenticated','public.employer_prospects','SELECT'),'authenticated cannot read prospects directly');
select ok(not has_table_privilege('authenticated','public.employer_prospects','UPDATE'),'authenticated cannot update prospects directly');
select ok(not has_table_privilege('anon','public.employer_prospect_events','SELECT'),'anon cannot read prospect events');
select ok(not has_table_privilege('authenticated','public.employer_prospect_events','SELECT'),'authenticated cannot read prospect events directly');
select ok(has_function_privilege('authenticated','public.admin_list_employer_prospects()','EXECUTE'),'authenticated can invoke guarded list RPC');
select ok(not has_function_privilege('anon','public.admin_list_employer_prospects()','EXECUTE'),'anon cannot invoke list RPC');
select ok(not has_function_privilege('anon','public.admin_update_employer_prospect(text,text,text)','EXECUTE'),'anon cannot invoke update RPC');
select is((select count(*)::integer from public.employer_prospects),7,'seven unique source records seeded');
select is((select source_pages from public.employer_prospects where source_key='narin-eatery-lefkosa'),array[1,2,9],'Narin duplicate posts consolidated with source pages preserved');
select is((select phone from public.employer_prospects where source_key='narin-eatery-lefkosa'),'0548 895 30 33','Narin PDF phone exact');
select is((select phone from public.employer_prospects where source_key='luna-chicken-komi'),'0555 027 31 31','Luna Chicken PDF phone exact');
select is((select phone from public.employer_prospects where source_key='pidecy-girne'),'+90 548 877 4141','PideCY PDF phone exact');
select is((select email from public.employer_prospects where source_key='kti-koop-secretary'),'info@kti-koop.com','KTI-KOOP PDF email exact');
select is((select record_kind from public.employer_prospects where source_key='munhal-kibris-sales-consultant'),'recruitment_channel','Münhal Kıbrıs is a recruitment channel, not the unnamed employer');
select ok((select phone is null from public.employer_prospects where source_key='mado-lefkosa-dereboyu'),'MADO phone is not invented');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"84000000-0000-4000-8000-000000000099","role":"authenticated","aal":"aal1"}';
select throws_ok(
 $select public.admin_list_employer_prospects()$,
 '42501', null, 'an AAL1 session without an active admin profile cannot read the queue'
);
select throws_ok(
 $select public.admin_update_employer_prospect('narin-eatery-lefkosa','contacted',null)$,
 '42501', null, 'an AAL1 session cannot change a prospect status'
);
reset role;

select * from finish();
rollback;