import assert from "node:assert/strict";
import test from "node:test";
import {
  paymentInstructionsUpdateSchema,
  reconciliationSchema,
} from "../../src/features/billing/schemas";
import { resolvePaymentCompany } from "../../src/features/billing/admin-payment-company";

test("payment instruction updates normalize an IBAN and default the payment currency", () => {
  const result = paymentInstructionsUpdateSchema.safeParse({
    beneficiaryName: "Synthetic Beneficiary",
    bankName: "Synthetic Bank",
    ibanRestrictedValue: "tr33 0006 1005 1978 6457 8413 26",
    activeFrom: "2026-12-14T10:00:00.000Z",
    activeTo: null,
  });

  assert.equal(result.success, true);
  if (!result.success) return;

  assert.equal(result.data.ibanRestrictedValue, "TR330006100519786457841326");
  assert.equal(result.data.currency, "TRY");
});

test("payment instruction updates reject an invalid IBAN checksum", () => {
  const result = paymentInstructionsUpdateSchema.safeParse({
    beneficiaryName: "Synthetic Beneficiary",
    bankName: "Synthetic Bank",
    ibanRestrictedValue: "TR000000000000000000000000",
    activeFrom: "2026-12-14T10:00:00.000Z",
    activeTo: null,
  });

  assert.equal(result.success, false);
});

test("payment instruction updates reject malformed account identifiers", () => {
  const result = paymentInstructionsUpdateSchema.safeParse({
    beneficiaryName: "Synthetic Beneficiary",
    bankName: "Synthetic Bank",
    ibanRestrictedValue: "NOT-A-REAL-IBAN",
    activeFrom: "2026-12-14T10:00:00.000Z",
    activeTo: null,
  });

  assert.equal(result.success, false);
});

test("accepted reconciliation can carry a statement reference without a rejection note", () => {
  const result = reconciliationSchema.safeParse({
    orderId: "b3400000-0000-4000-8000-000000000001",
    submissionId: "b3500000-0000-4000-8000-000000000001",
    decision: "accepted",
    bankReferenceNormalized: "BANK-STATEMENT-001",
    notes: null,
  });

  assert.equal(result.success, true);
});

test("rejected reconciliation requires a reason", () => {
  const result = reconciliationSchema.safeParse({
    orderId: "b3400000-0000-4000-8000-000000000001",
    submissionId: "b3500000-0000-4000-8000-000000000001",
    decision: "rejected",
    bankReferenceNormalized: "BANK-STATEMENT-001",
    notes: null,
  });

  assert.equal(result.success, false);
});

test("rejected reconciliation accepts a non-empty audit reason", () => {
  const result = reconciliationSchema.safeParse({
    orderId: "b3400000-0000-4000-8000-000000000001",
    submissionId: "b3500000-0000-4000-8000-000000000001",
    decision: "rejected",
    bankReferenceNormalized: "BANK-STATEMENT-001",
    notes: "Tutar banka ekstresindeki tutarla eşleşmiyor.",
  });

  assert.equal(result.success, true);
});


test("admin payments page stays on the external WhatsApp/email confirmation flow", async () => {
  const { readFile } = await import("node:fs/promises");
  const pageSource = await readFile(
    new URL("../../src/app/[locale]/(admin)/admin/payments/pending/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(pageSource, /getPendingPayments/);
  assert.match(pageSource, /reviewPaymentAction/);
  assert.match(pageSource, /admin_confirm_payment/);
  assert.match(pageSource, /admin_reject_payment_confirmation/);
  assert.match(pageSource, /bankReferenceNormalized/);
  assert.match(pageSource, /reviewNote/);
  assert.doesNotMatch(
    pageSource,
    /getAdminPaymentConsoleData|admin_list_payment_review_queue|admin_list_payment_instruction_versions/,
  );
});


test("pending payment company relation accepts PostgREST object and array shapes", () => {
  const company = {
    name: "Synthetic Company",
    slug: "synthetic-company",
    public_email: "billing@example.test",
  };

  assert.deepEqual(resolvePaymentCompany(company), company);
  assert.deepEqual(resolvePaymentCompany([company]), company);
  assert.equal(resolvePaymentCompany([]), null);
  assert.equal(resolvePaymentCompany(null), null);
});
