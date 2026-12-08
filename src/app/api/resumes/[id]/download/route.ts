import { createSupabaseServerClient, createSupabaseServiceClient } from "@/server/db/supabase-server";
import { jsonNoStore } from "@/server/http/no-store-response";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const RESUME_BUCKET = "private-resumes";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ResumeRow = {
  id: string;
  original_filename: string;
  storage_path: string;
  mime_type: string;
  candidate_id: string;
  status: string;
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (typeof id !== "string" || !UUID_PATTERN.test(id)) {
    return jsonNoStore({ message: "Not found" }, { status: 404 });
  }

  const server = await createSupabaseServerClient();
  const {
    data: { user },
  } = await server.auth.getUser();

  const service = createSupabaseServiceClient();
  if (!service) {
    return jsonNoStore({ message: "Resume delivery is not configured" }, { status: 503 });
  }

  const { data: resume, error: resumeError } = await service
    .from("resumes")
    .select("id, original_filename, storage_path, mime_type, candidate_id, status")
    .eq("id", id)
    .maybeSingle();

  if (resumeError || !resume) {
    return jsonNoStore({ message: "Not found" }, { status: 404 });
  }

  const row = resume as unknown as ResumeRow;
  if (row.status === "deleted") {
    return jsonNoStore({ message: "Not found" }, { status: 404 });
  }

  const applicationId = new URL(request.url).searchParams.get("applicationId");
  let authorized = false;
  if (user) {
    const { data: profile, error: profileError } = await service
      .from("profiles")
      .select("status")
      .eq("id", user.id)
      .maybeSingle();

    if (!profileError && profile?.status === "active") {
      if (row.candidate_id === user.id) {
        authorized = true;
      } else if (applicationId && UUID_PATTERN.test(applicationId)) {
        const { data: application, error: applicationError } = await service
          .from("applications")
          .select("job_id, resume_id")
          .eq("id", applicationId)
          .eq("resume_id", id)
          .maybeSingle();
        if (!applicationError && application?.resume_id === id) {
          const { data: job, error: jobError } = await service
            .from("jobs")
            .select("company_id")
            .eq("id", application.job_id)
            .maybeSingle();
          if (!jobError && job) {
            const { data: membership, error: membershipError } = await service
              .from("company_members")
              .select("user_id")
              .eq("company_id", job.company_id)
              .eq("user_id", user.id)
              .eq("status", "active")
              .in("membership_role", ["owner", "recruiter"])
              .maybeSingle();
            if (!membershipError && membership) authorized = true;
          }
        }
      }
    }
  }

  if (!authorized) {
    return jsonNoStore({ message: "Forbidden" }, { status: 403 });
  }

  const { data: file, error: downloadError } = await service.storage
    .from(RESUME_BUCKET)
    .download(row.storage_path);

  if (downloadError || !file) {
    return jsonNoStore({ message: "Not found" }, { status: 404 });
  }

  return new Response(file as BodyInit, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": row.mime_type || "application/pdf",
      "Content-Disposition": buildContentDisposition(row.original_filename),
    },
  });
}

/**
 * Sanitize a filename for safe inclusion in a Content-Disposition header.
 * Removes control characters, quotes, backslashes, and path separators that
 * could be used for header injection or path traversal. Falls back to a safe
 * default if the result is empty or too long. Preserves Unicode characters
 * so non-Latin filenames remain readable.
 */
function sanitizeFileName(filename: string): string {
  // Strip control characters (CR, LF, and other control characters)
  let sanitized = filename.replace(/[\x00-\x1f\x7f]/g, "");
  // Strip double quotes and backslashes to prevent header injection
  sanitized = sanitized.replace(/["\\]/g, "");
  // Replace path separators
  sanitized = sanitized.replace(/\//g, "_").replace(/\\/g, "_");
  // Collapse whitespace and trim
  sanitized = sanitized.trim();

  // If sanitized result is empty, use a safe fallback
  if (!sanitized) {
    return "download";
  }

  // Truncate overly long filenames while preserving the extension
  const maxLength = 200;
  if (sanitized.length > maxLength) {
    const lastDot = sanitized.lastIndexOf(".");
    if (lastDot > 0 && lastDot < sanitized.length - 1) {
      const base = sanitized.slice(0, lastDot);
      const ext = sanitized.slice(lastDot);
      return base.slice(0, maxLength - ext.length) + ext;
    }
    return sanitized.slice(0, maxLength);
  }

  return sanitized;
}

/**
 * Build a Content-Disposition header value that is safe against header
 * injection and supports UTF-8 filenames via the filename* parameter
 * per RFC 6266 / RFC 5987.
 */
function buildContentDisposition(filename: string): string {
  const sanitized = sanitizeFileName(filename);
  // ASCII fallback: percent-encode any non-ASCII characters, replace %20 with space
  const asciiFallback = encodeURIComponent(sanitized).replace(/%20/g, " ");
  // UTF-8 value for the filename* parameter
  const utf8Value = encodeURIComponent(sanitized);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${utf8Value}`;
}
