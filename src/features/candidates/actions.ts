"use server";

import { candidateProfileUpdateSchema, type CandidateProfileFormState } from "./schemas";
import { createResumeSchema } from "./resume-schemas";
import { getCurrentUser } from "@/server/dal/user";
import { registerResume } from "@/server/dal/resumes";
import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
} from "@/server/db/supabase-server";
import { sendResumeReceivedEmail } from "@/server/email/mailer";

export type RegisterCandidateResumeState = {
  status: "idle" | "error" | "success";
  message:
    | "idle"
    | "unauthorized"
    | "inactive"
    | "invalid"
    | "uploadFailed"
    | "registerFailed"
    | "saved";
  resumeId?: string;
  originalFilename?: string;
};

const initialRegisterCandidateResumeState: RegisterCandidateResumeState = {
  status: "idle",
  message: "idle",
};

function parseSection(formData: FormData, name: string): unknown {
  const value = formData.get(name);
  if (value === null) return undefined;
  if (typeof value !== "string" || value.length > 50_000) return null;

  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

export async function saveCandidateProfile(
  _previousState: CandidateProfileFormState,
  formData: FormData,
): Promise<CandidateProfileFormState> {
  const user = await getCurrentUser();

  if (!user) {
    return { status: "error", message: "unauthorized" };
  }

  if (user.status !== "active") {
    return { status: "error", message: "inactive" };
  }

  const result = candidateProfileUpdateSchema.safeParse({
    fullName: formData.get("fullName"),
    phone: formData.get("phone") ?? "",
    jobTypePreference: formData.get("jobTypePreference") ?? "",
    workplaceModePreference: formData.get("workplaceModePreference") ?? "",
    availability: formData.get("availability") ?? "",
    headline: formData.get("headline"),
    location: formData.get("location"),
    skillsText: formData.get("skillsText"),
    experience: parseSection(formData, "experience"),
    education: parseSection(formData, "education"),
    languages: parseSection(formData, "languages"),
    certifications: parseSection(formData, "certifications"),
    summary: formData.get("summary") ?? "",
    links: parseSection(formData, "links"),
  });

  if (!result.success) {
    return { status: "error", message: "invalid" };
  }

  // Parsed fields are persisted on explicit save; the raw CV text remains
  // transient and is never sent to or stored by this profile write.
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("candidate_profiles").upsert(
    {
      user_id: user.id,
      phone: result.data.phone,
      job_type_preference: result.data.jobTypePreference
        ? [result.data.jobTypePreference]
        : [],
      workplace_mode_preference: result.data.workplaceModePreference
        ? [result.data.workplaceModePreference]
        : [],
      availability: result.data.availability,
      headline: result.data.headline,
      location: result.data.location,
      skills: result.data.skillsText,
      experience: result.data.experience,
      education: result.data.education,
      languages: result.data.languages,
      certifications: result.data.certifications,
      summary: result.data.summary,
      links: result.data.links,
    },
    { onConflict: "user_id" },
  );

  if (error) {
    console.error("Candidate profile save failed.", { code: error.code });
    return { status: "error", message: "saveFailed" };
  }

  // The name lives on `public.profiles.display_name` (it is the column the auth
  // trigger auto-fills from the provider), not on `candidate_profiles`, so it is
  // written separately. Only `display_name` and `locale` are in the
  // `authenticated` UPDATE grant, which is exactly this column.
  if (result.data.fullName !== user.displayName) {
    const { error: nameError } = await supabase
      .from("profiles")
      .update({ display_name: result.data.fullName })
      .eq("id", user.id);

    if (nameError) {
      console.error("Candidate display name save failed.", {
        code: nameError.code,
      });
      return { status: "error", message: "saveFailed" };
    }
  }

  // Send the receipt only after the candidate confirms the imported draft by saving.
  if (formData.get("resumeImported") === "1" && user.email) {
    try {
      await sendResumeReceivedEmail({
        to: user.email,
        locale: user.locale,
        name: user.displayName,
        userId: user.id,
      });
    } catch (mailError) {
      console.error("Resume received email could not be sent.", {
        error: mailError instanceof Error ? mailError.message : "unknown_error",
      });
    }
  }

  return { status: "success", message: "saved" };
}

export async function registerCandidateResume(
  _previousState: RegisterCandidateResumeState,
  formData: FormData,
): Promise<RegisterCandidateResumeState> {
  const user = await getCurrentUser();

  if (!user) {
    return { ...initialRegisterCandidateResumeState, status: "error", message: "unauthorized" };
  }

  if (user.status !== "active") {
    return { ...initialRegisterCandidateResumeState, status: "error", message: "inactive" };
  }

  const file = formData.get("resumeFile");
  if (!(file instanceof File)) {
    return { ...initialRegisterCandidateResumeState, status: "error", message: "invalid" };
  }
  if (file.type !== "application/pdf") {
    return { ...initialRegisterCandidateResumeState, status: "error", message: "invalid" };
  }

  const bytes = await file.arrayBuffer();
  const parsed = createResumeSchema.safeParse({
    storagePath: `${user.id}/${file.name}`,
    originalFilename: file.name,
    fileSizeBytes: bytes.byteLength,
    mimeType: "application/pdf",
    pageCount: null,
  });
  if (!parsed.success) {
    return { ...initialRegisterCandidateResumeState, status: "error", message: "invalid" };
  }

  const service = createSupabaseServiceClient();
  if (!service) {
    return { ...initialRegisterCandidateResumeState, status: "error", message: "uploadFailed" };
  }

  const { error: uploadError } = await service.storage
    .from("private-resumes")
    .upload(parsed.data.storagePath, bytes, {
      contentType: "application/pdf",
    });
  if (uploadError) {
    return { ...initialRegisterCandidateResumeState, status: "error", message: "uploadFailed" };
  }

  let resumeId: string;
  try {
    resumeId = await registerResume(parsed.data);
  } catch {
    return { ...initialRegisterCandidateResumeState, status: "error", message: "registerFailed" };
  }

  // `update_resume_status` runs as `service_role` and performs no ownership
  // check, so the action must confirm the row belongs to the caller before
  // promoting it to `parsed`.
  const { data: resume, error: resumeError } = await service
    .from("resumes")
    .select("candidate_id")
    .eq("id", resumeId)
    .maybeSingle();
  if (resumeError || !resume || resume.candidate_id !== user.id) {
    return { ...initialRegisterCandidateResumeState, status: "error", message: "registerFailed" };
  }

  const { error: statusError } = await service.rpc("update_resume_status", {
    _resume_id: resumeId,
    _status: "parsed",
  });
  if (statusError) {
    return { ...initialRegisterCandidateResumeState, status: "error", message: "registerFailed" };
  }

  return {
    status: "success",
    message: "saved",
    resumeId,
    originalFilename: parsed.data.originalFilename,
  };
}

export type ResumeActionState = {
  status: "idle" | "error" | "success";
  message:
    | "idle"
    | "unauthorized"
    | "inactive"
    | "notFound"
    | "deleteFailed"
    | "updateFailed"
    | "reorderFailed"
    | "deleted"
    | "updated"
    | "reordered";
  resumeId?: string;
};

const initialResumeActionState: ResumeActionState = {
  status: "idle",
  message: "idle",
};

export async function deleteCandidateResume(
  _previousState: ResumeActionState,
  formData: FormData,
): Promise<ResumeActionState> {
  const user = await getCurrentUser();

  if (!user) {
    return { ...initialResumeActionState, status: "error", message: "unauthorized" };
  }

  if (user.status !== "active") {
    return { ...initialResumeActionState, status: "error", message: "inactive" };
  }

  const resumeId = formData.get("resumeId");
  if (typeof resumeId !== "string" || !resumeId) {
    return { ...initialResumeActionState, status: "error", message: "notFound" };
  }

  const service = createSupabaseServiceClient();
  if (!service) {
    return { ...initialResumeActionState, status: "error", message: "deleteFailed" };
  }

  // Verify ownership before deleting (service client bypasses RLS).
  const { data: resume, error: resumeError } = await service
    .from("resumes")
    .select("candidate_id, storage_path")
    .eq("id", resumeId)
    .maybeSingle();
  if (resumeError || !resume || resume.candidate_id !== user.id) {
    return { ...initialResumeActionState, status: "error", message: "notFound" };
  }

  // Delete the Storage object first so an orphaned file cannot survive the row.
  if (resume.storage_path) {
    const { error: storageError } = await service
      .storage
      .from("private-resumes")
      .remove([resume.storage_path]);
    if (storageError) {
      // Log but do not block the row deletion: the row is the source of truth.
      console.error("Resume storage object could not be removed.", {
        storage_path: resume.storage_path,
        code: storageError.statusCode ?? String(storageError),
      });
    }
  }

  const { error } = await service.from("resumes").delete().eq("id", resumeId);
  if (error) {
    return { ...initialResumeActionState, status: "error", message: "deleteFailed" };
  }

  return { ...initialResumeActionState, status: "success", message: "deleted", resumeId };
}

export async function updateCandidateResumeTitle(
  _previousState: ResumeActionState,
  formData: FormData,
): Promise<ResumeActionState> {
  const user = await getCurrentUser();

  if (!user) {
    return { ...initialResumeActionState, status: "error", message: "unauthorized" };
  }

  if (user.status !== "active") {
    return { ...initialResumeActionState, status: "error", message: "inactive" };
  }

  const resumeId = formData.get("resumeId");
  const title = formData.get("title");

  if (typeof resumeId !== "string" || !resumeId) {
    return { ...initialResumeActionState, status: "error", message: "notFound" };
  }
  if (typeof title !== "string" || title.trim().length < 1 || title.trim().length > 255) {
    return { ...initialResumeActionState, status: "error", message: "updateFailed" };
  }

  const service = createSupabaseServiceClient();
  if (!service) {
    return { ...initialResumeActionState, status: "error", message: "updateFailed" };
  }

  // Verify ownership before updating (service client bypasses RLS).
  const { data: resume, error: resumeError } = await service
    .from("resumes")
    .select("candidate_id")
    .eq("id", resumeId)
    .maybeSingle();
  if (resumeError || !resume || resume.candidate_id !== user.id) {
    return { ...initialResumeActionState, status: "error", message: "notFound" };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (service.from("resumes") as any)
    .update({ title: title.trim(), updated_at: new Date().toISOString() })
    .eq("id", resumeId);
  if (error) {
    return { ...initialResumeActionState, status: "error", message: "updateFailed" };
  }

  return { ...initialResumeActionState, status: "success", message: "updated", resumeId };
}

export async function reorderCandidateResumes(
  _previousState: ResumeActionState,
  formData: FormData,
): Promise<ResumeActionState> {
  const user = await getCurrentUser();

  if (!user) {
    return { ...initialResumeActionState, status: "error", message: "unauthorized" };
  }

  if (user.status !== "active") {
    return { ...initialResumeActionState, status: "error", message: "inactive" };
  }

  const resumeIdsRaw = formData.get("resumeIds");
  if (typeof resumeIdsRaw !== "string") {
    return { ...initialResumeActionState, status: "error", message: "reorderFailed" };
  }

  let resumeIds: string[];
  try {
    resumeIds = JSON.parse(resumeIdsRaw);
  } catch {
    return { ...initialResumeActionState, status: "error", message: "reorderFailed" };
  }

  if (!Array.isArray(resumeIds) || resumeIds.length === 0) {
    return { ...initialResumeActionState, status: "error", message: "reorderFailed" };
  }

  const service = createSupabaseServiceClient();
  if (!service) {
    return { ...initialResumeActionState, status: "error", message: "reorderFailed" };
  }

  // Verify all resumes belong to the caller before reordering.
  const { data: resumes, error: listError } = await service
    .from("resumes")
    .select("id, candidate_id")
    .in("id", resumeIds);
  if (listError || !resumes || resumes.length !== resumeIds.length) {
    return { ...initialResumeActionState, status: "error", message: "reorderFailed" };
  }
  if (resumes.some((r) => r.candidate_id !== user.id)) {
    return { ...initialResumeActionState, status: "error", message: "reorderFailed" };
  }

  const now = new Date().toISOString();
  for (let i = 0; i < resumeIds.length; i++) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (service.from("resumes") as any)
      .update({ display_order: i, updated_at: now })
      .eq("id", resumeIds[i]);
    if (error) {
      return { ...initialResumeActionState, status: "error", message: "reorderFailed" };
    }
  }

  return { ...initialResumeActionState, status: "success", message: "reordered" };
}
