import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";
import { getPendingPayments } from "@/server/dal/admin-payments";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { LegacyPaymentConfirmationForm } from "@/features/billing/legacy-payment-confirmation-form";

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
                      <LegacyPaymentConfirmationForm paymentId={payment.id} />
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
