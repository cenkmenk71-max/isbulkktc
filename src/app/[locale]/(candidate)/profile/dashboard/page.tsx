import { getTranslations } from "next-intl/server";
import { CandidateProfileForm } from "@/features/candidates/candidate-profile-form";
import { signOut } from "@/features/identity/actions";
import { DeleteAccountButton } from "@/features/identity/delete-account-button";
import {
  getCandidateWorkspace,
  requireAuthenticatedUser,
} from "@/server/dal/user";
import { BriefcaseBusiness, CalendarDays, Eye, LogOut, Mail, MessageCircle } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { noIndexMetadata } from "@/lib/seo";
import { getMyApplications } from "@/server/dal/jobs";
import { getApplicationStatusMessageKey } from "@/features/jobs/presentation";
import { PushPermissionControl } from "@/components/pwa/push-permission-control";
import { getVapidPublicKey } from "@/server/push/vapid";
import { MarkerConversion } from "@/lib/analytics/conversion-client";
import { PendingActionSubmitButton } from "@/components/forms/pending-action-submit-button";
import { CandidateJobEmailPreferenceControl } from "@/components/email/candidate-job-email-preference-control";
import { getCandidateJobEmailPreference } from "@/features/candidates/email-job-preferences";
import { listMyResumes } from "@/server/dal/resumes";
import { ApplicationResumeAttachmentForm } from "@/features/candidates/application-resume-attachment-form";
import { buildWhatsAppApplicationUrl } from "@/features/jobs/whatsapp-application-handoff";
import { WhatsAppApplicationHandoffButton } from "@/features/jobs/whatsapp-application-handoff-button";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type MyApplication = {
  application_id: string;
  job_id: string;
  job_title: string;
  job_slug: string;
  application_status: string;
  submitted_at: string;
  first_viewed_at: string | null;
  resume_id: string | null;
  employer_delivery_status: string;
  whatsapp_delivery_status: string;
  whatsapp_handoff_phone?: string | null;
};

export default async function CandidateDashboardPage() {
  await requireAuthenticatedUser();
  const { user, profile } = await getCandidateWorkspace();
  const [copy, applicationData, emailPreference, resumes] = await Promise.all([
    getTranslations("CandidateDashboard"),
    getMyApplications(),
    getCandidateJobEmailPreference(),
    listMyResumes(),
  ]);

  const deliveryStateKeys = {
    resume_missing: "applicationDeliveryStates.resume_missing",
    not_configured: "applicationDeliveryStates.not_configured",
    queued: "applicationDeliveryStates.queued",
    provider_accepted: "applicationDeliveryStates.provider_accepted",
    delivered: "applicationDeliveryStates.delivered",
    delayed: "applicationDeliveryStates.delayed",
    bounced: "applicationDeliveryStates.bounced",
    complained: "applicationDeliveryStates.complained",
    failed: "applicationDeliveryStates.failed",
  } as const;

  const whatsappDeliveryStateKeys = {
    not_requested: "applicationWhatsappDeliveryStates.not_requested",
    not_configured: "applicationWhatsappDeliveryStates.not_configured",
    handoff_required: "applicationWhatsappDeliveryStates.handoff_required",
    resume_missing: "applicationWhatsappDeliveryStates.resume_missing",
    queued: "applicationWhatsappDeliveryStates.queued",
    provider_accepted: "applicationWhatsappDeliveryStates.provider_accepted",
    sent: "applicationWhatsappDeliveryStates.sent",
    delivered: "applicationWhatsappDeliveryStates.delivered",
    read: "applicationWhatsappDeliveryStates.read",
    failed: "applicationWhatsappDeliveryStates.failed",
    candidate_action_required: "applicationWhatsappDeliveryStates.candidate_action_required",
  } as const;

  const dateTime = (value: string) =>
    new Intl.DateTimeFormat(user.locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));

  return (
    <div className="candidate-dashboard page-container">
      <MarkerConversion marker="signup" event="sign_up" params={{ method: "oauth" }} />
      <header className="candidate-dashboard-heading">
        <p className="eyebrow">
          <span className="eyebrow-rule" />
          {copy("eyebrow")}
        </p>
        <div className="candidate-dashboard-heading-row">
          <div>
            <h1>{copy("title", { name: user.displayName })}</h1>
            <p>{copy("description")}</p>
          </div>
          <div className="candidate-dashboard-heading-actions">
            <Link className="button button-outline" href="/company/dashboard">
              <BriefcaseBusiness size={16} aria-hidden="true" />
              {copy("employerWorkspaceLink")}
            </Link>
            <form action={signOut} className="candidate-signout">
              <PendingActionSubmitButton className="button button-outline">
                <LogOut size={16} aria-hidden="true" />
                {copy("signOut")}
              </PendingActionSubmitButton>
            </form>
          </div>
        </div>
      </header>

      <section
        aria-labelledby="candidate-applications-title"
        className="candidate-applications"
        id="my-applications"
      >
        <header className="candidate-applications-heading">
          <div>
            <p className="eyebrow">{copy("eyebrow")}</p>
            <h2 id="candidate-applications-title">
              {copy("applicationsTitle")}
            </h2>
            <p>{copy("applicationsDescription")}</p>
          </div>
        </header>

        {applicationData.error ? (
          <p className="candidate-applications-feedback" role="alert">
            {copy("applicationsLoadFailed")}
          </p>
        ) : applicationData.applications.length ? (
          <ul className="candidate-application-list">
            {applicationData.applications.map((application: MyApplication) => (
              <li key={application.application_id}>
                <article className="candidate-application-card">
                  <div className="candidate-application-card__top">
                    <h3>
                      <Link href={`/jobs/${application.job_slug}`}>
                        {application.job_title}
                      </Link>
                    </h3>
                    <p
                      className="candidate-application-status"
                      data-status={application.application_status}
                    >
                      <span aria-hidden="true" />
                      <strong>
                        {copy(
                          getApplicationStatusMessageKey(
                            application.application_status,
                          ),
                        )}
                      </strong>
                    </p>
                  </div>
                  <dl className="candidate-application-meta">
                    <div>
                      <dt>
                        <CalendarDays size={14} aria-hidden="true" />
                        {copy("applicationSubmittedAt")}
                      </dt>
                      <dd>{dateTime(application.submitted_at)}</dd>
                    </div>
                    <div>
                      <dt>
                        <Eye size={14} aria-hidden="true" />
                        {copy("applicationViewedAt")}
                      </dt>
                      <dd
                        className="candidate-application-view-state"
                        data-view-state={
                          application.first_viewed_at ? "viewed" : "pending"
                        }
                      >
                        {application.first_viewed_at
                          ? dateTime(application.first_viewed_at)
                          : copy("applicationNotViewed")}
                      </dd>
                    </div>
                    <div>
                      <dt>{copy("applicationResumeLabel")}</dt>
                      <dd>
                        {application.resume_id ? (
                          <span>{copy("applicationResumeAttached")}</span>
                        ) : (
                          <ApplicationResumeAttachmentForm
                            applicationId={application.application_id}
                            resumes={resumes}
                          />
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        <Mail size={14} aria-hidden="true" />
                        {copy("applicationDeliveryStatus")}
                      </dt>
                      <dd
                        className="candidate-application-view-state"
                        data-delivery-state={application.employer_delivery_status}
                      >
                        {copy(
                          application.employer_delivery_status in deliveryStateKeys
                            ? deliveryStateKeys[application.employer_delivery_status as keyof typeof deliveryStateKeys]
                            : "applicationDeliveryStates.queued",
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        <MessageCircle size={14} aria-hidden="true" />
                        {copy("applicationWhatsappDeliveryStatus")}
                      </dt>
                      <dd
                        className="candidate-application-view-state"
                        data-delivery-state={application.whatsapp_delivery_status}
                      >
                        {copy(
                          application.whatsapp_delivery_status in whatsappDeliveryStateKeys
                            ? whatsappDeliveryStateKeys[application.whatsapp_delivery_status as keyof typeof whatsappDeliveryStateKeys]
                            : "applicationWhatsappDeliveryStates.not_configured",
                        )}
                        {(application.whatsapp_delivery_status === "handoff_required" || application.whatsapp_delivery_status === "failed") ? (
                          <WhatsAppApplicationHandoffButton
                            applicationId={application.application_id}
                          />
                        ) : null}
                        {application.whatsapp_delivery_status === "candidate_action_required" &&
                        application.resume_id &&
                        application.whatsapp_handoff_phone ? (
                          <div className="candidate-application-handoff">
                            <a
                              className="button button-outline"
                              href={`/api/resumes/${encodeURIComponent(application.resume_id)}/download`}
                            >
                              {copy("applicationWhatsappDownload")}
                            </a>
                            {buildWhatsAppApplicationUrl(application.whatsapp_handoff_phone, application.job_title) ? (
                              <a
                                className="button button-primary"
                                href={buildWhatsAppApplicationUrl(application.whatsapp_handoff_phone, application.job_title) ?? undefined}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                {copy("applicationWhatsappOpen")}
                              </a>
                            ) : null}
                            <p>{copy("applicationWhatsappHandoffHelp")}</p>
                          </div>
                        ) : null}
                      </dd>
                    </div>
                  </dl>
                </article>
              </li>
            ))}
          </ul>
        ) : (
          <p className="candidate-applications-feedback" role="status">
            {copy("noApplications")}
          </p>
        )}
      </section>

      <CandidateProfileForm
        account={{
          displayName: user.displayName,
          email: user.email,
          avatarUrl: user.avatarUrl,
          givenName: user.givenName,
          familyName: user.familyName,
          signInMethods: user.signInMethods,
          emailConfirmed: user.emailConfirmed,
        }}
        profile={profile}
      />
      <section
        aria-labelledby="candidate-notifications-title"
        className="candidate-dashboard-notifications"
      >
        <h2 id="candidate-notifications-title">{copy("notificationsTitle")}</h2>
        <p>{copy("notificationsDescription")}</p>
        <PushPermissionControl vapidPublicKey={getVapidPublicKey()} />
        <CandidateJobEmailPreferenceControl
          initialEnabled={emailPreference.enabled}
          available={emailPreference.ok}
        />
      </section>
      <section
        aria-labelledby="candidate-danger-zone-title"
        className="candidate-dashboard-danger"
      >
        <div className="danger-zone-card">
          <h2 id="candidate-danger-zone-title">{copy("dangerZone.title")}</h2>
          <p>{copy("dangerZone.description")}</p>
          <DeleteAccountButton
            confirmLabel={copy("deleteAccount.confirmLabel")}
            buttonLabel={copy("deleteAccount.buttonLabel")}
            warningText={copy("deleteAccount.warningText")}
          />
        </div>
      </section>
    </div>
  );
}