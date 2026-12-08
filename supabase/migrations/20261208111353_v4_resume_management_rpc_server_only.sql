begin;

revoke all on function public.delete_candidate_resume(uuid)
	from public, anon, authenticated;
revoke all on function public.update_resume_title(uuid, text)
	from public, anon, authenticated;
revoke all on function public.reorder_candidate_resumes(uuid[])
	from public, anon, authenticated;

commit;
