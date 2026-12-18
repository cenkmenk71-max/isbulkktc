"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { attachResumeToExistingApplication } from "@/features/candidates/actions";
import type { AttachApplicationResumeState } from "@/features/candidates/schemas";
import type { ResumeRow } from "@/features/candidates/resume-schemas";

const initialState: AttachApplicationResumeState = {
  status: "idle",
  message: "idle",
  deliveryQueued: false,
};

export function ApplicationResumeAttachmentForm({
  applicationId,
  resumes,
}: {
  applicationId: string;
  resumes: ResumeRow[];
}) {
  const copy = useTranslations("CandidateDashboard");
  const [state, action, pending] = useActionState(
    attachResumeToExistingApplication,
    initialState,
  );
  const attachableResumes = resumes.filter(
    (resume) => resume.status === "uploaded" || resume.status === "parsed",
  );

  if (state.status === "success") {
    return (
      <p className="candidate-application-resume-feedback" data-status="success" role="status">
        {copy(state.deliveryQueued ? "applicationResumeAttachedAndQueued" : "applicationResumeAttached")}
      </p>
    );
  }

  return (
    <form action={action} className="candidate-application-resume-form">
      <input name="applicationId" type="hidden" value={applicationId} />
      {attachableResumes.length > 0 ? (
        <>
          <label>
            <span>{copy("applicationResumeLabel")}</span>
            <select defaultValue="" name="resumeId" required>
              <option value="">{copy("applicationResumePlaceholder")}</option>
              {attachableResumes.map((resume) => (
                <option key={resume.id} value={resume.id}>
                  {resume.title || resume.original_filename || copy("applicationResumeUntitled")}
                </option>
              ))}
            </select>
          </label>
          <button className="button button-outline" disabled={pending} type="submit">
            {pending ? copy("applicationResumeAttaching") : copy("applicationResumeAttach")}
          </button>
        </>
      ) : (
        <p>
          {copy("applicationResumeNoCv")}{" "}
          <Link href="/profile/cvs">{copy("applicationResumeUpload")}</Link>
        </p>
      )}
      {state.status === "error" ? (
        <p className="candidate-application-resume-feedback" role="alert">
          {state.message === "invalid"
            ? copy("applicationResumeMessages.invalid")
            : state.message === "unauthorized"
              ? copy("applicationResumeMessages.unauthorized")
              : copy("applicationResumeMessages.attachFailed")}
        </p>
      ) : null}
    </form>
  );
}
