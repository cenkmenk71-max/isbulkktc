import "server-only";

import { Resend } from "resend";
import { getAppBaseUrl } from "@/server/config/app-url";
import { classifyResendApiKey } from "@/server/config/resend-key";
import { getLocalePrefix, type AppLocale } from "@/i18n/routing";
import {
  renderEngagementEmail,
  renderFeedbackAcknowledgement,
  renderFeedbackTeamEmail,
  renderJobPublishedEmail,
  renderMarketingEmail,
  renderMarketingConsentConfirmation,
  renderResumeReceivedEmail,
  renderSalesAcknowledgement,
  renderSalesTeamEmail,
  renderWelcomeEmail,
  type EngagementJob,
  type RenderedEmail,
  type WelcomeAudience,
} from "../../../supabase/functions/_shared/email-render.ts";
import { resolveEmailLocale } from "../../../supabase/functions/_shared/email-copy.ts";
import {
  renderCompanyProfileAcknowledgement,
  renderCompanyProfileTeamEmail,
  type CompanyProfileSubmission,
} from "./company-profile-render";
import {
  renderCompanyProfileVerifiedEmployerEmail,
  renderCompanyProfileVerifiedAdminEmail,
} from "./company-profile-verified-render";
import { renderJobPublishedAdminEmail } from "./job-published-admin-render";
import { renderJobMatchAlert } from "./job-match-alert-render";
import { renderPackageActivationEmail } from "./package-activation-render";
import { buildEmailHeaders, type EmailHeaders } from "./email-headers";
import { EMAIL_HEALTH_EVENT, reportDeliveryFailure } from "./delivery-health";

/**
 * Node-side transactional mailer for emails that originate in a Next.js server
 * action (welcome, feedback, sales, job published, résumé received) rather than
 * the Supabase notification worker.
 *
 * A provider error or a missing RESEND_API_KEY is swallowed inside `deliver`, so
 * a delivery problem never fails the caller's primary action. Resolving the app
 * base URL can still throw on misconfiguration, so callers must wrap the send in
 * a try/catch and treat a failure as non-fatal (see `submitFeedback`). The
 * worker-owned application notifications keep their own queue and are not sent
 * from here.
 */

const DEFAULT_FROM = "İşBul KKTC <info@isbulkktc.com>";

/**
 * The acquisition family sends from a monitored, reply-able mailbox rather than
 * `info@…`: a prospect who replies to an outreach message must reach a human,
 * and `info@` is the address the site already publishes as the contact point.
 * Kept separate from `DEFAULT_FROM` so a transactional send is unaffected.
 */
const MARKETING_FROM = "İşBul KKTC <info@isbulkktc.com>";

function getResend(): Resend | null {
  const status = classifyResendApiKey(process.env.RESEND_API_KEY);
  if (status === "missing") {
    // Legitimately optional (local dev, preview without mail). A warning, not an
    // error, and the single place the reason is reported.
    console.warn("Outbound email skipped: RESEND_API_KEY is not configured.");
    return null;
  }
  if (status === "malformed") {
    // Present but not a Resend key (a copied Supabase token, a truncated value).
    // Reporting it as "not configured" hid the real cause for months (#186), so
    // name it distinctly; a health signal keyed on `event` can alert on it.
    console.error(EMAIL_HEALTH_EVENT, {
      event: "resend_key_malformed",
      message: "RESEND_API_KEY is set but is not a Resend key (expected `re_…`).",
    });
    return null;
  }

  // Preview deployments use NODE_ENV=production as well. VERCEL_ENV is checked
  // separately so only the production deployment can use a production Resend key.
  if (
    process.env.NODE_ENV !== "production" ||
    (process.env.VERCEL_ENV !== undefined &&
      process.env.VERCEL_ENV !== "production")
  ) {
    console.warn(
      "Outbound email is disabled outside the production environment.",
      { vercelEnvironment: process.env.VERCEL_ENV ?? "non-vercel" },
    );
    return null;
  }

  return new Resend(process.env.RESEND_API_KEY!.trim());
}

function fromAddress(): string {
  return process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM;
}

/** Team inbox for inbound feedback; falls back to the sales contact. */
export function getFeedbackInbox(): string | null {
  const inbox =
    process.env.FEEDBACK_INBOX_EMAIL?.trim() ||
    process.env.SALES_CONTACT_EMAIL?.trim();
  return inbox && inbox.includes("@") ? inbox : null;
}

/**
 * Inbox that receives company-profile review alerts (#465); falls back to the
 * feedback inbox, then the sales contact. Without it a new submission has no
 * destination and the employer's message disappears silently.
 */
export function getCompanyReviewInbox(): string | null {
  const inbox =
    process.env.COMPANY_REVIEW_INBOX_EMAIL?.trim() || getFeedbackInbox();
  return inbox && inbox.includes("@") ? inbox : null;
}

/**
 * The monitored mailbox a reply to an outbound message should reach. The
 * default `from` is `info@…`, so without a `Reply-To` a reply disappears
 * (#196). Falls back to the sales contact, then the feedback inbox, then to
 * the monitored `info@` mailbox itself.
 */
function getReplyToInbox(): string | null {
  const inbox =
    process.env.SALES_INBOX_EMAIL?.trim() ||
    process.env.SALES_CONTACT_EMAIL?.trim() ||
    getFeedbackInbox() ||
    "info@isbulkktc.com";
  return inbox && inbox.includes("@") ? inbox : null;
}

function localeUrl(locale: AppLocale, path: string): string {
  return new URL(`${getLocalePrefix(locale)}${path}`, getAppBaseUrl()).toString();
}

const MAX_RESEND_SEND_RETRIES = 1;
const MAX_RESEND_RETRY_DELAY_MS = 1_500;

function resendRetryDelayMs(
  error: { name: string; statusCode: number | null },
  headers: Record<string, string> | null,
  attempt: number,
): number | null {
  const retryable =
    error.name === "rate_limit_exceeded" ||
    (error.statusCode !== null && error.statusCode >= 500);
  if (!retryable) return null;

  const retryAfter = Object.entries(headers ?? {}).find(
    ([name]) => name.toLowerCase() === "retry-after",
  )?.[1];

  let delayMs: number;
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && retryAfter.trim() !== "") {
      delayMs = seconds * 1_000;
    } else {
      const retryAt = Date.parse(retryAfter);
      if (!Number.isFinite(retryAt)) return null;
      delayMs = retryAt - Date.now();
    }
  } else {
    delayMs = 500 * 2 ** attempt;
  }

  // Never retry earlier than the provider requests; defer to reconciliation if
  // its requested wait exceeds this Vercel request's bounded retry budget.
  return Number.isFinite(delayMs) && delayMs >= 0 &&
    delayMs <= MAX_RESEND_RETRY_DELAY_MS
    ? delayMs
    : null;
}

/**
 * Returns whether Resend *accepted* the message (queued it), not whether the
 * recipient's server later delivered it — only the webhook sees that. The
 * distinction matters to a caller that advances state on a send: a rejection
 * and a missing key both return `false` instead of throwing, because the SDK
 * reports a rejection as a value. A caller that must not lose a recipient reads
 * the return value rather than relying on an exception that never comes.
 */
async function deliver(
  email: RenderedEmail,
  to: string,
  idempotencyKey: string,
  options: { unsubscribeUrl?: string; from?: string } = {},
): Promise<boolean> {
  const resend = getResend();
  if (!resend) {
    // The reason (missing vs malformed) was reported by `getResend`. Nothing
    // was sent, so this is not a success.
    return false;
  }
  // `Reply-To` on every message, `List-Unsubscribe` only on the promotional
  // family (the caller passes `unsubscribeUrl` there) — RFC 8058 one-click.
  const extra: EmailHeaders = buildEmailHeaders({
    replyToInbox: getReplyToInbox(),
    unsubscribeUrl: options.unsubscribeUrl,
  });
  try {
    for (let attempt = 0; attempt <= MAX_RESEND_SEND_RETRIES; attempt += 1) {
      const result = await resend.emails.send(
        {
          from: options.from ?? fromAddress(),
          to: [to],
          subject: email.subject,
          html: email.html,
          text: email.text,
          ...extra,
        },
        // A retry is the same logical send; reuse its idempotency key.
        { idempotencyKey },
      );

      if (!result.error) return true;

      const retryDelay = resendRetryDelayMs(result.error, result.headers, attempt);
      if (retryDelay !== null && attempt < MAX_RESEND_SEND_RETRIES) {
        console.warn("Resend temporarily rejected an email; retrying once.", {
          code: result.error.name,
          statusCode: result.error.statusCode,
          retryInMs: retryDelay,
          attempt: attempt + 1,
        });
        await new Promise((resolve) => setTimeout(resolve, retryDelay));
        continue;
      }

      reportDeliveryFailure(result.error);
      return false;
    }

    return false;
  } catch (error) {
    // Defence in depth. `resend`'s `fetchRequest` catches its own failures and
    // *returns* them (`{error}` above), so a thrown error here is unexpected —
    // an abort-signal rethrow, a header-construction bug, or a future SDK
    // change. It is still a delivery failure, so it is reported under the same
    // `email_health` signal rather than a bare sentence a rule cannot match
    // (#186).
    reportDeliveryFailure(error);
    return false;
  }
}

export async function sendWelcomeEmail(input: {
  to: string;
  audience: WelcomeAudience;
  locale: string | null | undefined;
  name?: string | null;
  userId: string;
}): Promise<void> {
  const locale = resolveEmailLocale(input.locale);
  const actionPath =
    input.audience === "employer" ? "/company/dashboard" : "/profile/dashboard";
  const email = renderWelcomeEmail({
    locale,
    siteUrl: localeUrl(locale, "/"),
    audience: input.audience,
    name: input.name,
    actionUrl: localeUrl(locale, actionPath),
  });
  await deliver(email, input.to, `welcome/${input.userId}`);
}

export async function sendFeedbackEmails(input: {
  name?: string | null;
  email?: string | null;
  locale: string | null | undefined;
  category?: string | null;
  rating?: number | null;
  message: string;
  feedbackId: string;
}): Promise<void> {
  const locale = resolveEmailLocale(input.locale);
  const siteUrl = localeUrl(locale, "/");

  if (input.email) {
    const acknowledgement = renderFeedbackAcknowledgement({
      locale,
      siteUrl,
      name: input.name,
      email: input.email,
      category: input.category,
      rating: input.rating,
      message: input.message,
      actionUrl: localeUrl(locale, "/jobs"),
    });
    await deliver(acknowledgement, input.email, `feedback-ack/${input.feedbackId}`);
  }

  const inbox = getFeedbackInbox();
  if (inbox) {
    const teamEmail = renderFeedbackTeamEmail({
      locale,
      siteUrl,
      name: input.name,
      email: input.email,
      category: input.category,
      rating: input.rating,
      message: input.message,
      actionUrl: siteUrl,
    });
    await deliver(teamEmail, inbox, `feedback-team/${input.feedbackId}`);
  } else {
    console.warn("Feedback team email skipped: no inbox configured.");
  }
}

/** Sent to the employer when their listing goes live. */
export async function sendJobPublishedEmail(input: {
  to: string;
  locale: string | null | undefined;
  jobTitle: string;
  jobSlug: string;
  jobId: string;
  expiresAt?: string | null;
}): Promise<void> {
  const locale = resolveEmailLocale(input.locale);
  const email = renderJobPublishedEmail({
    locale,
    siteUrl: localeUrl(locale, "/"),
    jobTitle: input.jobTitle,
    jobUrl: localeUrl(locale, `/jobs/${input.jobSlug}`),
    expiresAt: input.expiresAt,
  });
  await deliver(email, input.to, `job-published/${input.jobId}`);
}

/** Sent to info@isbulkktc.com when a job is published. Best-effort. */
export async function sendJobPublishedAdminEmail(input: {
  companyName: string;
  jobTitle: string;
  district: string | null;
  durationDays: number;
  jobSlug: string;
}): Promise<void> {
  const locale = "tr"; // Admin emails always in Turkish
  const email = renderJobPublishedAdminEmail({
    locale,
    siteUrl: localeUrl(locale, "/"),
    companyName: input.companyName,
    jobTitle: input.jobTitle,
    district: input.district,
    durationDays: input.durationDays,
    jobSlug: input.jobSlug,
    actionUrl: localeUrl(locale, "/jobs"),
    adminLink: localeUrl(locale, "/admin/jobs"),
  });
  await deliver(email, "info@isbulkktc.com", `job-published-admin/${input.jobSlug}`);
}

/** Sent to the candidate after a CV import writes their profile. */
export async function sendResumeReceivedEmail(input: {
  to: string;
  locale: string | null | undefined;
  name?: string | null;
  isUpdate?: boolean;
  userId: string;
}): Promise<void> {
  const locale = resolveEmailLocale(input.locale);
  const email = renderResumeReceivedEmail({
    locale,
    siteUrl: localeUrl(locale, "/"),
    name: input.name,
    isUpdate: input.isUpdate,
    profileUrl: localeUrl(locale, "/profile/dashboard"),
  });
  await deliver(
    email,
    input.to,
    `resume-received/${input.userId}/${input.isUpdate ? "update" : "initial"}`,
  );
}

/** Sales/lead flow: receipt to the prospect plus a copy to the team inbox. */
export async function sendSalesLeadEmails(input: {
  companyName?: string | null;
  contactName?: string | null;
  email?: string | null;
  locale: string | null | undefined;
  plan?: string | null;
  durationDays?: number | null;
  note?: string | null;
  leadId: string;
  marketingConsentConfirmationUrl?: string | null;
}): Promise<void> {
  const locale = resolveEmailLocale(input.locale);
  const siteUrl = localeUrl(locale, "/");

  if (input.email) {
    if (input.marketingConsentConfirmationUrl) {
      const confirmation = renderMarketingConsentConfirmation({
        locale,
        siteUrl,
        confirmationUrl: input.marketingConsentConfirmationUrl,
      });
      await deliver(
        confirmation,
        input.email,
        "marketing-consent-confirmation/" + input.leadId,
      );
    }

    const acknowledgement = renderSalesAcknowledgement({
      locale,
      siteUrl,
      companyName: input.companyName,
      contactName: input.contactName,
      email: input.email,
      plan: input.plan,
      durationDays: input.durationDays,
      note: input.note,
      actionUrl: localeUrl(locale, "/packages"),
    });
    await deliver(acknowledgement, input.email, `sales-ack/${input.leadId}`);
  }

  const inbox =
    process.env.SALES_INBOX_EMAIL?.trim() ||
    process.env.SALES_CONTACT_EMAIL?.trim();
  if (inbox && inbox.includes("@")) {
    const teamEmail = renderSalesTeamEmail({
      locale,
      siteUrl,
      companyName: input.companyName,
      contactName: input.contactName,
      email: input.email,
      plan: input.plan,
      durationDays: input.durationDays,
      note: input.note,
      actionUrl: siteUrl,
    });
    await deliver(teamEmail, inbox, `sales-team/${input.leadId}`);
  } else {
    console.warn("Sales team email skipped: no inbox configured.");
  }
}

/**
 * Engagement digest. Promotional, so it is the one family that carries an
 * unsubscribe link; callers must honour the recipient's opt-out. Returns
 * whether Resend accepted the message, so a campaign worker can count a
 * rejection as a failure instead of assuming success.
 */
export async function sendEngagementEmail(input: {
  to: string;
  locale: string | null | undefined;
  name?: string | null;
  jobs: EngagementJob[];
  unsubscribeUrl: string;
  campaignId: string;
}): Promise<boolean> {
  const locale = resolveEmailLocale(input.locale);
  const email = renderEngagementEmail({
    locale,
    siteUrl: localeUrl(locale, "/"),
    name: input.name,
    jobs: input.jobs,
    jobsUrl: localeUrl(locale, "/jobs"),
    unsubscribeUrl: input.unsubscribeUrl,
  });
  // The promotional family carries the one-click unsubscribe header (#196).
  return deliver(email, input.to, `engagement/${input.campaignId}`, {
    from: MARKETING_FROM,
    unsubscribeUrl: input.unsubscribeUrl,
  });
}

/**
 * Company profile submitted for review (#465). Sends the employer an
 * acknowledgement and alerts the review inbox. Both sends are independent and
 * best-effort: `deliver` swallows provider errors, and a caller wraps this in
 * try/catch so a mail problem never fails the primary insert.
 */
export async function sendCompanyProfileEmails(
  input: CompanyProfileSubmission & {
    /** The submitting employer's account email; the acknowledgement recipient. */
    to: string | null | undefined;
    locale: string | null | undefined;
    submissionId: string;
  },
): Promise<void> {
  const locale = resolveEmailLocale(input.locale);
  const siteUrl = localeUrl(locale, "/");

  if (input.to) {
    const acknowledgement = renderCompanyProfileAcknowledgement({
      locale,
      siteUrl,
      companyName: input.companyName,
      actionUrl: localeUrl(locale, "/company/dashboard"),
    });
    await deliver(
      acknowledgement,
      input.to,
      `company-profile-ack/${input.submissionId}`,
    );
  }

  const inbox = getCompanyReviewInbox();
  if (inbox) {
    const teamEmail = renderCompanyProfileTeamEmail({
      locale,
      siteUrl,
      companyName: input.companyName,
      categories: input.categories,
      website: input.website,
      phone: input.phone,
      publicEmail: input.publicEmail,
      address: input.address,
      submittedBy: input.submittedBy,
      actionUrl: localeUrl(locale, "/admin/company-profiles"),
    });
    await deliver(teamEmail, inbox, `company-profile-team/${input.submissionId}`);
  } else {
    console.warn("Company profile review email skipped: no inbox configured.");
  }
}

/**
 * Acquisition / marketing outreach to a prospect the platform has not met.
 *
 * Two things set it apart from every other send here: it goes out from
 * `info@isbulkktc.com` (a monitored, reply-able mailbox — see `MARKETING_FROM`)
 * and it always carries the one-click unsubscribe header, because it is
 * promotional. The caller supplies `unsubscribeUrl` (the same signed link the
 * engagement digest uses) and the campaign id used to key the idempotency, so a
 * retried batch never double-sends. Returns whether Resend accepted the
 * message, so the campaign worker marks a lead `contacted` only on a send that
 * actually happened.
 */
export async function sendMarketingEmail(input: {
  to: string;
  locale: string | null | undefined;
  unsubscribeUrl: string;
  campaignId: string;
}): Promise<boolean> {
  const locale = resolveEmailLocale(input.locale);
  const email = renderMarketingEmail({
    locale,
    siteUrl: localeUrl(locale, "/"),
    unsubscribeUrl: input.unsubscribeUrl,
  });
  return deliver(email, input.to, `marketing/${input.campaignId}`, {
    unsubscribeUrl: input.unsubscribeUrl,
    from: MARKETING_FROM,
  });
}

/** Sent to the employer when their package payment is confirmed and activated. */
export async function sendPackageActivatedEmail(input: {
  to: string;
  locale: string | null | undefined;
  companyName: string;
  packageName: string;
  maxJobs: number;
  jobDurationDays?: number;
  expiresAt: string | null;
  activationId?: string;
}): Promise<void> {
  const locale = resolveEmailLocale(input.locale);
  const email = renderPackageActivationEmail({
    locale,
    siteUrl: localeUrl(locale, "/"),
    companyName: input.companyName,
    packageName: input.packageName,
    maxJobs: input.maxJobs,
    jobDurationDays: input.jobDurationDays,
    expiresAt: input.expiresAt,
    actionUrl: localeUrl(locale, "/company/jobs/new"),
  });
  const idempotencyKey = input.activationId
    ? "package-activated/" + input.activationId
    : "package-activated/" + input.to + "/" + input.packageName;
  await deliver(email, input.to, idempotencyKey);
}

/**
 * Company profile auto-verified (self-serve flow).
 * Sends welcome email to employer with CTA to /packages,
 * and admin notification to info@isbulkktc.com with full company details.
 * Both sends are best-effort and never fail the primary action.
 */
export async function sendCompanyProfileVerifiedEmails(input: {
  employerEmail: string | null | undefined;
  employerLocale: string | null | undefined;
  adminEmail: string | null | undefined;
  companyName: string;
  categories?: string | null;
  website?: string | null;
  phone?: string | null;
  publicEmail?: string | null;
  address?: string | null;
  submittedBy?: string | null;
  submissionId: string;
}): Promise<void> {
  const employerLocale = resolveEmailLocale(input.employerLocale);
  const adminLocale = resolveEmailLocale(input.employerLocale); // admin email uses employer's locale
  const siteUrl = localeUrl(employerLocale, "/");

  // 1. Employer submission-received email with CTA to the company dashboard
  if (input.employerEmail) {
    try {
      const employerEmailRendered = renderCompanyProfileVerifiedEmployerEmail({
        locale: employerLocale,
        siteUrl,
        companyName: input.companyName,
        categories: input.categories,
        website: input.website,
        phone: input.phone,
        publicEmail: input.publicEmail,
        address: input.address,
        actionUrl: localeUrl(employerLocale, "/company/dashboard"),
      });
      await deliver(employerEmailRendered, input.employerEmail, `company-profile-verified-employer/${input.submissionId}`);
    } catch (mailError) {
      console.error("Company profile verified employer email failed.", { error: mailError });
    }
  }

  // 2. Admin review notification to info@isbulkktc.com
  const adminTo = input.adminEmail ?? "info@isbulkktc.com";
  try {
    const adminEmailRendered = renderCompanyProfileVerifiedAdminEmail({
      locale: adminLocale,
      siteUrl,
      companyName: input.companyName,
      categories: input.categories,
      website: input.website,
      phone: input.phone,
      publicEmail: input.publicEmail,
      address: input.address,
      submittedBy: input.submittedBy,
      actionUrl: localeUrl(adminLocale, "/admin/company-profiles"),
    });
    await deliver(adminEmailRendered, adminTo, `company-profile-verified-admin/${input.submissionId}`);
  } catch (mailError) {
    console.error("Company profile verified admin email failed.", { error: mailError });
  }
}

/**
 * Job match alert. Promotional-adjacent: it carries the one-click unsubscribe
 * header so recipients can opt out. Returns whether Resend accepted the
 * message, so a worker can count a rejection as a failure.
 */
export async function sendJobMatchAlert(input: {
  to: string;
  locale: string | null | undefined;
  name?: string | null;
  jobs: { title: string; company: string; url: string }[];
  jobsUrl: string;
  unsubscribeUrl: string;
}): Promise<boolean> {
  const locale = resolveEmailLocale(input.locale);
  const email = renderJobMatchAlert({
    locale,
    name: input.name,
    jobs: input.jobs,
    jobsUrl: input.jobsUrl,
    siteUrl: localeUrl(locale, "/"),
    unsubscribeUrl: input.unsubscribeUrl,
  });
  return deliver(email, input.to, `job-match/${input.jobs.length}`, {
    unsubscribeUrl: input.unsubscribeUrl,
  });
}
