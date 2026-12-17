"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { assignCompanyOwner } from "./admin-owner-assignment-actions";
import type { CompanyOwnerAssignmentState } from "./schemas";

const initialState: CompanyOwnerAssignmentState = {
  status: "idle",
  message: "idle",
  queuedCount: 0,
};

export function CompanyOwnerAssignmentForm({
  companyId,
}: {
  companyId: string;
}) {
  const copy = useTranslations("CompanyReview");
  const [state, action, pending] = useActionState(
    assignCompanyOwner,
    initialState,
  );

  const message =
    state.message === "idle"
      ? ""
      : state.message === "assigned"
        ? copy("ownerAssignmentMessages.assigned", {
            count: state.queuedCount,
          })
        : copy(`ownerAssignmentMessages.${state.message}`);

  return (
    <form action={action} className="company-review-form">
      <input name="companyId" type="hidden" value={companyId} />
      <label className="company-owner-assignment-field">
        {copy("ownerEmailLabel")}
        <input
          autoComplete="email"
          inputMode="email"
          maxLength={254}
          name="employerEmail"
          placeholder={copy("ownerEmailPlaceholder")}
          required
          type="email"
        />
      </label>
      <button className="button button-dark" disabled={pending} type="submit">
        {pending ? copy("saving") : copy("assignOwner")}
      </button>
      <p
        aria-live="polite"
        className="company-review-message"
        data-status={state.status}
        role={state.status === "error" ? "alert" : "status"}
      >
        {message}
      </p>
    </form>
  );
}
