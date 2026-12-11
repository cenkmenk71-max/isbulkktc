import { z } from 'zod'

export const CVUploadSchema = z.object({
  file: z.instanceof(File),
  candidateProfileId: z.string().uuid(),
});

export const ResumeUploadSchema = z.object({
  storagePath: z.string().min(1),
  originalFilename: z.string().min(1).max(255),
  fileSizeBytes: z.number().int().positive().max(25_000_000),
  mimeType: z.string().regex(/^application\/pdf$/),
  pageCount: z.number().int().positive().optional(),
})

export const createResumeSchema = ResumeUploadSchema;

export const ResumeUpdateSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  is_primary: z.boolean().optional(),
})

export const ResumeReorderSchema = z.object({
  resumeIds: z.array(z.string().uuid()).nonempty(),
})

export type CandidateResume = z.infer<typeof ResumeUploadSchema>
export type ResumeUpdateInput = z.infer<typeof ResumeUpdateSchema>
export type ResumeReorderInput = z.infer<typeof ResumeReorderSchema>

export type ResumeRow = {
  id: string;
  candidate_id: string;
  title: string | null;
  original_filename: string | null;
  storage_path: string | null;
  file_size: number | null;
  file_size_bytes: number | null;
  mime_type: string | null;
  page_count: number | null;
  status: string | null;
  retention_until: string | null;
  parsed_data: Record<string, unknown> | null;
  created_at: string | null;
  updated_at: string | null;
}
