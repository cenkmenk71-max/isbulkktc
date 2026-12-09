import { createSupabaseServiceClient } from '@/src/server/db/supabase-server'

export async function getCandidateResumes(userId: string) {
  const supabase = createSupabaseServiceClient()

  const { data: resumes, error } = await supabase
    .from('resumes')
    .select('id, candidate_id, title, original_filename, storage_path, file_size, mime_type, display_order, created_at')
    .eq('candidate_id', userId)
    .order('display_order', { ascending: true })

  if (error) {
    throw new Error(`Failed to fetch resumes: ${error.message}`)
  }

  return resumes || []
}

export async function getCandidateResumeById(resumeId: string) {
  const supabase = createSupabaseServiceClient()

  const { data: resume, error } = await supabase
    .from('resumes')
    .select('*')
    .eq('id', resumeId)
    .single()

  if (error) {
    throw new Error(`Failed to fetch resume: ${error.message}`)
  }

  return resume
}