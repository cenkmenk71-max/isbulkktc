"use client";

import { useActionState } from "react";
import { Trash2, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { deleteCompany } from "@/features/companies/actions";

const initialState = {
  status: "idle" as const,
  message: "idle" as const,
};

export function DeleteCompanyButton({
  companyId,
  companyName,
}: {
  companyId: string;
  companyName: string;
}) {
  const t = useTranslations("CompanyReview");
  const [state, action, pending] = useActionState(deleteCompany, initialState);

  const feedbackMessage =
    state.message === "deleted"
      ? t("deletionMessages.deleted")
      : state.message === "unauthorized"
        ? t("deletionMessages.unauthorized")
        : state.message === "invalid"
          ? t("deletionMessages.invalid")
          : state.message === "notFound"
            ? t("deletionMessages.notFound")
            : t("deletionMessages.failed");

  return (
    <form
      action={action}
      className="company-delete-action"
      onSubmit={(event) => {
        if (!window.confirm(t("confirmDelete", { name: companyName }))) {
          event.preventDefault();
        }
      }}
    >
      <input name="companyId" type="hidden" value={companyId} />
      <button
        type="submit"
        className="button button-outline button-delete"
        aria-label={t("deleteCompany", { name: companyName })}
        disabled={pending}
      >
        {pending ? (
          <Loader2 size={16} aria-hidden="true" className="spinning" />
        ) : (
          <Trash2 size={16} aria-hidden="true" />
        )}
        {pending ? t("deleting") : t("delete")}
      </button>
      {state.status !== "idle" ? (
        <p
          className="company-delete-feedback"
          data-status={state.status}
          role={state.status === "error" ? "alert" : "status"}
          aria-live="polite"
        >
          {feedbackMessage}
        </p>
      ) : null}
    </form>
  );
}
