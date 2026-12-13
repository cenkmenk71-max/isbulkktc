import { z } from "zod";
import type { CreditEntryType, ReconciliationDecision } from "@/types/database";

const uuidSchema = z.string().uuid();
const currencySchema = z.literal("TRY");

export function isValidIban(value: string): boolean {
  const normalized = value.replace(/\\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(normalized)) return false;

  const rearranged = normalized.slice(4) + normalized.slice(0, 4);
  let remainder = 0;
  for (const character of rearranged) {
    const value = character >= "A" && character <= "Z"
      ? character.charCodeAt(0) - 55
      : Number(character);
    const digits = String(value);
    for (const digit of digits) {
      remainder = (remainder * 10 + Number(digit)) % 97;
    }
  }
  return remainder === 1;
}

export const createOrderSchema = z
  .object({
    companyId: uuidSchema,
    listingPlanCode: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80),
    durationDays: z.union([z.literal(1), z.literal(7), z.literal(30)]),
  })
  .strict();

export const submitPaymentSchema = z
  .object({
    orderId: uuidSchema,
    senderName: z.string().trim().min(1).max(120),
    transferReference: z.string().trim().min(1).max(128),
    transferredAt: z.iso.datetime(),
  })
  .strict();

export const orderPaymentInstructionsSchema = z
  .object({
    beneficiary_name: z.string().min(1).max(120),
    bank_name: z.string().min(1).max(120),
    iban_restricted_value: z.string().min(15).max(34),
    currency: currencySchema,
    instructions: z.string().max(5000).nullable(),
    reference_code: z.string().min(8).max(64),
    total_minor: z.number().int().positive(),
    expires_at: z.iso.datetime(),
  })
  .strict();

export const reconciliationSchema = z
  .object({
    orderId: uuidSchema,
    submissionId: uuidSchema,
    decision: z.custom<ReconciliationDecision>(
      (value) => value === "accepted" || value === "rejected",
    ),
    bankReferenceNormalized: z.string().trim().max(128).nullable().default(null),
    notes: z.string().trim().max(2000).nullable().default(null),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.decision === "accepted" && !value.bankReferenceNormalized) {
      context.addIssue({
        code: "custom",
        path: ["bankReferenceNormalized"],
        message: "A confirmed bank reference is required to accept a payment.",
      });
    }
    if (value.decision === "rejected" && !value.notes) {
      context.addIssue({
        code: "custom",
        path: ["notes"],
        message: "A rejection reason is required.",
      });
    }
  });

export const paymentInstructionsUpdateSchema = z
  .object({
    beneficiaryName: z.string().trim().min(1).max(120),
    bankName: z.string().trim().min(1).max(120),
    ibanRestrictedValue: z.string().trim().min(15).max(34).refine(isValidIban, {
      message: "Enter a valid IBAN with a correct checksum.",
    }),
    currency: currencySchema.default("TRY"),
    instructions: z.string().trim().max(5000).nullable().default(null),
    activeFrom: z.iso.datetime().optional(),
    activeTo: z.iso.datetime().nullable().default(null),
  })
  .strict();

export const creditLedgerQuerySchema = z
  .object({
    companyId: uuidSchema,
    limit: z.number().int().min(1).max(100).default(50),
    offset: z.number().int().min(0).default(0),
  })
  .strict();

export const creditLedgerEntrySchema = z
  .object({
    id: uuidSchema,
    company_id: uuidSchema,
    order_id: uuidSchema.nullable(),
    job_id: uuidSchema.nullable(),
    entry_type: z.custom<CreditEntryType>((value) =>
      [
        "purchase_grant",
        "job_consume",
        "job_refund",
        "manual_adjustment",
        "expiry",
        "reversal",
      ].includes(String(value)),
    ),
    quantity_delta: z.number().int().refine((value) => value !== 0),
    idempotency_key: z.string().min(1).max(128),
    actor_id: uuidSchema,
    reason: z.string().min(1).max(500),
    created_at: z.iso.datetime(),
  })
  .strict();

export const creditAdjustmentSchema = z
  .object({
    companyId: uuidSchema,
    quantityDelta: z.number().int().refine((value) => value !== 0),
    entryType: z.custom<CreditEntryType>((value) =>
      ["manual_adjustment", "reversal", "expiry"].includes(String(value)),
    ),
    idempotencyKey: z.string().trim().min(1).max(128),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type SubmitPaymentInput = z.infer<typeof submitPaymentSchema>;
export type OrderPaymentInstructions = z.infer<
  typeof orderPaymentInstructionsSchema
>;
export type ReconciliationInput = z.infer<typeof reconciliationSchema>;
export type PaymentInstructionsUpdate = z.infer<
  typeof paymentInstructionsUpdateSchema
>;
export type CreditLedgerQuery = z.infer<typeof creditLedgerQuerySchema>;
export type CreditLedgerEntry = z.infer<typeof creditLedgerEntrySchema>;
export type CreditAdjustment = z.infer<typeof creditAdjustmentSchema>;
