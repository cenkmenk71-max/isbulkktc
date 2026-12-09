"use client";

import { ArrowRight } from "lucide-react";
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
  contact,
  resumes = [],
}: {
  jobId: string;
  slug: string;
  jobTitle?: string;
  contact: { email: string | null; emailConfirmed: boolean } | null;
  resumes?: ResumeRow[];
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

  if (!contact) {
    return (
      <section className="job-application-card job-application-card--cta" aria-labelledby="job-application-cta-title">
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
    <section className="job-application-card" aria-labelledby="job-application-title">
      {state.status === "success" ? (
        <article className="job-application-confirmation" aria-labelledby="job-application-confirmation-title">
          <h2 id="job-application-confirmation-title">{t("messages.confirmationTitle")}</h2>
          {jobTitle ? (
            <p>{t("messages.confirmationJob", { jobTitle, companyName: "" })}</p>
          ) : null}
          {state.applicationId ? (
            <p>{t("messages.confirmationId", { applicationId: state.applicationId })}</p>
          ) : null}
          <p>{t("messages.confirmationNext")}</p>
          <p>
            <Link className="button button-outline" href={`${prefix}/profile/dashboard#my-applications`}>
              {t("messages.dashboardLink")}
            </Link>
          </p>
        </article>
      ) : null}

      <article className="job-application-transparency" aria-labelledby="job-application-transparency-title">
        <h3 id="job-application-transparency-title" className="job-application-transparency-title">
          {t("transparencyTitle")}
        </h3>
        <p className="job-application-transparency-body">{t("transparencyBody")}</p>
      </article>

      <form action={action} className="job-application-form" aria-labelledby="job-application-title">
        <h2 id="job-application-title">{t("title")}</h2>
        <p>{t("description")}</p>
        <input type="hidden" name="jobId" value={jobId} />

        <label htmlFor="job-cover-letter">{t("coverLetterLabel")}</label>
        <textarea
          id="job-cover-letter"
          name="coverLetter"
          rows={5}
          maxLength={5000}
          placeholder={t("coverLetterPlaceholder")}
        />
        <p className="job-application-hint">{t("coverLetterHint")}</p>

        {attachableResumes.length > 0 ? (
          <>
            <label htmlFor="job-resume">{t("resumeLabel")}</label>
            <select id="job-resume" name="resumeId" className="job-application-resume-select">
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
            <h3 className="job-application-resume-card-title">{t("noResumeCardTitle")}</h3>
            <p className="job-application-resume-card-body">{t("noResumeCardBody")}</p>
            <Link
              className="button button-outline job-application-resume-card-link"
              href={`${prefix}/profile/dashboard`}
            >
              {t("resumeRegisterLink")}
            </Link>
          </div>
        )}

        <button
          className="button button-primary job-application-submit"
          type="submit"
          disabled={pending || state.status === "success"}
        >
          <ArrowRight size={15} aria-hidden="true" />
          {pending ? t("submitting") : t("submit")}
        </button>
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
