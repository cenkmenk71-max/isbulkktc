"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getCurrentUser, getPlatformAdminMfaStatus } from "@/server/dal/user";
import { redirectLocalized } from "@/i18n/redirect";
import { getLocalePrefix } from "@/i18n/routing";
import { dispatchApplicationNotifications } from "@/server/notifications/dispatch-application-notifications";
import { createApplicationWhatsAppHandoffUrl } from "@/server/notifications/application-whatsapp-handoff";
import {
  getApplicationForActor,
  getJobCompanyId,
  hasPlatformRole,
  isJobCompanyMember,
} from "@/server/dal/jobs";

import {
  applicationIdSchema,
  bulkJobReviewSchema,
  bulkJobDeleteSchema,
  adminManualJobsSchema,
  type AdminJobBulkActionState,
  applicationTransitionSchema,
  applyToJobSchema,
  companyJobPackageAssignmentSchema,
  jobDraftSchema,
  jobPackageSchema,
  jobReviewSchema,
  updatePublishedJobSchema,
  type ApplicationFormState,
  type WhatsAppApplicationHandoffState,
  type JobFormState,
  type JobPackageActionState,
  type JobReviewFormState,
  type UpdatePublishedJobFormState,
} from "./schemas";

const initialJobFormState: JobFormState = {
  status: "idle",
  message: "idle",
};

const initialApplicationFormState: ApplicationFormState = {
  status: "idle",
  message: "idle",
};

const initialReviewFormState: JobReviewFormState = {
  status: "idle",
  message: "idle",
};

const initialPackageActionState: JobPackageActionState = {
  status: "idle",
  message: "idle",
};

const initialUpdatePublishedJobState: UpdatePublishedJobFormState = {
  status: "idle",
  message: "idle",
};

function activeUserError(status: string) {
  return status === "active"
    ? null
    : { status: "error" as const, message: "unauthorized" as const };
}

export async function saveJobDraft(
  _previousState: JobFormState,
  formData: FormData,
): Promise<JobFormState> {
  const user = await getCurrentUser();
  if (!user) return { ...initialJobFormState, status: "error", message: "unauthorized" };
  const accountError = activeUserError(user.status);
  if (accountError) return { ...initialJobFormState, ...accountError };

  const result = jobDraftSchema.safeParse({
    jobId: formData.get("jobId") || null,
    companyId: formData.get("companyId"),
    title: formData.get("title"),
    slug: formData.get("slug"),
    summary: formData.get("summary"),
    description: formData.get("description"),
    requirements: formData.get("requirements") ?? "",
    responsibilities: formData.get("responsibilities") ?? "",
    jobType: formData.get("jobType"),
    workplaceMode: formData.get("workplaceMode"),
    district: formData.get("district") || null,
  });
  if (!result.success) {
    return { ...initialJobFormState, status: "error", message: "invalid" };
  }

  if (!(await isJobCompanyMember(result.data.companyId))) {
    return { ...initialJobFormState, status: "error", message: "unauthorized" };
  }
  if (result.data.jobId) {
    const jobCompanyId = await getJobCompanyId(result.data.jobId);
    if (jobCompanyId !== result.data.companyId) {
      return { ...initialJobFormState, status: "error", message: "unauthorized" };
    }
  }

  const supabase = await createSupabaseServerClient();
  const { jobId, ...job } = result.data;
  const { data, error } = jobId
    ? await supabase
        .from("jobs")
        .update({
          title: job.title,
          slug: job.slug,
          summary: job.summary,
          description: job.description,
          requirements: job.requirements,
          responsibilities: job.responsibilities,
          job_type: job.jobType,
          workplace_mode: job.workplaceMode,
          district: job.district,
        })
        .eq("id", jobId)
        .select("id")
        .maybeSingle()
    : await supabase
        .from("jobs")
        .insert({
          company_id: job.companyId,
          title: job.title,
          slug: job.slug,
          summary: job.summary,
          description: job.description,
          requirements: job.requirements,
          responsibilities: job.responsibilities,
          job_type: job.jobType,
          workplace_mode: job.workplaceMode,
          district: job.district,
        })
        .select("id")
        .single();

  if (error || !data) {
    if (error?.code === "42501" || error?.code === "PGRST116") {
      return { ...initialJobFormState, status: "error", message: "unauthorized" };
    }
    console.error("Job draft save failed.", { code: error?.code ?? "NO_ROW" });
    return { ...initialJobFormState, status: "error", message: "saveFailed" };
  }

  const prefix = getLocalePrefix(user.locale);
  revalidatePath(`${prefix}/company/jobs`);
  revalidatePath(`${prefix}/company/dashboard`);
  revalidatePath(`${prefix}/admin/jobs`);

  return {
    status: "success",
    message: "saved",
    jobId: data.id,
  };
}

export async function submitJobForReview(
  _previousState: JobFormState,
  formData: FormData,
): Promise<JobFormState> {
  const user = await getCurrentUser();
  if (!user) return { ...initialJobFormState, status: "error", message: "unauthorized" };
  const accountError = activeUserError(user.status);
  if (accountError) return { ...initialJobFormState, ...accountError };

  // Submit the values currently visible in the form, not a previously saved
  // snapshot. Persist first; the database RPC then performs the pending-review
  // transition. If the transition fails, preserve the saved id so the employer
  // can correct/retry without creating a duplicate draft.
  const saved = await saveJobDraft(_previousState, formData);
  if (saved.status !== "success" || !saved.jobId) return saved;

  const companyId = await getJobCompanyId(saved.jobId);
  if (!companyId || !(await isJobCompanyMember(companyId))) {
    return {
      ...initialJobFormState,
      status: "error",
      message: "unauthorized",
      jobId: saved.jobId,
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("submit_job_for_review", {
    _job_id: saved.jobId,
  });
  if (error) {
    if (error.code === "42501") {
      const detail = typeof error.message === "string" ? error.message.toLowerCase() : "";
      return {
        ...initialJobFormState,
        status: "error",
        message: detail.includes("verified employer email address is required")
          ? "emailUnverified"
          : "unauthorized",
        jobId: saved.jobId,
      };
    }
    if (error.code === "22023") {
      return {
        ...initialJobFormState,
        status: "error",
        message: "submitFailed",
        jobId: saved.jobId,
      };
    }
    console.error("Job moderation submission failed.", { code: error.code });
    return {
      ...initialJobFormState,
      status: "error",
      message: "submitFailed",
      jobId: saved.jobId,
    };
  }

  const prefix = getLocalePrefix(user.locale);
  revalidatePath(`${prefix}/company/jobs`);
  revalidatePath(`${prefix}/company/dashboard`);
  revalidatePath(`${prefix}/admin/jobs`);
  return {
    status: "success",
    message: "submitted",
    jobId: saved.jobId,
  };
}

export async function updatePublishedJob(
  _previousState: UpdatePublishedJobFormState,
  formData: FormData,
): Promise<UpdatePublishedJobFormState> {
  const user = await getCurrentUser();
  if (!user) return { ...initialUpdatePublishedJobState, status: "error", message: "unauthorized" };
  const accountError = activeUserError(user.status);
  if (accountError) return { ...initialUpdatePublishedJobState, ...accountError };

  const result = updatePublishedJobSchema.safeParse({
    jobId: formData.get("jobId"),
    companyId: formData.get("companyId"),
    title: formData.get("title"),
    slug: formData.get("slug"),
    summary: formData.get("summary"),
    description: formData.get("description"),
    requirements: formData.get("requirements") ?? "",
    responsibilities: formData.get("responsibilities") ?? "",
    jobType: formData.get("jobType"),
    workplaceMode: formData.get("workplaceMode"),
    district: formData.get("district") || null,
  });
  if (!result.success) {
    return { ...initialUpdatePublishedJobState, status: "error", message: "invalid" };
  }

  const companyId = await getJobCompanyId(result.data.jobId);
  if (!companyId || !(await isJobCompanyMember(companyId))) {
    return { ...initialUpdatePublishedJobState, status: "error", message: "unauthorized" };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc(
    "update_published_job",
    {
      _job_id: result.data.jobId,
      _title: result.data.title,
      _slug: result.data.slug,
      _summary: result.data.summary,
      _description: result.data.description,
      _requirements: result.data.requirements,
      _responsibilities: result.data.responsibilities,
      _job_type: result.data.jobType,
      _workplace_mode: result.data.workplaceMode,
      _district: result.data.district,
    },
  );
  if (error) {
    if (error.code === "42501") {
      return { ...initialUpdatePublishedJobState, status: "error", message: "unauthorized" };
    }
    if (error.code === "22023") {
      return { ...initialUpdatePublishedJobState, status: "error", message: "invalid" };
    }
    if (error.code === "23505") {
      return { ...initialUpdatePublishedJobState, status: "error", message: "invalid" };
    }
    console.error("Published job update failed.", { code: error.code });
    return { ...initialUpdatePublishedJobState, status: "error", message: "updateFailed" };
  }

  const prefix = getLocalePrefix(user.locale);
  revalidatePath(`${prefix}/company/jobs`);
  revalidatePath(`${prefix}/company/dashboard`);
  revalidatePath(`${prefix}/jobs/${result.data.slug}`);
  revalidatePath(`${prefix}/admin/jobs`);

  return { status: "success", message: "updated", jobId: result.data.jobId };
}

export async function saveJobPackage(
  _previousState: JobPackageActionState,
  formData: FormData,
): Promise<JobPackageActionState> {
  const user = await getCurrentUser();
  if (!user || user.status !== "active") {
    return { ...initialPackageActionState, status: "error", message: "unauthorized" };
  }

  const activeValue = formData.get("isActive");
  if (activeValue !== "true" && activeValue !== "false") {
    return { ...initialPackageActionState, status: "error", message: "invalid" };
  }
  const result = jobPackageSchema.safeParse({
    packageId: formData.get("packageId") || null,
    code: formData.get("code"),
    displayName: formData.get("displayName"),
    description: formData.get("description") ?? "",
    maxActiveJobs: formData.get("maxActiveJobs"),
    jobDurationDays: formData.get("jobDurationDays"),
    isActive: activeValue === "true",
  });
  if (!result.success) {
    return { ...initialPackageActionState, status: "error", message: "invalid" };
  }

  if (!(await hasPlatformRole("platform_admin"))) {
    return { ...initialPackageActionState, status: "error", message: "unauthorized" };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_save_job_package", {
    _package_id: result.data.packageId,
    _code: result.data.code,
    _display_name: result.data.displayName,
    _description: result.data.description,
    _max_active_jobs: result.data.maxActiveJobs,
    _job_duration_days: result.data.jobDurationDays,
    _is_active: result.data.isActive,
  });
  if (error) {
    if (error.code === "42501") {
      return { ...initialPackageActionState, status: "error", message: "unauthorized" };
    }
    if (error.code === "22023" || error.code === "23505") {
      return { ...initialPackageActionState, status: "error", message: "invalid" };
    }
    console.error("Job package save failed.", { code: error.code });
    return { ...initialPackageActionState, status: "error", message: "saveFailed" };
  }

  const prefix = getLocalePrefix(user.locale);
  revalidatePath(`${prefix}/admin/packages`);
  revalidatePath(`${prefix}/packages`);
  return { status: "success", message: "saved" };
}

export async function assignCompanyJobPackage(
  _previousState: JobPackageActionState,
  formData: FormData,
): Promise<JobPackageActionState> {
  const user = await getCurrentUser();
  if (!user || user.status !== "active") {
    return { ...initialPackageActionState, status: "error", message: "unauthorized" };
  }

  const durationValue = formData.get("durationDays");
  const result = companyJobPackageAssignmentSchema.safeParse({
    companyId: formData.get("companyId"),
    packageId: formData.get("packageId"),
    durationDays: durationValue === "" || durationValue === null ? null : durationValue,
  });
  if (!result.success) {
    return { ...initialPackageActionState, status: "error", message: "invalid" };
  }

  if (!(await hasPlatformRole("platform_admin"))) {
    return { ...initialPackageActionState, status: "error", message: "unauthorized" };
  }

  const expiresAt =
    result.data.durationDays === null
      ? null
      : new Date(Date.now() + result.data.durationDays * 24 * 60 * 60 * 1000).toISOString();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_assign_company_job_package", {
    _company_id: result.data.companyId,
    _package_id: result.data.packageId,
    _expires_at: expiresAt,
  });
  if (error) {
    if (error.code === "42501") {
      return { ...initialPackageActionState, status: "error", message: "unauthorized" };
    }
    if (error.code === "22023") {
      return { ...initialPackageActionState, status: "error", message: "assignFailed" };
    }
    console.error("Company job package assignment failed.", { code: error.code });
    return { ...initialPackageActionState, status: "error", message: "assignFailed" };
  }

  revalidatePath(`${getLocalePrefix(user.locale)}/admin/packages`);
  return { status: "success", message: "assigned" };
}

export async function applyToJob(
  _previousState: ApplicationFormState,
  formData: FormData,
): Promise<ApplicationFormState> {
  const user = await getCurrentUser();
  if (!user) return { ...initialApplicationFormState, status: "error", message: "unauthorized" };
  const accountError = activeUserError(user.status);
  if (accountError) return { ...initialApplicationFormState, ...accountError };

  const selectedResumeId = formData.get("resumeId");
  if (typeof selectedResumeId !== "string" || !selectedResumeId.trim()) {
    return { ...initialApplicationFormState, status: "error", message: "resumeRequired" };
  }

  const result = applyToJobSchema.safeParse({
    jobId: formData.get("jobId"),
    coverLetter: formData.get("coverLetter") ?? "",
    resumeId: selectedResumeId,
    allowWhatsAppDelivery: ["on", "true"].includes(String(formData.get("allowWhatsAppDelivery") ?? "")),
  });
  if (!result.success) {
    return { ...initialApplicationFormState, status: "error", message: "invalid" };
  }

  const supabase = await createSupabaseServerClient();
  const { data: candidateProfile, error: profileError } = await supabase
    .from("candidate_profiles")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profileError) {
    throw new Error("Candidate application eligibility could not be checked.", {
      cause: profileError,
    });
  }
  if (!candidateProfile) {
    return { ...initialApplicationFormState, status: "error", message: "unauthorized" };
  }

  const rpcArgs = {
    _job_id: result.data.jobId,
    _cover_letter: result.data.coverLetter,
    _share_contact_email: false,
    _resume_id: result.data.resumeId,
    _allow_whatsapp_delivery: result.data.allowWhatsAppDelivery,
  };
  const { data: applicationId, error } = await supabase.rpc("apply_to_job", rpcArgs);
  if (error) {
    if (error.code === "42501") {
      return { ...initialApplicationFormState, status: "error", message: "unauthorized" };
    }
    if (error.code === "23505") {
      return { ...initialApplicationFormState, status: "error", message: "duplicate" };
    }
    if (error.code === "22023") {
      const detail = typeof error.message === "string" ? error.message.toLowerCase() : "";
      const whatsappConsentRequired = detail.includes("whatsapp consent is required");
      const deliveryNotConfigured =
        detail.includes("destination must be configured") ||
        detail.includes("delivery e-mail is configured");
      return {
        ...initialApplicationFormState,
        status: "error",
        message: whatsappConsentRequired
          ? "whatsappConsentRequired"
          : deliveryNotConfigured
            ? "deliveryNotConfigured"
            : "applyFailed",
      };
    }
    console.error("Job application failed.", { code: error.code });
    return { ...initialApplicationFormState, status: "error", message: "applyFailed" };
  }

  revalidatePath(`${getLocalePrefix(user.locale)}/profile/dashboard`);
  revalidatePath(`${getLocalePrefix(user.locale)}/company/dashboard`);

  // The application, CV reference, in-app notifications and e-mail outbox were
  // committed atomically by apply_to_job. Try to deliver e-mail immediately;
  // provider downtime must never turn a committed application into a false
  // failure. The five-minute cron continues retrying the durable outbox.
  const delivery = await dispatchApplicationNotifications({
    batchSize: 50,
    timeoutMs: 8_000,
  });
  if (!delivery.ok && (
    delivery.status !== undefined ||
    delivery.claimed > 0 ||
    delivery.failed > 0 ||
    delivery.directClaimed > 0 ||
    delivery.directFailed > 0
  )) {
    console.warn("Application was saved; e-mail notification remains queued.", {
      claimed: delivery.claimed,
      sent: delivery.sent,
      failed: delivery.failed,
      directClaimed: delivery.directClaimed,
      directSent: delivery.directSent,
      directFailed: delivery.directFailed,
      whatsappClaimed: delivery.whatsappClaimed,
      whatsappSent: delivery.whatsappSent,
      whatsappFailed: delivery.whatsappFailed,
      employerSent: delivery.employerSent,
      status: delivery.status,
    });
  }

  const outcome: ApplicationFormState = { status: "success", message: "applied" };
  if (typeof applicationId === "string") {
    outcome.applicationId = applicationId;
    if (result.data.allowWhatsAppDelivery) {
      try {
        outcome.whatsappHandoffUrl = await createApplicationWhatsAppHandoffUrl(
          applicationId,
          user.id,
        ) ?? undefined;
        outcome.whatsappHandoffUnavailable = !outcome.whatsappHandoffUrl;
      } catch (handoffError) {
        // The application and any e-mail outbox are already committed. Keep
        // that success truthful, and let the candidate retry the handoff from
        // My Applications instead of losing the application.
        outcome.whatsappHandoffUnavailable = true;
        console.error("Candidate WhatsApp handoff preparation failed.", {
          error: handoffError instanceof Error ? handoffError.message : "unknown",
        });
      }
    }
  }
  return outcome;
}

export async function prepareWhatsAppApplicationHandoff(
  _previousState: WhatsAppApplicationHandoffState,
  formData: FormData,
): Promise<WhatsAppApplicationHandoffState> {
  const user = await getCurrentUser();
  if (!user || user.status !== "active") {
    return { status: "error", message: "unauthorized" };
  }

  const applicationId = z.string().uuid().safeParse(formData.get("applicationId"));
  if (!applicationId.success) {
    return { status: "error", message: "unavailable" };
  }

  try {
    const url = await createApplicationWhatsAppHandoffUrl(
      applicationId.data,
      user.id,
    );
    return url
      ? { status: "success", url }
      : { status: "error", message: "unavailable" };
  } catch (handoffError) {
    console.error("Candidate WhatsApp handoff retry failed.", {
      error: handoffError instanceof Error ? handoffError.message : "unknown",
    });
    return { status: "error", message: "unavailable" };
  }
}

export async function markApplicationViewed(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user || user.status !== "active") {
    return redirectLocalized("/login");
  }

  const result = applicationIdSchema.safeParse({
    applicationId: formData.get("applicationId"),
  });
  if (!result.success) {
    throw new Error("The application identifier is invalid.");
  }

  const application = await getApplicationForActor(result.data.applicationId);
  if (!application) {
    throw new Error("The application is not available to this company member.");
  }

  const companyId = await getJobCompanyId(application.job_id);
  if (!companyId || !(await isJobCompanyMember(companyId))) {
    throw new Error("The current user is not authorized to view this application.");
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("mark_application_viewed", {
    _application_id: result.data.applicationId,
  });
  if (error) {
    throw new Error("The application view could not be recorded.", {
      cause: error,
    });
  }

  revalidatePath(`${getLocalePrefix(user.locale)}/profile/dashboard`);
  redirect(
    `${getLocalePrefix(user.locale)}/company/dashboard/applications/${result.data.applicationId}`,
  );
}

export async function transitionApplication(
  _previousState: ApplicationFormState,
  formData: FormData,
): Promise<ApplicationFormState> {
  const user = await getCurrentUser();
  if (!user) return { ...initialApplicationFormState, status: "error", message: "unauthorized" };
  const accountError = activeUserError(user.status);
  if (accountError) return { ...initialApplicationFormState, ...accountError };

  const result = applicationTransitionSchema.safeParse({
    applicationId: formData.get("applicationId"),
    nextStatus: formData.get("nextStatus"),
  });
  if (!result.success) {
    return { ...initialApplicationFormState, status: "error", message: "invalid" };
  }

  const application = await getApplicationForActor(result.data.applicationId);
  if (!application) {
    return { ...initialApplicationFormState, status: "error", message: "unauthorized" };
  }
  if (result.data.nextStatus === "withdrawn") {
    if (application.candidate_id !== user.id) {
      return { ...initialApplicationFormState, status: "error", message: "unauthorized" };
    }
  } else {
    if (application.candidate_id === user.id) {
      return { ...initialApplicationFormState, status: "error", message: "unauthorized" };
    }
    const companyId = await getJobCompanyId(application.job_id);
    if (!companyId || !(await isJobCompanyMember(companyId))) {
      return { ...initialApplicationFormState, status: "error", message: "unauthorized" };
    }
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("transition_application", {
    _application_id: result.data.applicationId,
    _next_status: result.data.nextStatus,
  });
  if (error) {
    if (error.code === "42501") {
      return { ...initialApplicationFormState, status: "error", message: "unauthorized" };
    }
    if (error.code === "22023") {
      return { ...initialApplicationFormState, status: "error", message: "transitionFailed" };
    }
    console.error("Application status transition failed.", { code: error.code });
    return { ...initialApplicationFormState, status: "error", message: "transitionFailed" };
  }

  revalidatePath(`${getLocalePrefix(user.locale)}/profile/dashboard`);
  revalidatePath(`${getLocalePrefix(user.locale)}/company/dashboard`);
  return { status: "success", message: "updated" };
}

export async function reviewJob(
  _previousState: JobReviewFormState,
  formData: FormData,
): Promise<JobReviewFormState> {
  const user = await getCurrentUser();
  if (!user) return { ...initialReviewFormState, status: "error", message: "unauthorized" };
  const accountError = activeUserError(user.status);
  if (accountError) return { ...initialReviewFormState, ...accountError };

  const result = jobReviewSchema.safeParse({
    jobId: formData.get("jobId"),
    decision: formData.get("decision"),
    reviewNote: formData.get("reviewNote") ?? "",
  });
  if (!result.success) {
    return { ...initialReviewFormState, status: "error", message: "invalid" };
  }

  if (!(await hasPlatformRole("platform_admin"))) {
    return { ...initialReviewFormState, status: "error", message: "unauthorized" };
  }

  // The route's MFA gate is presentation, not an authorization boundary.
  // Re-check AAL2 inside the server action so a forged direct action POST
  // cannot moderate a listing from an AAL1 session.
  const mfa = await getPlatformAdminMfaStatus();
  if (!mfa.aal2) {
    return { ...initialReviewFormState, status: "error", message: "unauthorized" };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("review_job", {
    _job_id: result.data.jobId,
    _decision: result.data.decision,
    _review_note: result.data.reviewNote || null,
  });
  if (error) {
    if (error.code === "42501") {
      return { ...initialReviewFormState, status: "error", message: "unauthorized" };
    }
    if (error.code === "22023") {
      return { ...initialReviewFormState, status: "error", message: "reviewFailed" };
    }
    console.error("Job moderation decision failed.", { code: error.code });
    return { ...initialReviewFormState, status: "error", message: "reviewFailed" };
  }

  const prefix = getLocalePrefix(user.locale);
  revalidatePath(`${prefix}/admin/jobs`);
  revalidatePath(`${prefix}/company/jobs`);
  revalidatePath(`${prefix}/company/dashboard`);
  return { status: "success", message: "reviewed" };
}


/**
 * Platform administrators may publish an already-approved platform listing
 * without consuming an employer package. The database RPC independently
 * enforces active-admin + AAL2 authorization and records the audit event.
 */


async function getAal2PlatformAdmin() {
  const user = await getCurrentUser();
  if (!user || user.status !== "active" || !(await hasPlatformRole("platform_admin"))) {
    return null;
  }
  const mfa = await getPlatformAdminMfaStatus();
  return mfa.aal2 ? user : null;
}

function slugifyAdminJobTitle(value: string): string {
  const normalized = value
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
  const slug = normalized
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 88)
    .replace(/-+$/g, "");
  return slug.length >= 2 ? slug : "ilan";
}

export async function bulkReviewJobs(
  _previousState: AdminJobBulkActionState,
  formData: FormData,
): Promise<AdminJobBulkActionState> {
  const result = bulkJobReviewSchema.safeParse({
    jobIds: formData.getAll("jobIds"),
    decision: formData.get("decision"),
    reviewNote: formData.get("reviewNote") ?? "",
  });
  if (!result.success) {
    return { status: "error", message: "invalid" };
  }

  const user = await getAal2PlatformAdmin();
  if (!user) return { status: "error", message: "unauthorized" };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_bulk_review_jobs", {
    _job_ids: result.data.jobIds,
    _decision: result.data.decision,
    _review_note: result.data.reviewNote || null,
  });
  if (error) {
    if (error.code === "42501") return { status: "error", message: "unauthorized" };
    if (error.code === "22023") return { status: "error", message: "invalid" };
    console.error("Bulk job moderation failed.", { code: error.code });
    return { status: "error", message: "bulkReviewFailed" };
  }

  const prefix = getLocalePrefix(user.locale);
  revalidatePath(`${prefix}/admin/jobs`);
  revalidatePath(`${prefix}/company/jobs`);
  revalidatePath(`${prefix}/company/dashboard`);
  return {
    status: "success",
    message: "bulkReviewed",
    count: typeof data === "number" ? data : result.data.jobIds.length,
  };
}

export async function bulkDeletePendingJobs(
  _previousState: AdminJobBulkActionState,
  formData: FormData,
): Promise<AdminJobBulkActionState> {
  const result = bulkJobDeleteSchema.safeParse({
    jobIds: formData.getAll("jobIds"),
  });
  if (!result.success) {
    return { status: "error", message: "invalid" };
  }

  const user = await getAal2PlatformAdmin();
  if (!user) return { status: "error", message: "unauthorized" };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_bulk_delete_pending_jobs", {
    _job_ids: result.data.jobIds,
  });
  if (error) {
    if (error.code === "42501") return { status: "error", message: "unauthorized" };
    if (error.code === "22023" || error.code === "23503") {
      return { status: "error", message: "bulkDeleteFailed" };
    }
    console.error("Bulk pending-job deletion failed.", { code: error.code });
    return { status: "error", message: "bulkDeleteFailed" };
  }

  const prefix = getLocalePrefix(user.locale);
  revalidatePath(`${prefix}/admin/jobs`);
  revalidatePath(`${prefix}/company/jobs`);
  revalidatePath(`${prefix}/company/dashboard`);
  return {
    status: "success",
    message: "bulkDeleted",
    count: typeof data === "number" ? data : result.data.jobIds.length,
  };
}

export async function adminBulkCreateJobs(
  _previousState: AdminJobBulkActionState,
  formData: FormData,
): Promise<AdminJobBulkActionState> {
  const rawJobs = formData.get("jobsJson");
  if (typeof rawJobs !== "string" || rawJobs.length > 250_000) {
    return { status: "error", message: "invalid" };
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(rawJobs);
  } catch {
    return { status: "error", message: "invalid" };
  }

  const result = adminManualJobsSchema.safeParse(decoded);
  if (!result.success) {
    return { status: "error", message: "invalid" };
  }

  const user = await getAal2PlatformAdmin();
  if (!user) return { status: "error", message: "unauthorized" };

  const usedSlugs = new Map<string, number>();
  const jobs = result.data.map((job) => {
    const base = slugifyAdminJobTitle(job.title);
    const key = `${job.companyId}:${base}`;
    const occurrence = (usedSlugs.get(key) ?? 0) + 1;
    usedSlugs.set(key, occurrence);
    const suffix = occurrence > 1 ? `-${occurrence}` : "";
    const slug = `${base.slice(0, 100 - suffix.length)}${suffix}`;
    return {
      companyId: job.companyId,
      title: job.title,
      slug,
      summary: job.summary,
      description: job.description,
      requirements: job.requirements,
      responsibilities: job.responsibilities,
      jobType: job.jobType,
      workplaceMode: job.workplaceMode,
      district: job.district,
      applicationContactEmail: job.applicationContactEmail,
    };
  });

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_bulk_create_jobs", {
    _jobs: jobs as unknown as import("@/types/database").Json,
  });
  if (error) {
    if (error.code === "42501") return { status: "error", message: "unauthorized" };
    if (error.code === "22023" || error.code === "23503" || error.code === "23505") {
      return { status: "error", message: "invalid" };
    }
    console.error("Bulk admin job creation failed.", { code: error.code });
    return { status: "error", message: "bulkCreateFailed" };
  }

  const prefix = getLocalePrefix(user.locale);
  revalidatePath(`${prefix}/admin/jobs`);
  revalidatePath(`${prefix}/company/jobs`);
  return {
    status: "success",
    message: "bulkCreated",
    count: typeof data === "number" ? data : jobs.length,
  };
}


export async function adminPublishApprovedJob(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user || user.status !== "active" || !(await hasPlatformRole("platform_admin"))) {
    throw new Error("An active platform administrator is required.");
  }
  const mfa = await getPlatformAdminMfaStatus();
  if (!mfa.aal2) {
    redirect(`${getLocalePrefix(user.locale)}/admin/jobs?publishError=mfa`);
  }
  const jobId = z.string().uuid().safeParse(formData.get("jobId"));
  if (!jobId.success) {
    redirect(`${getLocalePrefix(user.locale)}/admin/jobs?publishError=invalid`);
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_publish_approved_job", {
    _job_id: jobId.data,
  });
  if (error) {
    console.error("Admin manual job publication failed.", { code: error.code });
    redirect(`${getLocalePrefix(user.locale)}/admin/jobs?publishError=failed`);
  }
  const prefix = getLocalePrefix(user.locale);
  revalidatePath(`${prefix}/admin/jobs`);
  revalidatePath(`${prefix}/jobs`);
  revalidatePath(`${prefix}/companies`);
  revalidatePath(`${prefix}/sitemap.xml`);
  redirect(`${prefix}/admin/jobs?published=1`);
}
