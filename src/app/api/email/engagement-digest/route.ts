import { createHash } from "node:crypto";
import { getAppBaseUrl } from "@/server/config/app-url";
import { createSupabaseServiceClient } from "@/server/db/supabase-server";
import { sendEngagementEmail } from "@/server/email/mailer";
import { jsonNoStore } from "@/server/http/no-store-response";
import {
  isUnsubscribeSigningConfigured,
  unsubscribeUrlFor,
} from "@/server/email/unsubscribe-token-core";
import type { EngagementJob } from "../../../../../supabase/functions/_shared/email-render.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BATCH_SIZE = 20;
const SEND_SPACING_MS = 500;
const DIGEST_JOB_COUNT = 5;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Candidate job-announcement sender. It runs on a schedule through the
 * dedicated mail-ingress host and requires a bearer secret. The recipient RPC
 * itself is the security boundary: active candidate workspace, candidate
 * profile, confirmed email, explicit versioned job-email consent, no active
 * employer membership and no global promotional opt-out. The email includes
 * only jobs that became publicly published during the last 24 hours. Every
 * message carries a signed one-click unsubscribe link and a Resend idempotency
 * key derived from the UTC day, the exact published-job set and recipient.
 * One bounded recipient page is processed per invocation.
 */

type EngagementRecipient = {
  user_id: string;
  email: string;
  display_name: string | null;
  locale: string | null;
  marketing_consent: boolean;
  marketing_consent_at: string | null;
  marketing_consent_version: string | null;
};

export async function POST(request: Request) {
  const secret = process.env.ENGAGEMENT_CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return jsonNoStore({ message: "Unauthorized" }, { status: 401 });
  }

  const after = new URL(request.url).searchParams.get("after");
  if (after !== null && !UUID_PATTERN.test(after)) {
    return jsonNoStore({ message: "Invalid recipient cursor" }, { status: 400 });
  }

  const supabase = createSupabaseServiceClient();
  if (!supabase) {
    return jsonNoStore(
      { message: "Candidate job-announcement delivery is not configured" },
      { status: 503 },
    );
  }
  if (!isUnsubscribeSigningConfigured()) {
    return jsonNoStore(
      { message: "Unsubscribe signing is not configured" },
      { status: 503 },
    );
  }

  let jobs: EngagementJob[];
  try {
    jobs = await loadDigestJobs(supabase);
  } catch (error) {
    console.error("Digest jobs could not be loaded.", {
      error: error instanceof Error ? error.name : "unknown_error",
    });
    return jsonNoStore(
      { message: "New published jobs are temporarily unavailable" },
      { status: 502 },
    );
  }
  if (jobs.length === 0) {
    return jsonNoStore({
      message: "No new published jobs",
      sent: 0,
      failed: 0,
      complete: true,
      nextCursor: null,
    });
  }

  const siteUrl = getAppBaseUrl();
  const campaignDay = new Date().toISOString().slice(0, 10);
  const campaignJobsKey = createHash("sha256")
    .update(jobs.map((job) => job.url ?? job.title).join("\n"))
    .digest("hex")
    .slice(0, 24);
  let sent = 0;
  let failed = 0;

  const { data, error } = await supabase.rpc("list_candidate_job_announcement_recipients", {
    _after: after,
    _batch_size: BATCH_SIZE,
  });
  if (error) {
    console.error("Candidate job-announcement recipients could not be listed.", {
      code: error.code,
    });
    return jsonNoStore(
      { message: "Recipient list is temporarily unavailable", sent, failed },
      { status: 502 },
    );
  }

  const recipients = (data ?? []) as EngagementRecipient[];

  const consentEvidenceIsValid = recipients.every((recipient) => {
    if (
      recipient.marketing_consent !== true ||
      typeof recipient.marketing_consent_at !== "string" ||
      typeof recipient.marketing_consent_version !== "string" ||
      recipient.marketing_consent_version.trim().length === 0 ||
      recipient.marketing_consent_version.length > 64
    ) {
      return false;
    }

    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(
        recipient.marketing_consent_at,
      )
    ) {
      return false;
    }

    const consentAt = Date.parse(recipient.marketing_consent_at);
    return Number.isFinite(consentAt) && consentAt <= Date.now();
  });
  if (!consentEvidenceIsValid) {
    console.error("Candidate job-email recipient page is missing affirmative consent evidence.");
    return jsonNoStore(
      { message: "Affirmative candidate job-email consent evidence is unavailable", sent: 0, failed: 0 },
      { status: 503 },
    );
  }

  for (let index = 0; index < recipients.length; index += 1) {
    const recipient = recipients[index];
    const unsubscribeUrl = unsubscribeUrlFor(
      recipient.email,
      siteUrl,
      recipient.locale,
    );
    if (!unsubscribeUrl) {
      failed += 1;
      continue;
    }

    try {
      const accepted = await sendEngagementEmail({
        to: recipient.email,
        locale: recipient.locale,
        name: recipient.display_name,
        jobs,
        unsubscribeUrl,
        campaignId: `${campaignDay}/${campaignJobsKey}/${recipient.user_id}`,
      });
      // A Resend rejection comes back as `false`, so the return value is
      // the only place a rejected send is visible.
      if (accepted) sent += 1;
      else failed += 1;
    } catch (error) {
      failed += 1;
      console.error("Candidate job-announcement email could not be sent.", {
        error: error instanceof Error ? error.name : "unknown_error",
      });
    }

    if (index < recipients.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, SEND_SPACING_MS));
    }
  }

  const complete = recipients.length < BATCH_SIZE;
  const nextCursor = complete ? null : recipients[recipients.length - 1]?.user_id ?? null;
  if (!complete && (!nextCursor || nextCursor === after)) {
    console.error("Engagement recipient cursor did not advance.");
    return jsonNoStore(
      { message: "Recipient cursor did not advance", sent, failed },
      { status: 502 },
    );
  }

  return jsonNoStore({
    message: complete ? "Candidate job announcements complete" : "Candidate job announcements page complete",
    sent,
    failed,
    complete,
    nextCursor,
  });
}

/**
 * Stable campaign identity for the UTC week, so retries or workflow replays on
 * another day of the same week reuse the same provider idempotency key.
 */
export function engagementWeekKey(value: Date): string {
  if (!Number.isFinite(value.getTime())) {
    throw new RangeError("value must be a valid date");
  }
  const monday = new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
  const daysSinceMonday = (monday.getUTCDay() + 6) % 7;
  monday.setUTCDate(monday.getUTCDate() - daysSinceMonday);
  return monday.toISOString().slice(0, 10);
}

async function loadDigestJobs(
  supabase: NonNullable<ReturnType<typeof createSupabaseServiceClient>>,
): Promise<EngagementJob[]> {
  const { data, error } = await supabase.rpc("search_public_jobs", {
    _query: "",
    _district: null,
    _job_type: null,
    _workplace_mode: null,
    _page: 1,
  });
  if (error) throw new Error("search_public_jobs_failed", { cause: error });
  if (!data || typeof data !== "object") {
    throw new Error("search_public_jobs_returned_no_data");
  }

  const jobs = (data as { jobs?: unknown }).jobs;
  if (!Array.isArray(jobs)) {
    throw new Error("search_public_jobs_returned_invalid_shape");
  }

  const now = Date.now();
  const publishedSince = now - 24 * 60 * 60 * 1_000;
  const baseUrl = getAppBaseUrl();
  return jobs.flatMap((job) => {
    if (
      typeof job !== "object" ||
      job === null ||
      typeof (job as { title?: unknown }).title !== "string" ||
      typeof (job as { slug?: unknown }).slug !== "string" ||
      typeof (job as { published_at?: unknown }).published_at !== "string"
    ) {
      return [];
    }

    const publishedAt = Date.parse((job as { published_at: string }).published_at);
    if (!Number.isFinite(publishedAt) || publishedAt < publishedSince || publishedAt > now) {
      return [];
    }

    const title = (job as { title: string }).title;
    const slug = (job as { slug: string }).slug;
    const company = (job as { company?: { name?: unknown } }).company;
    return [
      {
        title,
        company: typeof company?.name === "string" ? company.name : "",
        url: new URL(`/jobs/${slug}`, baseUrl).toString(),
      },
    ];
  }).slice(0, DIGEST_JOB_COUNT);
}
