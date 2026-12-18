"use client";

import { useActionState } from "react";
import { Mail, MessageCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  updateAdminJobApplicationContact,
  type AdminApplicationDeliveryState,
} from "./admin-application-delivery-actions";

const initialState: AdminApplicationDeliveryState = {
  status: "idle",
  message: "idle",
};

export type AdminApplicationDeliveryJob = {
  job_id: string;
  job_title: string;
  job_status: string;
  company_name: string;
  admin_published: boolean;
  admin_application_delivery: boolean;
  application_contact_email: string | null;
  application_whatsapp_phone: string | null;
  listing_contact_phone: string | null;
  application_count: number;
  with_resume_count: number;
  without_resume_count: number;
  provider_accepted_count: number;
  delivered_count: number;
  whatsapp_provider_accepted_count: number;
  whatsapp_pending_count: number;
  whatsapp_delivered_count: number;
};

export function AdminApplicationDeliveryForm({
  job,
}: {
  job: AdminApplicationDeliveryJob;
}) {
  const copy = useTranslations("JobManagement.admin");
  const [state, action, pending] = useActionState(
    updateAdminJobApplicationContact,
    initialState,
  );

  return (
    <article className="admin-application-delivery-card" data-configured={job.admin_application_delivery}>
      <div className="admin-application-delivery-card-heading">
        <div>
          <p className="admin-job-review-company">{job.company_name}</p>
          <h3>{job.job_title}</h3>
          <p>{copy("deliveryJobStatus", { status: job.job_status })}</p>
        </div>
        <span className="admin-job-review-count">{job.application_count}</span>
      </div>
      <dl className="admin-application-delivery-stats">
        <div><dt>{copy("deliveryWithCv")}</dt><dd>{job.with_resume_count}</dd></div>
        <div><dt>{copy("deliveryWithoutCv")}</dt><dd>{job.without_resume_count}</dd></div>
        <div><dt>{copy("deliveryProviderAccepted")}</dt><dd>{job.provider_accepted_count}</dd></div>
        <div><dt>{copy("deliveryConfirmed")}</dt><dd>{job.delivered_count}</dd></div>
        <div><dt>{copy("deliveryWhatsappAccepted")}</dt><dd>{job.whatsapp_provider_accepted_count}</dd></div>
        <div><dt>{copy("deliveryWhatsappPending")}</dt><dd>{job.whatsapp_pending_count}</dd></div>
        <div><dt>{copy("deliveryWhatsappDelivered")}</dt><dd>{job.whatsapp_delivered_count}</dd></div>
      </dl>
      <form action={action} className="admin-application-delivery-form">
        <input name="jobId" type="hidden" value={job.job_id} />
        <label>
          <span>{copy("deliveryRecipientLabel")}</span>
          <input
            autoComplete="email"
            defaultValue={job.application_contact_email ?? ""}
            maxLength={254}
            name="recipientEmail"
            placeholder={copy("deliveryRecipientPlaceholder")}
            type="email"
          />
        </label>
        <label>
          <span>{copy("deliveryWhatsappRecipientLabel")}</span>
          <input
            autoComplete="tel"
            defaultValue={job.application_whatsapp_phone ?? job.listing_contact_phone ?? ""}
            maxLength={32}
            name="recipientWhatsappPhone"
            placeholder={copy("deliveryWhatsappRecipientPlaceholder")}
            type="tel"
          />
        </label>
        <label className="admin-application-delivery-whatsapp-optin">
          <input
            name="whatsappOptIn"
            type="checkbox"
            value="on"
            defaultChecked={Boolean(job.application_whatsapp_phone)}
          />
          <span>{copy("deliveryWhatsappOptInLabel")}</span>
        </label>
        <p className="admin-application-delivery-help">
          {copy("deliveryWhatsappOptInHint")}
        </p>
        <button className="button button-dark" disabled={pending} type="submit">
          <Mail size={15} aria-hidden="true" />
          <MessageCircle size={15} aria-hidden="true" />
          {pending ? copy("deliverySaving") : copy("deliverySave")}
        </button>
      </form>
      {state.status === "success" && state.whatsappConfigured === false ? (
        <p className="admin-application-delivery-help" role="status">
          {copy("deliveryWhatsappProviderDisabled")}
        </p>
      ) : null}
      {state.status !== "idle" ? (
        <p
          aria-live="polite"
          className="admin-application-delivery-feedback"
          data-status={state.status}
          role={state.status === "error" ? "alert" : "status"}
        >
          {state.message === "saved"
            ? copy("deliverySaved", {
                queued: state.queued ?? 0,
                whatsappQueued: state.whatsappQueued ?? 0,
                withoutResume: state.withoutResume ?? 0,
              })
            : state.message === "unauthorized"
              ? copy("deliveryMessages.unauthorized")
              : state.message === "invalid"
                ? copy("deliveryMessages.invalid")
                : state.message === "whatsappUnavailable"
                  ? copy("deliveryMessages.whatsappUnavailable")
                  : copy("deliveryMessages.failed")}
        </p>
      ) : null}
    </article>
  );
}
