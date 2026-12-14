"use client";

import { useActionState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Database } from "@/types/database";
import {
  reconcilePaymentAction,
  reviewPaymentSubmissionAction,
  savePaymentInstructionsAction,
  type AdminBillingActionState,
} from "./admin-payment-actions";

const initialState: AdminBillingActionState = {
  status: "idle",
  message: "idle",
};

type PaymentInstruction =
  Database["public"]["Functions"]["admin_list_payment_instruction_versions"]["Returns"][number];
type PaymentSubmission =
  Database["public"]["Functions"]["admin_list_payment_review_queue"]["Returns"][number];

function ActionMessage({ state }: { state: AdminBillingActionState }) {
  const copy = useTranslations("AdminPayments");
  if (state.status === "idle") return null;
  const key = `messages.${state.message}` as Parameters<typeof copy>[0];

  return (
    <p
      aria-live="polite"
      className="admin-package-message"
      data-status={state.status}
      role={state.status === "error" ? "alert" : "status"}
    >
      {copy(key)}
    </p>
  );
}

export function PaymentInstructionsForm() {
  const copy = useTranslations("AdminPayments");
  const [state, action, pending] = useActionState(
    savePaymentInstructionsAction,
    initialState,
  );

  return (
    <form action={action} className="admin-package-form admin-payment-instructions-form">
      <h3>{copy("instructionsForm.title")}</h3>
      <p>{copy("instructionsForm.description")}</p>
      <div className="admin-package-fields">
        <label>
          {copy("instructionsForm.beneficiaryName")}
          <input
            autoComplete="organization"
            maxLength={120}
            minLength={2}
            name="beneficiaryName"
            required
          />
        </label>
        <label>
          {copy("instructionsForm.bankName")}
          <input
            autoComplete="off"
            maxLength={120}
            minLength={2}
            name="bankName"
            required
          />
        </label>
        <label className="admin-package-field-wide">
          {copy("instructionsForm.iban")}
          <input
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={34}
            minLength={15}
            name="ibanRestrictedValue"
            pattern="[A-Za-z0-9 ]{15,45}"
            required
            spellCheck={false}
          />
        </label>
        <label>
          {copy("instructionsForm.currency")}
          <select defaultValue="TRY" name="currency">
            <option value="TRY">TRY</option>
          </select>
        </label>
        <label className="admin-package-field-wide">
          {copy("instructionsForm.instructions")}
          <textarea maxLength={5000} name="instructions" rows={3} />
        </label>
      </div>
      <div className="admin-package-submit">
        <button className="button button-dark" disabled={pending} type="submit">
          {pending ? copy("instructionsForm.saving") : copy("instructionsForm.save")}
        </button>
        <ActionMessage state={state} />
      </div>
    </form>
  );
}

export function PaymentSubmissionReviewForm({
  payment,
}: {
  payment: PaymentSubmission;
}) {
  const copy = useTranslations("AdminPayments");
  const [state, action, pending] = useActionState(
    reviewPaymentSubmissionAction,
    initialState,
  );

  return (
    <form action={action} className="payment-confirm-form">
      <input name="orderId" type="hidden" value={payment.order_id} />
      <input name="submissionId" type="hidden" value={payment.submission_id} />
      <button
        className="button button-dark payment-confirm-button"
        disabled={pending}
        type="submit"
      >
        {pending ? copy("review.saving") : copy("review.start")}
      </button>
      <ActionMessage state={state} />
    </form>
  );
}

export function PaymentReconciliationForm({
  payment,
  allowAccept = false,
}: {
  payment: PaymentSubmission;
  allowAccept?: boolean;
}) {
  const copy = useTranslations("AdminPayments");
  const [state, action, pending] = useActionState(
    reconcilePaymentAction,
    initialState,
  );

  return (
    <form action={action} className="admin-package-form admin-payment-reconciliation-form">
      <input name="orderId" type="hidden" value={payment.order_id} />
      <input name="submissionId" type="hidden" value={payment.submission_id} />
      <div className="admin-package-fields">
        <label>
          {copy("reconciliation.bankReference")}
          <input
            autoComplete="off"
            maxLength={128}
            name="bankReferenceNormalized"
            required
          />
        </label>
        <label className="admin-package-field-wide">
          {copy("reconciliation.notes")}
          <textarea maxLength={2000} name="notes" rows={2} />
        </label>
      </div>
      <div className="admin-package-submit">
        <button
          className="button button-dark"
          disabled={pending || !allowAccept}
          name="decision"
          type="submit"
          value="accepted"
        >
          {pending ? copy("reconciliation.saving") : copy("reconciliation.accept")}
        </button>
        <button
          className="button button-outline"
          disabled={pending}
          name="decision"
          type="submit"
          value="rejected"
        >
          {copy("reconciliation.reject")}
        </button>
        <ActionMessage state={state} />
      </div>
    </form>
  );
}

export function PaymentInstructionHistory({
  instructions,
}: {
  instructions: PaymentInstruction[];
}) {
  const copy = useTranslations("AdminPayments");
  const locale = useLocale();
  const hasActiveInstruction = instructions.some((instruction) => instruction.is_active);

  if (!instructions.length) {
    return (
      <p className="admin-payments-empty" role="status">
        {copy("instructionsForm.notConfigured")}
      </p>
    );
  }

  return (
    <>
      {!hasActiveInstruction ? (
        <p className="admin-payments-empty" role="status">
          {copy("instructionsForm.notConfigured")}
        </p>
      ) : null}
      <div className="admin-payment-instruction-history">
      {instructions.map((instruction) => (
        <article className="admin-company-package-card" key={instruction.id}>
          <div>
            <h3>{instruction.bank_name}</h3>
            <p>{instruction.beneficiary_name}</p>
            <p>
              <strong>{instruction.iban_restricted_value}</strong>
              {" · "}
              {instruction.currency}
            </p>
            {instruction.instructions ? <p>{instruction.instructions}</p> : null}
          </div>
          <div>
            <span className="admin-package-status" data-active={instruction.is_active}>
              {instruction.is_active
                ? copy("instructionsForm.active")
                : copy("instructionsForm.archived")}
            </span>
            <p>
              {copy("instructionsForm.activeFrom")}:{" "}
              {new Intl.DateTimeFormat(locale, {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(new Date(instruction.active_from))}
            </p>
            {instruction.active_to ? (
              <p>
                {copy("instructionsForm.activeTo")}:{" "}
                {new Intl.DateTimeFormat(locale, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(instruction.active_to))}
              </p>
            ) : null}
          </div>
        </article>
      ))}
      </div>
    </>
  );
}
