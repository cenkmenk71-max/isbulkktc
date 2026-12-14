import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";
import { getPendingPayments } from "@/server/dal/admin-payments";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type AdminPaymentsPendingPageProps = {
  params: Promise<{ locale: string }>;
};

export default async function AdminPaymentsPendingPage({
  params,
}: AdminPaymentsPendingPageProps) {
  const { locale: requestedLocale } = await params;
  const locale = routing.locales.find(
    (supportedLocale) => supportedLocale === requestedLocale,
  );
  if (!locale) notFound();

  setRequestLocale(locale);
  const mfa = await getPlatformAdminMfaStatus();
  const copy = await getTranslations("AdminPayments");

  if (!mfa.aal2) {
    return (
      <main className="admin-payments-page page-container">
        <AdminConsoleNav />
        <AdminMfaGate verifiedFactorId={mfa.verifiedTotpFactorId} />
      </main>
    );
  }

  const payments = await getPendingPayments();

  return (
    <main className="admin-payments-page page-container">
      <AdminConsoleNav />
      <header className="admin-payments-heading">
        <p className="eyebrow">
          <span className="eyebrow-rule" />
          {copy("eyebrow")}
        </p>
        <h1>{copy("title")}</h1>
        <p>{copy("description")}</p>
      </header>

      <section className="admin-payments-section" aria-labelledby="pending-payments-title">
        <header className="admin-payments-section-heading">
          <div>
            <p className="eyebrow">
              <span className="eyebrow-rule" />
              {copy("pendingEyebrow")}
            </p>
            <h2 id="pending-payments-title">{copy("pendingTitle")}</h2>
            <p>{copy("pendingDescription")}</p>
          </div>
          <span className="admin-count">{payments.length}</span>
        </header>

        {payments.length ? (
          <div className="admin-payments-table-container">
            <table className="admin-payments-table" role="table">
              <thead>
                <tr>
                  <th scope="col">{copy("table.company")}</th>
                  <th scope="col">{copy("table.package")}</th>
                  <th scope="col">{copy("table.requestReference")}</th>
                  <th scope="col">{copy("table.duration")}</th>
                  <th scope="col">{copy("table.amount")}</th>
                  <th scope="col">{copy("table.requestedAt")}</th>
                  <th scope="col">{copy("table.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((payment) => (
                  <tr key={payment.id}>
                    <td>
                      <div className="payment-company">
                        <strong>{payment.company_name}</strong>
                        <span className="payment-slug">{payment.company_slug}</span>
                        {payment.company_email ? (
                          <span className="payment-slug">{payment.company_email}</span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <div className="payment-package">
                        <strong>{payment.package_name}</strong>
                        <span className="payment-code">
                          {payment.package_code} · {copy("packageCredits", {
                            count: payment.max_active_jobs,
                          })}
                        </span>
                      </div>
                    </td>
                    <td className="payment-code">{payment.request_reference}</td>
                    <td>{copy("days", { count: payment.duration_days })}</td>
                    <td className="payment-amount">{payment.amount_display}</td>
                    <td className="payment-date">
                      {new Intl.DateTimeFormat(locale, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(payment.requested_at))}
                    </td>
                    <td>
                      <form action={reviewPaymentAction} className="payment-confirm-form">
                        <input type="hidden" name="paymentId" value={payment.id} />
                        <label className="admin-payment-review-field">
                          {copy("bankReferenceLabel")}
                          <input
                            autoComplete="off"
                            maxLength={128}
                            name="bankReferenceNormalized"
                            placeholder="BANK-REFERENCE"
                          />
                        </label>
                        <label className="admin-payment-review-field">
                          {copy("reviewNoteLabel")}
                          <input
                            autoComplete="off"
                            maxLength={2000}
                            name="reviewNote"
                          />
                        </label>
                        <div className="admin-payment-review-actions">
                          <button
                            className="button button-dark payment-confirm-button"
                            name="decision"
                            type="submit"
                            value="confirmed"
                          >
                            {copy("confirmButton")}
                          </button>
                          <button
                            className="button button-outline payment-confirm-button"
                            name="decision"
                            type="submit"
                            value="rejected"
                          >
                            {copy("rejectButton")}
                          </button>
                        </div>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="admin-payments-empty" role="status">
            {copy("emptyPayments")}
          </p>
        )}
      </section>
    </main>
  );
}

async function reviewPaymentAction(formData: FormData) {
  "use server";
  const { revalidatePath } = await import("next/cache");
  const { getPlatformAdminMfaStatus } = await import("@/server/dal/user");
  const { createSupabaseServerClient } = await import("@/server/db/supabase-server");
  const { getLocalePrefix } = await import("@/i18n/routing");

  // Re-check AAL2 inside the mutation; the page gate alone is not authorization.
  const { user, aal2 } = await getPlatformAdminMfaStatus();
  if (!aal2) return;

  const parsed = z.object({
    paymentId: z.string().uuid(),
    decision: z.enum(["confirmed", "rejected"]),
    bankReferenceNormalized: z.string().trim().max(128),
    reviewNote: z.string().trim().max(2000),
  }).safeParse({
    paymentId: formData.get("paymentId"),
    decision: formData.get("decision"),
    bankReferenceNormalized: formData.get("bankReferenceNormalized") ?? "",
    reviewNote: formData.get("reviewNote") ?? "",
  });
  if (!parsed.success) return;

  const supabase = await createSupabaseServerClient();
  const { data: payment, error: paymentLookupError } = await supabase
    .from("payment_confirmations")
    .select(
      "company_id, package_id, package_name_snapshot, max_active_jobs_snapshot, duration_days",
    )
    .eq("id", parsed.data.paymentId)
    .eq("status", "pending")
    .maybeSingle();

  if (paymentLookupError || !payment) {
    console.error("Pending package request lookup failed.", {
      code: paymentLookupError?.code ?? "NOT_FOUND",
    });
    return;
  }

  if (parsed.data.decision === "confirmed") {
    if (!parsed.data.bankReferenceNormalized) return;

    const { error } = await supabase.rpc("admin_confirm_payment", {
      _confirmation_id: parsed.data.paymentId,
      _bank_reference_normalized: parsed.data.bankReferenceNormalized,
    });
    if (error) {
      console.error("IBAN package request confirmation failed.", {
        code: error.code,
        paymentId: parsed.data.paymentId,
      });
      return;
    }

    const { data: company, error: companyError } = await supabase
      .from("companies")
      .select("name, public_email")
      .eq("id", payment.company_id)
      .maybeSingle();

    if (companyError) {
      console.error("Confirmed package activation email context failed.", {
        code: companyError.code,
      });
    } else if (company?.public_email) {
      try {
        const { sendPackageActivatedEmail } = await import("@/server/email/mailer");
        await sendPackageActivatedEmail({
          to: company.public_email,
          locale: user.locale,
          companyName: company.name,
          packageName: payment.package_name_snapshot,
          maxJobs: payment.max_active_jobs_snapshot,
          jobDurationDays: payment.duration_days,
          expiresAt: null,
          activationId: parsed.data.paymentId,
        });
      } catch (mailError) {
        console.error("Package activation email failed.", {
          error: mailError instanceof Error ? mailError.name : "unknown_error",
        });
      }
    }
  } else {
    if (!parsed.data.reviewNote) return;

    const { error } = await supabase.rpc("admin_reject_payment_confirmation", {
      _confirmation_id: parsed.data.paymentId,
      _review_note: parsed.data.reviewNote,
    });
    if (error) {
      console.error("IBAN package request rejection failed.", {
        code: error.code,
        paymentId: parsed.data.paymentId,
      });
      return;
    }
  }

  const prefix = getLocalePrefix(user.locale);
  revalidatePath(`${prefix}/admin/payments/pending`);
  revalidatePath(`${prefix}/admin/packages`);
}
