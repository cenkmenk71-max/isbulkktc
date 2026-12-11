import { createSupabaseServerClient } from "@/server/db/supabase-server"
import { getCurrentUser } from "@/server/auth/session"

export const dynamic = 'force-dynamic'

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const user = await getCurrentUser()

  if (!user) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const supabase = await createSupabaseServerClient()

  const { data: resume, error } = await supabase
    .from('resumes')
    .select('id, candidate_id, original_filename, storage_path, storage_bucket')
    .eq('id', id)
    .single()

  if (!resume) {
    return new Response(JSON.stringify({ error: 'Resume not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const isOwner = resume.candidate_id === user.id;
  let isEmployer = false;

  if (!isOwner) {
    const applicationId = new URL(request.url).searchParams.get("applicationId");

    const { data: membership } = await supabase
      .from("company_members")
      .select("company_id")
      .eq("user_id", user.id)
      .single();

    if (membership && applicationId) {
      const { data: application } = await supabase
        .from("applications")
        .select("job_id, resume_id")
        .eq("id", applicationId)
        .eq("resume_id", id)
        .single();

      if (application && application.resume_id === id) {
        const { data: job } = await supabase
          .from("jobs")
          .select("company_id")
          .eq("id", application.job_id)
          .single();

        if (job && job.company_id === membership.company_id) {
          isEmployer = true;
        }
      }
    }
  }

  if (!isOwner && !isEmployer) {
    return new Response(JSON.stringify({ error: 'Forbidden: You do not own this resume' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  if (isOwner) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('status')
      .eq('id', user.id)
      .single()

    if (profile?.status === 'suspended') {
      return new Response(JSON.stringify({ error: 'Forbidden: account suspended' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })
    }
  }

  const { data, error: downloadError } = await supabase.storage
    .from(resume.storage_bucket || 'private-resumes')
    .download(resume.storage_path)

  if (downloadError || !data) {
    return new Response(JSON.stringify({ error: 'File not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const sanitizedFileName = sanitizeFileName(resume.original_filename)

  return new Response(data as BodyInit, {
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/pdf',
      'Content-Disposition': buildContentDisposition(sanitizedFileName),
    },
  })
}

function sanitizeFileName(filename: string): string {
  return filename
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/["\\]/g, '')
    .replace(/\//g, '_')
    .replace(/\\/g, '_')
    .trim()
}

function buildContentDisposition(filename: string): string {
  const sanitized = sanitizeFileName(filename)
  const asciiFallback = encodeURIComponent(sanitized).replace(/%20/g, ' ')
  const utf8Value = encodeURIComponent(sanitized)
  return `attachment; filename="${sanitized}"; filename*=UTF-8''${utf8Value}`
}