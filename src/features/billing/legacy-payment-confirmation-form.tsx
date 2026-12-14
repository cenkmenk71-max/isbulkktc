"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import {
  confirmPendingPaymentAction,
  type PendingPaymentConfirmationState,
} from "./legacy-admin-payment-confirmation-action";

const initialState: PendingPaymentConfirmationState = {
  status: "idle",
  message: "idle",
};

export function LegacyPaymentConfirmationForm({
  paymentId,
}: {
  paymentId: string;
}) {
  const copy = useTranslations("AdminPayments");
  const [state, action, pending] = useActionState(
    confirmPendingPaymentAction,
    initialState,
  );

  return (
    <form
      action={action}
      className="payment-confirm-form"
      onSubmit={(event) => {
        if (!window.confirm(copy("confirmDialog"))) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="paymentId" value={paymentId} />
      <button
        className="button button-dark payment-confirm-button"
        disabled={pending}
        type="submit"
      >
        {pending ? copy("confirming") : copy("confirmButton")}
      </button>
      {state.status !== "idle" ? (
        <p
          aria-live="polite"
          className="admin-package-message"
          data-status={state.status}
          role={state.status === "error" ? "alert" : "status"}
        >
          {copy(`confirmationMessages.${state.message}`)}
        </p>
      ) : null}
    </form>
  );
}
