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

  // This page processes existing payment_confirmations records only.
  // The public package CTAs open WhatsApp/email drafts; they do not initiate an
  // online payment or upload a receipt. Verify the actual bank movement outside
  // the website before activating a package here.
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
                      </div>
                    </td>
                    <td>
                      <div className="payment-package">
                        <strong>{payment.package_name}</strong>
                        <span className="payment-code">{payment.package_code}</span>
                      </div>
                    </td>
                    <td className="payment-amount">{payment.amount_display}</td>
                    <td className="payment-date">
                      {new Intl.DateTimeFormat(locale, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(payment.requested_at))}
                    </td>
                    <td>
                      <form action={confirmPaymentAction} className="payment-confirm-form">
                        <input type="hidden" name="paymentId" value={payment.id} />
                        <button
                          className="button button-dark payment-confirm-button"
                          type="submit"
                        >
                          {copy("confirmButton")}
                        </button>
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

async function confirmPaymentAction(formData: FormData) {
  "use server";
  const { revalidatePath } = await import("next/cache");
  const { getPlatformAdminMfaStatus } = await import("@/server/dal/user");
  const { createSupabaseServerClient } = await import("@/server/db/supabase-server");
  const { getLocalePrefix } = await import("@/i18n/routing");

  // The page gate is presentation only. Re-verify the administrator's current
  // AAL2 session inside the Server Action before reading or mutating payment data.
  const { user, aal2 } = await getPlatformAdminMfaStatus();
  if (!aal2) return;

  const paymentId = z.string().uuid().safeParse(formData.get("paymentId"));
  if (!paymentId.success) return;

  const supabase = await createSupabaseServerClient();
  const { data: payment, error: paymentLookupError } = await supabase
    .from("payment_confirmations")
    .select("company_id, package_id")
    .eq("id", paymentId.data)
    .maybeSingle();

  if (paymentLookupError || !payment) {
    console.error("Pending payment lookup failed.", {
      code: paymentLookupError?.code ?? "NOT_FOUND",
    });
    return;
  }

  // This RPC assigns the package, removes the pending confirmation and writes
  // its audit event in one PostgreSQL transaction. Never split these writes.
  const { error: confirmationError } = await supabase.rpc("admin_confirm_payment", {
    _confirmation_id: paymentId.data,
  });

  if (confirmationError) {
    console.error("Payment confirmation failed.", {
      code: confirmationError.code,
      paymentId: paymentId.data,
    });
    return;
  }

  // Notification is deliberately outside the database transaction: a mail
  // provider outage must not undo a successful payment reconciliation.
  const [{ data: company, error: companyError }, { data: jobPackage, error: packageError }] =
    await Promise.all([
      supabase
        .from("companies")
        .select("name, public_email")
        .eq("id", payment.company_id)
        .maybeSingle(),
      supabase
        .from("job_packages")
        .select("display_name, max_active_jobs")
        .eq("id", payment.package_id)
        .maybeSingle(),
    ]);

  if (companyError || packageError) {
    console.error("Confirmed payment email context could not be loaded.", {
      companyCode: companyError?.code,
      packageCode: packageError?.code,
      paymentId: paymentId.data,
    });
  } else if (company?.public_email && jobPackage) {
    try {
      const { sendPackageActivatedEmail } = await import("@/server/email/mailer");
      await sendPackageActivatedEmail({
        to: company.public_email,
        locale: user.locale,
        companyName: company.name,
        packageName: jobPackage.display_name,
        maxJobs: jobPackage.max_active_jobs,
        expiresAt: null,
      });
    } catch (mailError) {
      console.error("Package activation email failed.", {
        error: mailError instanceof Error ? mailError.name : "unknown_error",
      });
    }
  }

  const prefix = getLocalePrefix(user.locale);
  revalidatePath(`${prefix}/admin/payments/pending`);
  revalidatePath(`${prefix}/admin/packages`);
}
