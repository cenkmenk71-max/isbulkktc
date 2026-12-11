import { createSupabaseServerClient } from "@/server/db/supabase-server"
import { createSupabaseServiceClient } from "@/server/db/supabase-server"
import { getCurrentUser } from "@/server/dal/user"
import type { ResumeRow } from "@/features/candidates/resume-schemas"

export async function getCandidateResumes(userId: string): Promise<ResumeRow[]> {
  const supabase = createSupabaseServiceClient()

  const { data: resumes, error } = await supabase
    .from('resumes')
    .select('id, candidate_id, title, original_filename, storage_path, file_size_bytes, mime_type, status, display_order, created_at')
    .eq('candidate_id', userId)
    .order('display_order', { ascending: true })

  if (error) {
    throw new Error(`Failed to fetch resumes: ${error.message}`)
  }

  return (resumes || []) as unknown as ResumeRow[];
}

export async function getApplicationResume(applicationId: string): Promise<ResumeRow | null> {
  const supabase = createSupabaseServiceClient()

  const { data: resume, error } = await supabase
    .from('resumes')
    .select('id, candidate_id, title, original_filename, storage_path, file_size_bytes, mime_type, status, display_order, created_at')
    .eq('id', applicationId)
    .maybeSingle()

  if (error) {
    throw new Error(`Failed to fetch application resume: ${error.message}`)
  }

  return resume as ResumeRow | null;
}

export async function listMyResumes(): Promise<ResumeRow[]> {
  const user = await getCurrentUser();
  if (!user) {
    return [];
  }

  const supabase = await createSupabaseServerClient();
  const { data: resumes, error } = await supabase
    .from("resumes")
    .select("id, candidate_id, title, original_filename, storage_path, file_size_bytes, mime_type, status, display_order, created_at")
    .eq("candidate_id", user.id)
    .order("display_order", { ascending: true });

  if (error) {
    throw new Error(`Failed to fetch resumes: ${error.message}`);
  }

  return (resumes || []) as unknown as ResumeRow[];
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

export async function registerResume({
  storagePath,
  originalFilename,
  fileSizeBytes,
  mimeType,
  pageCount,
}: {
  storagePath: string;
  originalFilename: string;
  fileSizeBytes: number;
  mimeType: string;
  pageCount?: number;
}): Promise<string> {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error("Unauthorized: You must be logged in to register a resume");
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_resume", {
    _candidate_id: user.id,
    _storage_path: storagePath,
    _original_filename: originalFilename,
    _file_size_bytes: fileSizeBytes,
    _mime_type: mimeType,
    _page_count: pageCount ?? null,
  });

  if (error) {
    throw new Error(`Failed to register resume: ${error.message}`);
  }

  return data;
}
