"use server";

import { revalidatePath } from "next/cache";
import { getLocalePrefix } from "@/i18n/routing";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/server/db/supabase-server"
import { getCurrentUser, hasActiveAccountType } from "@/server/dal/user"
import {
  type CandidateProfileFormState,
  type RegisterCandidateResumeState,
  type ResumeActionState,
  candidateProfileUpdateSchema,
} from "./schemas";

export async function saveCandidateProfile(
  state: CandidateProfileFormState,
  formData: FormData,
): Promise<CandidateProfileFormState> {
  const user = await getCurrentUser();
  if (user && !(await hasActiveAccountType(user.id, "candidate"))) {
    return { status: "error", message: "unauthorized" };
  }
  if (!user) {
    return { status: "error", message: "unauthorized" };
  }

  const fullName = (formData.get("fullName") as string) ?? "";
  const headline = (formData.get("headline") as string) ?? "";
  const location = (formData.get("location") as string) ?? "";
  const skillsText = (formData.get("skillsText") as string) ?? "";
  const summary = (formData.get("summary") as string) ?? "";
  const jobTypePreference = (formData.get("jobTypePreference") as string) ?? "";
  const workplaceModePreference = (formData.get("workplaceModePreference") as string) ?? "";
  const availability = (formData.get("availability") as string) ?? "";
  const phone = (formData.get("phone") as string) ?? "";

  let experience: unknown[] = [];
  let education: unknown[] = [];
  let languages: unknown[] = [];
  let certifications: unknown[] = [];
  let links: unknown[] = [];

  try {
    experience = JSON.parse((formData.get("experience") as string) ?? "[]");
    education = JSON.parse((formData.get("education") as string) ?? "[]");
    languages = JSON.parse((formData.get("languages") as string) ?? "[]");
    certifications = JSON.parse((formData.get("certifications") as string) ?? "[]");
    links = JSON.parse((formData.get("links") as string) ?? "[]");
  } catch {
    return { status: "error", message: "invalid" };
  }

  const parsed = candidateProfileUpdateSchema.safeParse({
    phone,
    jobTypePreference,
    workplaceModePreference,
    availability,
    headline,
    location,
    skillsText,
    experience,
    education,
    languages,
    certifications,
    summary,
    fullName,
    links,
  });

  if (!parsed.success) {
    return { status: "error", message: "invalid" };
  }

  const {
    phone: validatedPhone,
    jobTypePreference: validatedJobTypePreference,
    workplaceModePreference: validatedWorkplaceModePreference,
    availability: validatedAvailability,
    headline: validatedHeadline,
    location: validatedLocation,
    skillsText: validatedSkillsText,
    experience: validatedExperience,
    education: validatedEducation,
    languages: validatedLanguages,
    certifications: validatedCertifications,
    summary: validatedSummary,
    fullName: validatedFullName,
    links: validatedLinks,
  } = parsed.data;

  const supabase = await createSupabaseServerClient();

  const { data: currentProfile } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("id", user.id)
    .maybeSingle();

  const skills = validatedSkillsText;

  const { error: upsertError } = await supabase
    .from("candidate_profiles").upsert({
      user_id: user.id,
      headline: validatedHeadline || null,
      location: validatedLocation || null,
      skills,
      experience: validatedExperience,
      education: validatedEducation,
      languages: validatedLanguages,
      certifications: validatedCertifications,
      summary: validatedSummary || null,
      links: validatedLinks,
      phone: validatedPhone || null,
      job_type_preference: validatedJobTypePreference ? [validatedJobTypePreference] : [],
      workplace_mode_preference: validatedWorkplaceModePreference ? [validatedWorkplaceModePreference] : [],
      availability: validatedAvailability || null,
    });

  if (upsertError) {
    return { status: "error", message: "saveFailed" };
  }

  if (validatedFullName && currentProfile?.display_name !== validatedFullName) {
    await supabase
      .from("profiles")
      .update({ display_name: validatedFullName })
      .eq("id", user.id);
  }

  return { status: "success", message: "saved" };
}

export type CandidateTalentPoolVisibilityState = {
  status: "idle" | "error" | "success";
  message:
    | "visibilityUnauthorized"
    | "consentRequired"
    | "profileIncomplete"
    | "visibilitySaveFailed"
    | "visibilityPublished"
    | "visibilityWithdrawn";
  visible: boolean;
};

export async function setCandidateTalentPoolVisibility(
  previousState: CandidateTalentPoolVisibilityState | null,
  formData: FormData,
): Promise<CandidateTalentPoolVisibilityState> {
  const previouslyVisible = previousState?.visible ?? false;
  const user = await getCurrentUser();
  if (user && !(await hasActiveAccountType(user.id, "candidate"))) {
    return { status: "error", message: "visibilityUnauthorized", visible: previouslyVisible };
  }
  if (!user || user.status !== "active") {
    return { status: "error", message: "visibilityUnauthorized", visible: previouslyVisible };
  }

  const requestedVisibility = formData.get("visible");
  if (requestedVisibility !== "true" && requestedVisibility !== "false") {
    return { status: "error", message: "visibilitySaveFailed", visible: previouslyVisible };
  }
  const visible = requestedVisibility === "true";
  if (visible && formData.get("consentConfirmed") !== "on") {
    return { status: "error", message: "consentRequired", visible: previouslyVisible };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(
    "set_candidate_talent_pool_visibility",
    { _visible: visible, _consent_confirmed: visible },
  );

  if (error) {
    const message = error.code === "22023"
      ? "profileIncomplete"
      : error.code === "42501"
        ? "visibilityUnauthorized"
        : "visibilitySaveFailed";
    return { status: "error", message, visible: previouslyVisible };
  }

  const actualVisibility = data === "public";
  revalidatePath(`${getLocalePrefix(user.locale)}/profile/dashboard`);
  revalidatePath(`${getLocalePrefix(user.locale)}/company/talent-pool`);

  return {
    status: "success",
    message: actualVisibility ? "visibilityPublished" : "visibilityWithdrawn",
    visible: actualVisibility,
  };
}

export async function registerCandidateResume(
  state: RegisterCandidateResumeState,
  formData: FormData,
): Promise<RegisterCandidateResumeState> {
  const user = await getCurrentUser();
  if (user && !(await hasActiveAccountType(user.id, "candidate"))) {
    return { status: "error", message: "unauthorized" };
  }
  if (!user) {
    return { status: "error", message: "unauthorized" };
  }

  if (user.status !== "active") {
    return { status: "error", message: "inactive" };
  }

  // Private Storage has no client policy by design. Use service role only for
  // the object operation; keep create_resume on the authenticated user session.
  const supabase = await createSupabaseServerClient();
  const storageSupabase = createSupabaseServiceClient();

  const file = formData.get("resumeFile") as File | null;
  if (!file) {
    return { status: "error", message: "invalid" };
  }

  const MAX_FILE_SIZE = 25 * 1024 * 1024;
  if (file.size <= 0 || file.size > MAX_FILE_SIZE) {
    return { status: "error", message: "invalid" };
  }

  const bytes = await file.arrayBuffer();
  const header = new Uint8Array(bytes.slice(0, 5));
  const signature = new TextDecoder().decode(header);
  if (signature !== "%PDF-") {
    return { status: "error", message: "invalid" };
  }

  const storagePath = `${user.id}/${crypto.randomUUID()}.pdf`;

  const { error: uploadError } = await storageSupabase.storage
    .from("private-resumes")
    .upload(storagePath, bytes, {
      contentType: "application/pdf",
      cacheControl: "3600",
    });

  if (uploadError) {
    return { status: "error", message: "registerFailed" };
  }

  const { data, error: dbError } = await supabase.rpc("create_resume", {
    _candidate_id: user.id,
    _storage_path: storagePath,
    _original_filename: file.name.trim(),
    _file_size_bytes: bytes.byteLength,
    _mime_type: "application/pdf",
  });

  if (dbError || data == null) {
    await storageSupabase.storage.from("private-resumes").remove([storagePath]);
    return { status: "error", message: "registerFailed" };
  }

  return {
    status: "success",
    message: "saved",
    resumeId: data,
    originalFilename: file.name.trim(),
  };
}

export async function deleteCandidateResume(
  state: ResumeActionState,
  formData: FormData,
): Promise<ResumeActionState> {
  const user = await getCurrentUser();
  if (user && !(await hasActiveAccountType(user.id, "candidate"))) {
    return { status: "error", message: "unauthorized" };
  }
  if (!user || user.status !== "active") {
    return { status: "error", message: "unauthorized" };
  }

  const resumeId = formData.get("resumeId") as string;
  if (!resumeId) return { status: "error", message: "invalid" };

  const supabase = createSupabaseServiceClient();
  const { data: existingResume, error: lookupError } = await supabase
    .from("resumes")
    .select("id, candidate_id, storage_path")
    .eq("id", resumeId)
    .maybeSingle();

  if (lookupError) return { status: "error", message: "deleteFailed" };
  if (!existingResume || existingResume.candidate_id !== user.id) {
    return { status: "error", message: "unauthorized" };
  }

  const { error: removeError } = await supabase.storage
    .from("private-resumes")
    .remove([existingResume.storage_path]);

  if (removeError) return { status: "error", message: "deleteFailed" };

  const { error } = await supabase
    .from("resumes")
    .delete()
    .eq("id", resumeId)
    .eq("candidate_id", user.id);

  if (error) return { status: "error", message: "deleteFailed" };
  return { status: "success", message: "deleted" };
}
export async function updateCandidateResumeTitle(
  state: ResumeActionState,
  formData: FormData,
): Promise<ResumeActionState> {
  const user = await getCurrentUser();
  if (user && !(await hasActiveAccountType(user.id, "candidate"))) {
    return { status: "error", message: "unauthorized" };
  }
  if (!user || user.status !== "active") {
    return { status: "error", message: "unauthorized" };
  }

  const resumeId = formData.get("resumeId") as string;
  const title = (formData.get("title") as string)?.trim();

  if (!resumeId || !title) return { status: "error", message: "invalid" };

  const supabase = createSupabaseServiceClient();
  const { data: existingResume, error: lookupError } = await supabase
    .from("resumes")
    .select("id, candidate_id")
    .eq("id", resumeId)
    .maybeSingle();

  if (lookupError) return { status: "error", message: "updateFailed" };
  if (!existingResume || existingResume.candidate_id !== user.id) {
    return { status: "error", message: "unauthorized" };
  }

  const { error } = await supabase
    .from("resumes")
    .update({ title })
    .eq("id", resumeId)
    .eq("candidate_id", user.id);

  if (error) return { status: "error", message: "updateFailed" };
  return { status: "success", message: "updated" };
}
export async function updateCandidateResume(resumeId: string, updates: { title?: string; is_primary?: boolean }) {
  const user = await getCurrentUser();
  if (user && !(await hasActiveAccountType(user.id, "candidate"))) {
    throw new Error("Unauthorized: candidate workspace access is required");
  }
  if (!user) {
    throw new Error('Unauthorized: You must be logged in to update a CV');
  }

  const supabase = createSupabaseServiceClient();

  const { data: existingResume } = await supabase
    .from('resumes')
    .select('id, candidate_id')
    .eq('id', resumeId)
    .single();

  if (!existingResume || existingResume.candidate_id !== user.id) {
    throw new Error('Unauthorized: You do not own this resume');
  }

  const { error } = await supabase
    .from('resumes')
    .update(updates)
    .eq('id', resumeId)
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to update resume: ${error.message}`);
  }

  return { success: true };
}

export async function reorderCandidateResumes(resumeIds: string[]) {
  const user = await getCurrentUser();
  if (user && !(await hasActiveAccountType(user.id, "candidate"))) {
    throw new Error("Unauthorized: candidate workspace access is required");
  }
  if (!user) {
    throw new Error('Unauthorized: You must be logged in to reorder CVs');
  }

  const supabase = createSupabaseServiceClient();

  const { data: resumes } = await supabase
    .from('resumes')
    .select('id, candidate_id')
    .in('id', resumeIds);

  if (!resumes || resumes.length !== resumeIds.length) {
    throw new Error('One or more resumes not found');
  }

  const unauthorizedResumes = resumes.filter((r) => r.candidate_id !== user.id);
  if (unauthorizedResumes.length > 0) {
    throw new Error('Unauthorized: You do not own all resumes');
  }

  const updates = resumes.map((resume, index) => ({
    id: resume.id,
    display_order: index + 1,
  }));

  const { error } = await supabase
    .from('resumes')
    .upsert(updates);

  if (error) {
    throw new Error(`Failed to reorder resumes: ${error.message}`);
  }

  return { success: true };
}

export type { RegisterCandidateResumeState, ResumeActionState } from "./schemas";
