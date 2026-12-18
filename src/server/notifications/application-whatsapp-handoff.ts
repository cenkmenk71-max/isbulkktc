import "server-only";

import { createSupabaseServiceClient } from "@/server/db/supabase-server";
import { buildWhatsAppApplicationHandoffUrl } from "@/features/jobs/whatsapp-handoff";

/**
 * Prepare a candidate-initiated WhatsApp handoff for an application the
 * candidate owns. The CV link is signed, download-only and short-lived.
 * This never marks a WhatsApp message as sent or delivered.
 */
export async function createApplicationWhatsAppHandoffUrl(
  applicationId: string,
  candidateId: string,
): Promise<string | null> {
  const supabase = createSupabaseServiceClient();

  const { data: application, error: applicationError } = await supabase
    .from("applications")
    .select("id, job_id, candidate_id, resume_id, whatsapp_delivery_consent, status")
    .eq("id", applicationId)
    .eq("candidate_id", candidateId)
    .maybeSingle();

  if (applicationError) {
    throw new Error("The candidate application could not be verified.", {
      cause: applicationError,
    });
  }
  if (
    !application ||
    !application.whatsapp_delivery_consent ||
    !application.resume_id ||
    !["submitted", "reviewing", "shortlisted"].includes(application.status)
  ) {
    return null;
  }

  const { data: automaticWhatsappDelivery, error: outboxError } = await supabase
    .from("direct_application_whatsapp_outbox")
    .select("id, delivery_status")
    .eq("application_id", application.id)
    .order("created_at", { ascending: false })
    .limit(1);

  if (outboxError) {
    throw new Error("The WhatsApp provider delivery status could not be checked.", {
      cause: outboxError,
    });
  }
  // Meta/API delivery already has a durable queue and status tracker. Do not
  // also offer a second candidate-side send that could duplicate the CV.
  if (automaticWhatsappDelivery?.length && automaticWhatsappDelivery[0].delivery_status !== "failed") return null;

  const { data: job, error: jobError } = await supabase
    .from("jobs")
    .select("id, company_id, title, status, admin_published, admin_application_delivery, application_contact_phone")
    .eq("id", application.job_id)
    .maybeSingle();

  if (jobError) {
    throw new Error("The application listing could not be verified.", {
      cause: jobError,
    });
  }
  if (
    !job ||
    job.status !== "published" ||
    !(job.admin_published || job.admin_application_delivery)
  ) {
    return null;
  }

  const { data: activeEmployers, error: membersError } = await supabase
    .from("company_members")
    .select("user_id")
    .eq("company_id", job.company_id)
    .eq("status", "active")
    .in("membership_role", ["owner", "recruiter"])
    .limit(1);

  if (membersError) {
    throw new Error("The listing's employer ownership could not be checked.", {
      cause: membersError,
    });
  }
  if (activeEmployers?.length) return null;

  const [{ data: company, error: companyError }, { data: recipient, error: recipientError }] =
    await Promise.all([
      supabase.from("companies").select("name, phone").eq("id", job.company_id).maybeSingle(),
      supabase
        .from("admin_job_application_recipients")
        .select("recipient_whatsapp_phone")
        .eq("job_id", job.id)
        .maybeSingle(),
    ]);

  if (companyError || recipientError) {
    throw new Error("The employer's WhatsApp destination could not be verified.", {
      cause: companyError ?? recipientError,
    });
  }
  if (!company) return null;

  const phone =
    recipient?.recipient_whatsapp_phone ||
    job.application_contact_phone ||
    company.phone ||
    null;
  if (!phone) return null;

  const { data: resume, error: resumeError } = await supabase
    .from("resumes")
    .select("storage_path, original_filename, mime_type, file_size_bytes, status")
    .eq("id", application.resume_id)
    .eq("candidate_id", candidateId)
    .maybeSingle();

  if (resumeError) {
    throw new Error("The candidate CV could not be verified.", {
      cause: resumeError,
    });
  }
  if (
    !resume ||
    !["uploaded", "parsed"].includes(resume.status) ||
    resume.mime_type !== "application/pdf" ||
    resume.file_size_bytes < 1 ||
    resume.file_size_bytes > 25 * 1024 * 1024
  ) {
    return null;
  }

  const { data: signedFile, error: signedFileError } = await supabase.storage
    .from("private-resumes")
    .createSignedUrl(resume.storage_path, 60 * 60 * 24 * 3, {
      download: resume.original_filename,
    });

  if (signedFileError || !signedFile?.signedUrl) {
    throw new Error("A temporary CV download link could not be created.", {
      cause: signedFileError,
    });
  }

  return buildWhatsAppApplicationHandoffUrl({
    phone,
    companyName: company.name,
    jobTitle: job.title,
    signedResumeUrl: signedFile.signedUrl,
    applicationId,
  });
}
