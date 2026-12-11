import { createSupabaseServerClient } from "@/server/db/supabase-server"
import { createSupabaseServiceClient } from "@/server/db/supabase-server"
import { getCurrentUser } from "@/server/dal/user"
import type { ResumeRow } from "@/features/candidates/resume-schemas"
import { isJobCompanyMember } from "@/server/dal/jobs"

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

export type ApplicationResumeDownload = {
  id: string;
  original_filename: string;
};

export async function getApplicationResume(
  applicationId: string,
): Promise<ApplicationResumeDownload | null> {
  const user = await getCurrentUser();
  if (!user || user.status !== "active") return null;

  const supabase = createSupabaseServiceClient();
  const { data: application, error: applicationError } = await supabase
    .from("applications")
    .select("job_id, resume_id")
    .eq("id", applicationId)
    .maybeSingle();

  if (applicationError) {
    throw new Error("The application resume reference could not be loaded.", {
      cause: applicationError,
    });
  }
  if (!application?.resume_id) return null;

  const { data: job, error: jobError } = await supabase
    .from("jobs")
    .select("company_id")
    .eq("id", application.job_id)
    .maybeSingle();

  if (jobError) {
    throw new Error("The application company could not be verified.", {
      cause: jobError,
    });
  }
  if (!job || !(await isJobCompanyMember(job.company_id))) return null;

  const { data: resume, error: resumeError } = await supabase
    .from("resumes")
    .select("id, original_filename")
    .eq("id", application.resume_id)
    .maybeSingle();

  if (resumeError) {
    throw new Error("The attached resume could not be loaded.", {
      cause: resumeError,
    });
  }

  return resume;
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
