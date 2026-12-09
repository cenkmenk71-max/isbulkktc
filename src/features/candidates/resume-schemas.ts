import { z } from 'zod'

export const CVUploadSchema = z.object({
  file: z.instanceof(File),
  candidateProfileId: z.string().uuid(),
});

export const createResumeSchema = CVUploadSchema;

export const ResumeUploadSchema = z.object({
  storagePath: z.string().min(1),
  originalFilename: z.string().min(1).max(255),
  fileSizeBytes: z.number().int().positive().max(25_000_000),
  mimeType: z.string().regex(/^application\/pdf$/),
  pageCount: z.number().int().positive().optional(),
})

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