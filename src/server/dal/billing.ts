import "server-only";

import {
  creditAdjustmentSchema,
  creditLedgerEntrySchema,
  creditLedgerQuerySchema,
  createOrderSchema,
  orderPaymentInstructionsSchema,
  paymentInstructionsUpdateSchema,
  reconciliationSchema,
  submitPaymentSchema,
  type CreateOrderInput,
  type CreditAdjustment,
  type CreditLedgerQuery,
  type OrderPaymentInstructions,
  type PaymentInstructionsUpdate,
  type ReconciliationInput,
  type SubmitPaymentInput,
} from "@/features/billing/schemas";
import { requirePlatformRole, requireAuthenticatedUser } from "@/server/dal/user";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/server/db/supabase-server";


async function requirePlatformRoleAal2(role: "platform_admin" | "billing_admin") {
  await requirePlatformRole(role);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) {
    throw new Error("The administrator assurance level could not be verified.", {
      cause: error,
    });
  }
  if (data.currentLevel !== "aal2") {
    throw new Error("A verified MFA session is required for this billing operation.");
  }
  return supabase;
}

function requireValid<T>(schema: { parse(value: unknown): T }, value: unknown): T {
  return schema.parse(value);
}

export async function createCompanyOrder(input: CreateOrderInput): Promise<string> {
  const parsed = requireValid(createOrderSchema, input);
  const user = await requireAuthenticatedUser();
  if (user.status !== "active") {
    throw new Error("An active account is required to create an order.");
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_order", {
    _company_id: parsed.companyId,
    _listing_plan_code: parsed.listingPlanCode,
    _duration_days: parsed.durationDays,
  });
  if (error || !data) {
    throw new Error("The company order could not be created.", { cause: error });
  }
  return data;
}

export async function submitCompanyPayment(input: SubmitPaymentInput): Promise<string> {
  const parsed = requireValid(submitPaymentSchema, input);
  const user = await requireAuthenticatedUser();
  if (user.status !== "active") {
    throw new Error("An active account is required to submit payment.");
  }

  // The amount and currency are loaded from the locked order snapshot, never
  // accepted from browser-controlled form fields.
  const instructions = await getOrderPaymentInstructions(parsed.orderId);
  if (new Date(instructions.expires_at).getTime() <= Date.now()) {
    throw new Error("The payment order has expired.");
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("submit_payment", {
    _order_id: parsed.orderId,
    _sender_name: parsed.senderName,
    _transfer_reference: parsed.transferReference,
    _amount_minor: instructions.total_minor,
    _currency: instructions.currency,
    _transferred_at: parsed.transferredAt,
    _receipt_storage_path: null,
  });
  if (error || !data) {
    throw new Error("The payment submission could not be recorded.", {
      cause: error,
    });
  }
  return data;
}

export async function getOrderPaymentInstructions(
  orderId: string,
): Promise<OrderPaymentInstructions> {
  const user = await requireAuthenticatedUser();
  if (user.status !== "active") {
    throw new Error("An active account is required to view payment instructions.");
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_order_payment_instructions", {
    _order_id: orderId,
  });
  if (error) {
    throw new Error("Payment instructions could not be loaded.", { cause: error });
  }

  const rows = orderPaymentInstructionsSchema.array().parse(data);
  if (rows.length !== 1) {
    throw new Error("The order has no valid payment instruction snapshot.");
  }
  return rows[0];
}

export async function getCompanyCreditLedger(
  input: CreditLedgerQuery,
) {
  const parsed = requireValid(creditLedgerQuerySchema, input);
  const user = await requireAuthenticatedUser();
  if (user.status !== "active") {
    throw new Error("An active account is required to view company credits.");
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_company_credit_ledger", {
    _company_id: parsed.companyId,
    _limit: parsed.limit,
    _offset: parsed.offset,
  });
  if (error) {
    throw new Error("The company credit ledger could not be loaded.", {
      cause: error,
    });
  }
  return creditLedgerEntrySchema.array().parse(data);
}

export async function savePaymentInstructions(
  input: PaymentInstructionsUpdate,
): Promise<string> {
  const parsed = requireValid(paymentInstructionsUpdateSchema, input);
  const supabase = await requirePlatformRoleAal2("platform_admin");
  const { data, error } = await supabase.rpc("admin_save_payment_instructions", {
    _beneficiary_name: parsed.beneficiaryName,
    _bank_name: parsed.bankName,
    _iban_restricted_value: parsed.ibanRestrictedValue,
    _currency: parsed.currency,
    _instructions: parsed.instructions,
    _active_from: parsed.activeFrom,
    _active_to: parsed.activeTo,
  });
  if (error || !data) {
    throw new Error("Payment instructions could not be saved.", { cause: error });
  }
  return data;
}

export async function reviewPaymentSubmission(
  orderId: string,
  submissionId: string,
): Promise<void> {
  const supabase = await requirePlatformRoleAal2("platform_admin");
  const { error } = await supabase.rpc("review_payment_submission", {
    _order_id: orderId,
    _submission_id: submissionId,
  });
  if (error) {
    throw new Error("The payment submission could not enter review.", {
      cause: error,
    });
  }
}

export async function reconcilePayment(input: ReconciliationInput): Promise<void> {
  const parsed = requireValid(reconciliationSchema, input);
  const supabase = await requirePlatformRoleAal2("platform_admin");
  const { error } = await supabase.rpc("admin_reconcile_payment", {
    _order_id: parsed.orderId,
    _submission_id: parsed.submissionId,
    _decision: parsed.decision,
    _bank_reference_normalized: parsed.bankReferenceNormalized,
    _notes: parsed.notes,
  });
  if (error) {
    throw new Error("The payment reconciliation could not be recorded.", {
      cause: error,
    });
  }
}

export async function adjustCompanyCredits(input: CreditAdjustment): Promise<void> {
  const parsed = requireValid(creditAdjustmentSchema, input);
  const supabase = await requirePlatformRoleAal2("billing_admin");
  const { error } = await supabase.rpc("adjust_credit_balance", {
    _company_id: parsed.companyId,
    _quantity_delta: parsed.quantityDelta,
    _entry_type: parsed.entryType,
    _idempotency_key: parsed.idempotencyKey,
    _reason: parsed.reason,
  });
  if (error) {
    throw new Error("The company credit balance could not be adjusted.", {
      cause: error,
    });
  }
}


export async function getCompanyBillingDashboard(companyId: string) {
  const parsedCompanyId = requireValid(creditLedgerQuerySchema.pick({ companyId: true }), {
    companyId,
  }).companyId;
  const user = await requireAuthenticatedUser({ audience: "employer" });
  if (user.status !== "active") {
    throw new Error("An active account is required to view company billing.");
  }

  const supabase = await createSupabaseServerClient();
  const [
    { data: orders, error: ordersError },
    { data: account, error: accountError },
    { data: planRows, error: plansError },
    { data: checkoutAvailable, error: checkoutAvailabilityError },
  ] = await Promise.all([
    supabase
      .from("orders")
      .select("id, status, total_minor, currency, reference_code, package_snapshot, expires_at, created_at")
      .eq("company_id", parsedCompanyId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("credit_accounts")
      .select("available_balance")
      .eq("company_id", parsedCompanyId)
      .maybeSingle(),
    supabase.rpc("get_public_listing_plans"),
    supabase.rpc("is_bank_transfer_checkout_available"),
  ]);

  if (ordersError) throw new Error("Company billing orders could not be loaded.", { cause: ordersError });
  if (accountError) throw new Error("Company credit balance could not be loaded.", { cause: accountError });
  if (plansError) throw new Error("Active listing plans could not be loaded.", { cause: plansError });
  if (checkoutAvailabilityError) throw new Error("Bank-transfer checkout availability could not be checked.", { cause: checkoutAvailabilityError });

  type PublicListingPlan = {
    code: string;
    audience: string;
    name: string;
    blurb: string;
    features: string[];
    color: string;
    listing_count: number | null;
    price_1: number;
    price_7: number;
    price_30: number;
    sort_order: number;
  };
  const publicPlans = (planRows ?? []) as PublicListingPlan[];
  const ledger = await getCompanyCreditLedger({
    companyId: parsedCompanyId,
    limit: 25,
    offset: 0,
  });

  return {
    orders: orders ?? [],
    availableBalance: account?.available_balance ?? 0,
    checkoutAvailable: checkoutAvailable === true,
    plans: publicPlans.filter((plan) => plan.audience === "employer" && plan.listing_count !== null),
    ledger,
  };
}

async function getAdminBillingServiceClient() {
  await requirePlatformRoleAal2("platform_admin");
  return createSupabaseServiceClient();
}

export async function getPendingBankTransferSubmissions() {
  const service = await getAdminBillingServiceClient();
  const { data: submissions, error: submissionError } = await service
    .from("payment_submissions")
    .select("id, order_id, submitted_by, sender_name, transfer_reference, amount_minor, currency, transferred_at, status, created_at")
    .in("status", ["submitted", "under_review"])
    .order("created_at", { ascending: false })
    .limit(100);

  if (submissionError) {
    throw new Error("Pending bank-transfer submissions could not be loaded.", {
      cause: submissionError,
    });
  }
  const rows = submissions ?? [];
  if (rows.length === 0) return [];

  const orderIds = [...new Set(rows.map((row) => row.order_id))];
  const { data: orders, error: orderError } = await service
    .from("orders")
    .select("id, company_id, status, total_minor, currency, reference_code, package_snapshot, expires_at, created_at")
    .in("id", orderIds);
  if (orderError) throw new Error("Payment orders could not be loaded.", { cause: orderError });

  const companyIds = [...new Set((orders ?? []).map((order) => order.company_id))];
  const { data: companies, error: companyError } = companyIds.length
    ? await service.from("companies").select("id, name, slug").in("id", companyIds)
    : { data: [], error: null };
  if (companyError) throw new Error("Payment companies could not be loaded.", { cause: companyError });

  const orderById = new Map((orders ?? []).map((order) => [order.id, order]));
  const companyById = new Map((companies ?? []).map((company) => [company.id, company]));

  return rows.map((submission) => {
    const order = orderById.get(submission.order_id);
    const company = order ? companyById.get(order.company_id) : undefined;
    if (!order || !company) {
      throw new Error("A payment submission is missing its order or company record.");
    }
    return { ...submission, order, company };
  });
}

export async function getPaymentInstructionVersions() {
  const service = await getAdminBillingServiceClient();
  const { data, error } = await service
    .from("payment_instruction_versions")
    .select("id, beneficiary_name, bank_name, iban_restricted_value, currency, instructions, active_from, active_to, created_at")
    .order("active_from", { ascending: false })
    .limit(20);
  if (error) {
    throw new Error("Payment instruction history could not be loaded.", { cause: error });
  }
  const now = Date.now();
  return (data ?? []).map((version) => {
    const activeFrom = new Date(version.active_from).getTime();
    const activeTo = version.active_to ? new Date(version.active_to).getTime() : null;
    const status = activeFrom > now
      ? "scheduled" as const
      : activeTo === null || activeTo > now
        ? "active" as const
        : "ended" as const;
    return { ...version, status };
  });
}
