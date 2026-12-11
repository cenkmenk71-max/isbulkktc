import { createSupabaseServiceClient } from "@/server/db/supabase-server";
import { getCurrentUser } from "@/server/auth/session";
import { isJobCompanyMember } from "@/server/dal/jobs";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return jsonError("Forbidden", 403);

  const supabase = createSupabaseServiceClient();

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("status")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    throw new Error("The resume download account status could not be checked.", {
      cause: profileError,
    });
  }
  if (!profile || profile.status !== "active") {
    return jsonError("Forbidden", 403);
  }

  const { data: resume, error: resumeError } = await supabase
    .from("resumes")
    .select("id, candidate_id, original_filename, storage_path")
    .eq("id", id)
    .maybeSingle();

  if (resumeError) {
    throw new Error("The requested resume could not be loaded.", {
      cause: resumeError,
    });
  }
  if (!resume) return jsonError("Resume not found", 404);

  const isOwner = resume.candidate_id === user.id;
  let isEmployer = false;

  if (!isOwner) {
    const applicationId = new URL(request.url).searchParams.get("applicationId");
    if (applicationId) {
      const { data: application, error: applicationError } = await supabase
        .from("applications")
        .select("job_id, resume_id")
        .eq("id", applicationId)
        .eq("resume_id", id)
        .maybeSingle();

      if (applicationError) {
        throw new Error("The application-to-resume relationship could not be checked.", {
          cause: applicationError,
        });
      }

      if (application) {
        const { data: job, error: jobError } = await supabase
          .from("jobs")
          .select("company_id")
          .eq("id", application.job_id)
          .maybeSingle();

        if (jobError) {
          throw new Error("The application company could not be checked.", {
            cause: jobError,
          });
        }

        if (job) {
          isEmployer = await isJobCompanyMember(job.company_id);
        }
      }
    }
  }

  if (!isOwner && !isEmployer) {
    return jsonError("Forbidden: You do not own this resume", 403);
  }

  // The bucket deliberately has no client Storage policy (default deny).
  // Service role streams bytes only after ownership/company authorization.
  const { data, error: downloadError } = await supabase.storage
    .from("private-resumes")
    .download(resume.storage_path);

  if (downloadError || !data) return jsonError("File not found", 404);

  const filename = sanitizeFileName(resume.original_filename);
  const asciiFallback = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "");
  const utf8Value = encodeURIComponent(filename);

  return new Response(data as BodyInit, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${asciiFallback}"; filename*=UTF-8''${utf8Value}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function jsonError(error: string, status: number): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    },
  });
}

function sanitizeFileName(filename: string): string {
  return filename
    .replace(/[\x00-\x1f\x7f]/g, "")
    .replace(/["\\]/g, "")
    .replace(/\//g, "_")
    .trim();
}
