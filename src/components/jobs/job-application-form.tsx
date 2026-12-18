"use client";

import { ArrowRight, CheckCircle2, MessageCircle, ArrowUpRight } from "lucide-react";
import { useActionState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { applyToJob } from "@/features/jobs/actions";
import { Link } from "@/i18n/navigation";
import { getLocalePrefix } from "@/i18n/routing";
import { useTrackConversionOnSuccess } from "@/lib/analytics/conversion-client";
import type { ResumeRow } from "@/features/candidates/resume-schemas";

const initialState = { status: "idle", message: "idle" } as const;

export function JobApplicationForm({
  jobId,
  slug,
  jobTitle,
  companyName,
  contact,
  resumes = [],
  emailApplicationAvailable = false,
  whatsappApplicationAvailable = false,
}: {
  jobId: string;
  slug: string;
  jobTitle?: string;
  companyName?: string;
  contact: { email: string | null; emailConfirmed: boolean } | null;
  resumes?: ResumeRow[];
  emailApplicationAvailable?: boolean;
  whatsappApplicationAvailable?: boolean;
}) {
  const locale = useLocale();
  const t = useTranslations("JobApplication");
  const [state, action, pending] = useActionState(applyToJob, initialState);

  const attachableResumes = (resumes ?? []).filter(
    (resume) => resume.status === "uploaded" || resume.status === "parsed",
  );

  useTrackConversionOnSuccess(state.status, "apply_to_job", { job_id: jobId });

  const prefix = getLocalePrefix(locale);
  const nextPath = `${prefix}/jobs/${slug}`;
  const signInHref = `${prefix}/login?next=${encodeURIComponent(nextPath)}`;
  const signUpHref = `${prefix}/register?next=${encodeURIComponent(nextPath)}`;
  const dashboardHref = `${prefix}/profile/dashboard#my-applications`;

  // A completed submission is a distinct end state, not a disabled form.
  // Replacing the form removes the misleading grey submit button and makes
  // the next action — tracking the application — unmistakable.
  if (state.status === "success") {
    return (
      <section
        className="job-application-card job-application-card--success"
        aria-labelledby="job-application-confirmation-title"
      >
        <article
          className="job-application-confirmation"
          aria-live="polite"
          role="status"
        >
          <div className="job-application-confirmation-heading">
            <span className="job-application-confirmation-icon" aria-hidden="true">
              <CheckCircle2 size={27} strokeWidth={1.8} />
            </span>
            <div>
              <p className="job-application-confirmation-eyebrow">
                {t("messages.confirmationTitle")}
              </p>
              <h2 id="job-application-confirmation-title">
                {t("messages.confirmationTitle")}
              </h2>
            </div>
          </div>

          {jobTitle ? (
            <p className="job-application-confirmation-job">
              {companyName
                ? t("messages.confirmationJob", { jobTitle, companyName })
                : jobTitle}
            </p>
          ) : null}

          <p className="job-application-confirmation-next">
            {t("messages.confirmationNext")}
          </p>

          {state.whatsappHandoffUrl ? (
            <div className="job-application-whatsapp-handoff">
              <p>{t("messages.whatsappHandoffInstructions")}</p>
              <a
                className="button button-outline"
                href={state.whatsappHandoffUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={16} aria-hidden="true" />
                {t("messages.whatsappHandoffOpen")}
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </div>
          ) : state.whatsappHandoffUnavailable ? (
            <p className="job-application-message job-application-message--error" role="alert">
              {t("messages.whatsappHandoffUnavailable")}
            </p>
          ) : null}

          {state.applicationId ? (
            <div className="job-application-reference">
              <span className="job-application-reference-label">
                {t("messages.confirmationId", { applicationId: "" })}
              </span>
              <code>{state.applicationId}</code>
            </div>
          ) : null}

          <div className="job-application-confirmation-actions">
            <Link className="button button-primary" href={dashboardHref}>
              {t("messages.dashboardLink")}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </article>
      </section>
    );
  }

  if (!contact) {
    return (
      <section
        className="job-application-card job-application-card--cta"
        aria-labelledby="job-application-cta-title"
      >
        <h2 id="job-application-cta-title">{t("ctaTitle")}</h2>
        <p>{t("ctaDescription")}</p>
        <div className="job-application-cta-actions">
          <Link className="button button-primary" href={signInHref}>
            {t("ctaSignIn")}
          </Link>
          <Link className="button button-outline" href={signUpHref}>
            {t("ctaSignUp")}
          </Link>
        </div>
        <p className="job-application-cta-note">{t("ctaNote")}</p>
      </section>
    );
  }

  return (
    <section
      className="job-application-card"
      aria-labelledby="job-application-title"
    >
      <article
        className="job-application-transparency"
        aria-labelledby="job-application-transparency-title"
      >
        <h3
          id="job-application-transparency-title"
          className="job-application-transparency-title"
        >
          {t("transparencyTitle")}
        </h3>
        <p className="job-application-transparency-body">
          {t("transparencyBody")}
        </p>
      </article>

      <form
        action={action}
        className="job-application-form"
        aria-labelledby="job-application-title"
      >
        <div className="job-application-form-heading">
          <h2 id="job-application-title">{t("title")}</h2>
          <p>{t("description")}</p>
        </div>
        <input type="hidden" name="jobId" value={jobId} />

        <label htmlFor="job-cover-letter">{t("coverLetterLabel")}</label>
        <textarea
          id="job-cover-letter"
          name="coverLetter"
          rows={5}
          maxLength={5000}
          placeholder={t("coverLetterPlaceholder")}
          aria-describedby="job-cover-letter-hint"
        />
        <p id="job-cover-letter-hint" className="job-application-hint">
          {t("coverLetterHint")}
        </p>

        {whatsappApplicationAvailable ? (
          <label className="job-application-whatsapp-consent" htmlFor="job-whatsapp-delivery-consent">
            <input
              id="job-whatsapp-delivery-consent"
              name="allowWhatsAppDelivery"
              type="checkbox"
              value="true"
              required={!emailApplicationAvailable}
            />
            <span>{t("whatsappDeliveryConsent")}</span>
          </label>
        ) : null}

        {attachableResumes.length > 0 ? (
          <>
            <label htmlFor="job-resume">{t("resumeLabel")}</label>
            <select
              id="job-resume"
              name="resumeId"
              className="job-application-resume-select"
              required
            >
              <option value="">{t("resumePlaceholder")}</option>
              {attachableResumes.map((resume) => (
                <option key={resume.id} value={resume.id}>
                  {resume.title || resume.original_filename}
                </option>
              ))}
            </select>
          </>
        ) : (
          <div className="job-application-resume-card job-application-resume-card--empty">
            <h3 className="job-application-resume-card-title">
              {t("noResumeCardTitle")}
            </h3>
            <p className="job-application-resume-card-body">
              {t("noResumeCardBody")}
            </p>
            <Link
              className="button button-outline job-application-resume-card-link"
              href={`${prefix}/profile/cvs`}
            >
              {t("resumeRegisterLink")}
            </Link>
          </div>
        )}

        {attachableResumes.length > 0 ? (
          <button
            className="button button-primary job-application-submit"
            type="submit"
            disabled={pending}
          >
            <ArrowRight size={16} aria-hidden="true" />
            {pending ? t("submitting") : t("submit")}
          </button>
        ) : null}
      </form>

      {state.status === "error" ? (
        <p
          className="job-application-message job-application-message--error"
          role="alert"
          aria-live="polite"
        >
          {t(`messages.${state.message}`)}
          {state.message === "unauthorized" ? (
            <>
              {" "}
              <Link href={signInHref}>{t("loginAction")}</Link>
            </>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}