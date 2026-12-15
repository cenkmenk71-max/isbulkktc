import "server-only";

import { resolvePaymentCompany, type PaymentCompany } from "@/features/billing/admin-payment-company";
import { requirePlatformRole } from "@/server/dal/user";
import { createSupabaseServiceClient } from "@/server/db/supabase-server";

export async function getPendingPayments() {
  await requirePlatformRole("platform_admin");
  // This is an administrative review surface. The role check above is
  // completed before the service client reads the private company e-mail.
  const supabase = createSupabaseServiceClient();

  const { data, error } = await supabase
    .from("payment_confirmations")
    .select(
      `
        id,
        company_id,
        package_id,
        amount,
        currency,
        request_reference,
        duration_days,
        package_code_snapshot,
        package_name_snapshot,
        max_active_jobs_snapshot,
        requested_at,
        status,
        companies!inner (name, slug, public_email)
      `,
    )
    .eq("status", "pending")
    .order("requested_at", { ascending: true })
    .limit(100);

  if (error) {
    throw new Error("Pending package payment requests could not be loaded.", {
      cause: error,
    });
  }

  type PendingPaymentRow = {
    id: string;
    company_id: string;
    package_id: string;
    amount: number;
    currency: string;
    request_reference: string;
    duration_days: number;
    package_code_snapshot: string;
    package_name_snapshot: string;
    max_active_jobs_snapshot: number;
    requested_at: string;
    status: string;
    companies: PaymentCompany | PaymentCompany[] | null;
  };

  return (data ?? []).map((row: PendingPaymentRow) => {
    const company = resolvePaymentCompany(row.companies);
    if (!company) {
      throw new Error("Pending payment request has no associated company.");
    }
    return {
      id: row.id,
      company_id: row.company_id,
      company_name: company.name,
      company_slug: company.slug,
      company_email: company.public_email,
      package_id: row.package_id,
      package_code: row.package_code_snapshot,
      package_name: row.package_name_snapshot,
      max_active_jobs: row.max_active_jobs_snapshot,
      duration_days: row.duration_days,
      request_reference: row.request_reference,
      amount: row.amount,
      currency: row.currency,
      amount_display: new Intl.NumberFormat("tr-TR", {
        style: "currency",
        currency: row.currency,
      }).format(row.amount),
      requested_at: row.requested_at,
    };
  });
}
