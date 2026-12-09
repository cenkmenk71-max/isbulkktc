import { createSupabaseServiceClient } from '@/src/server/db/supabase-server'
import { createClient } from '@supabase/supabase-js'
import { getCurrentUser } from '@/server/auth/session'
import { CVUploadSchema } from './resume-schemas'

export async function registerCandidateResume(file: File, candidateProfileId: string) {
  const user = await getCurrentUser()
  if (!user) {
    throw new Error('Unauthorized: You must be logged in to upload a CV')
  }

  const MAX_FILE_SIZE = 25 * 1024 * 1024
  if (file.size <= 0 || file.size > MAX_FILE_SIZE) {
    throw new Error('File size must be between 0 and 25MB')
  }

  if (file.type !== 'application/pdf') {
    throw new Error('Only PDF files are allowed')
  }

  const bytes = await file.arrayBuffer()
  const header = new Uint8Array(bytes.slice(0, 5))
  const signature = new TextDecoder().decode(header)
  if (signature !== '%PDF-') {
    throw new Error('Invalid PDF file. File must be a valid PDF document.')
  }

  const storagePath = `${user.id}/${crypto.randomUUID()}.pdf`

  const supabase = createSupabaseServiceClient()
  const { data, error } = await supabase.storage
    .from('resumes')
    .upload(storagePath, bytes, {
      contentType: 'application/pdf',
      cacheControl: '3600',
    })

  if (error) {
    throw new Error(`Failed to upload CV: ${error.message}`)
  }

  const parsed = CVUploadSchema.parse({
    storagePath,
    originalFilename: file.name.trim(),
    fileSizeBytes: bytes.byteLength,
    mimeType: 'application/pdf',
    pageCount: null,
  })

  const { data: resumeData, error: dbError } = await supabase
    .from('resumes')
    .insert([parsed])
    .select()
    .single()

  if (dbError) {
    await supabase.storage.from('resumes').remove([storagePath])
    throw new Error(`Failed to register CV: ${dbError.message}`)
  }

  return { resumeId: resumeData.id, storagePath }
}

export async function updateCandidateResume(resumeId: string, updates: { title?: string; is_primary?: boolean }) {
  const user = await getCurrentUser()
  if (!user) {
    throw new Error('Unauthorized: You must be logged in to update a CV')
  }

  const supabase = createSupabaseServiceClient()

  const { data: existingResume } = await supabase
    .from('resumes')
    .select('id, candidate_id')
    .eq('id', resumeId)
    .single()

  if (!existingResume || existingResume.candidate_id !== user.id) {
    throw new Error('Unauthorized: You do not own this resume')
  }

  const { data, error } = await supabase
    .from('resumes')
    .update(updates)
    .eq('id', resumeId)
    .select()
    .single()

  if (dbError) {
    throw new Error(`Failed to update resume: ${dbError.message}`)
  }

  return data
}

export async function deleteCandidateResume(resumeId: string) {
  const user = await getCurrentUser()
  if (!user) {
    throw new Error('Unauthorized: You must be logged in to delete a CV')
  }

  const supabase = createSupabaseServiceClient()

  const { data: existingResume } = await supabase
    .from('resumes')
    .select('id, candidate_id, storage_path')
    .eq('id', resumeId)
    .single()

  if (!existingResume || existingResume.candidate_id !== user.id) {
    throw new Error('Unauthorized: You do not own this resume')
  }

  await supabase.storage.from('resumes').remove([existingResume.storage_path])

  const { error } = await supabase
    .from('resumes')
    .delete()
    .eq('id', resumeId)

  if (error) {
    throw new Error(`Failed to delete resume: ${error.message}`)
  }

  return { success: true }
}

export async function reorderCandidateResumes(resumeIds: string[]) {
  const user = await getCurrentUser()
  if (!user) {
    throw new Error('Unauthorized: You must be logged in to reorder CVs')
  }

  const supabase = createSupabaseServiceClient()

  const { data: resumes } = await supabase
    .from('resumes')
    .select('id, candidate_id')
    .in('id', resumeIds)

  if (!resumes || resumes.length !== resumeIds.length) {
    throw new Error('One or more resumes not found')
  }

  const unauthorizedResumes = resumes.filter((r) => r.candidate_id !== user.id)
  if (unauthorizedResumes.length > 0) {
    throw new Error('Unauthorized: You do not own all resumes')
  }

  const updates = resumes.map((resume, index) => ({
    id: resume.id,
    display_order: index + 1,
  }))

  const { error } = await supabase
    .from('resumes')
    .upsert(updates)

  if (error) {
    throw new Error(`Failed to reorder resumes: ${error.message}`)
  }

  return { success: true }
}

export { createCandidateResume as registerCandidateResume }