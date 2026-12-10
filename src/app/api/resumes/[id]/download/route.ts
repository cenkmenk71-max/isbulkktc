import { createSupabaseServiceClient } from "@/server/db/supabase-server"
import { getCurrentUser } from "@/server/auth/session"

export const dynamic = 'force-dynamic'

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const user = await getCurrentUser()

  if (!user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const supabase = createSupabaseServiceClient()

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

  if (resume.candidate_id !== user.id) {
    return new Response(JSON.stringify({ error: 'Unauthorized: You do not own this resume' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const { data, error: downloadError } = await supabase.storage
    .from(resume.storage_bucket || 'resumes')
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