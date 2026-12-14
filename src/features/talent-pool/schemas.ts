import { z } from "zod";

export const talentPoolLocations = [
  "Lefkoşa",
  "Mağusa",
  "Girne",
  "Güzelyurt",
  "İskele",
  "Lefke",
] as const;

const experienceEntrySchema = z.object({
  role: z.string().max(2000).optional(),
  organization: z.string().max(2000).optional(),
  location: z.string().max(2000).optional(),
  startDate: z.string().max(2000).optional(),
  endDate: z.string().max(2000).optional(),
  description: z.string().max(2000).optional(),
}).strict();

const educationEntrySchema = z.object({
  institution: z.string().max(2000).optional(),
  qualification: z.string().max(2000).optional(),
  field: z.string().max(2000).optional(),
  startDate: z.string().max(2000).optional(),
  endDate: z.string().max(2000).optional(),
  description: z.string().max(2000).optional(),
}).strict();

const languageEntrySchema = z.object({
  name: z.string().max(2000).optional(),
  proficiency: z.string().max(2000).optional(),
}).strict();

const certificationEntrySchema = z.object({
  name: z.string().max(2000).optional(),
  issuer: z.string().max(2000).optional(),
  issueDate: z.string().max(2000).optional(),
  expiryDate: z.string().max(2000).optional(),
}).strict();

const linkEntrySchema = z.object({
  label: z.string().max(600).optional(),
  url: z.string().max(600).optional(),
}).strict();

export const talentPoolEntryImportSchema = z.object({
  full_name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  phone: z.string().max(80).nullable().optional(),
  headline: z.string().max(140).nullable().optional(),
  location: z.enum(talentPoolLocations).nullable().optional(),
  summary: z.string().max(2000).nullable().optional(),
  skills: z.array(z.string().max(200)).max(40).optional().default([]),
  experience: z.array(experienceEntrySchema).max(12).optional().default([]),
  education: z.array(educationEntrySchema).max(12).optional().default([]),
  languages: z.array(languageEntrySchema).max(12).optional().default([]),
  certifications: z.array(certificationEntrySchema).max(12).optional().default([]),
  links: z.array(linkEntrySchema).max(12).optional().default([]),
  source: z.enum(["bulk_import", "directory", "partner"]).optional().default("bulk_import"),
  source_ref: z.string().max(255).nullable().optional(),
  is_searchable: z.boolean().optional().default(false),
}).strict();

export const talentPoolEntryImportBatchSchema = z
  .array(talentPoolEntryImportSchema)
  .min(1)
  .max(100)
  .superRefine((entries, context) => {
    const seenEmails = new Set<string>();
    for (const [index, entry] of entries.entries()) {
      if (seenEmails.has(entry.email)) {
        context.addIssue({
          code: "custom",
          path: [index, "email"],
          message: "Aynı e-posta adresi içe aktarma listesinde birden fazla kez bulunamaz.",
        });
      }
      seenEmails.add(entry.email);
    }
  });

export const talentPoolEntryIdSchema = z.string().uuid();
