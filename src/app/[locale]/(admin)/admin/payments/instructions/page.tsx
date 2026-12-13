import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { savePaymentInstructionsAction } from "@/features/billing/actions";
import { getPaymentInstructionVersions } from "@/server/dal/billing";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type PaymentInstructionsPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: "save"; saved?: string }>;
};

export default async function PaymentInstructionsPage({
  params,
  searchParams,
}: PaymentInstructionsPageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  setRequestLocale(locale);

  const mfa = await getPlatformAdminMfaStatus();
  const copy = await getTranslations("AdminBilling");
  if (!mfa.aal2) {
    return (
      <main className="admin-payments-page page-container">
        <AdminConsoleNav />
        <AdminMfaGate verifiedFactorId={mfa.verifiedTotpFactorId} />
      </main>
    );
  }

  const versions = await getPaymentInstructionVersions();
  const now = Date.now();
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });

  return (
    <main className="admin-payments-page page-container">
      <AdminConsoleNav />
      <header className="admin-payments-heading">
        <p className="eyebrow">{copy("instructionsTitle")}</p>
        <h1>{copy("instructionsTitle")}</h1>
        <p>{copy("instructionsDescription")}</p>
      </header>

      {query.error === "save" ? (
        <p className="form-message" data-status="error" role="alert">{copy("errors.save")}</p>
      ) : null}
      {query.saved === "1" ? (
        <p className="form-message" data-status="success" role="status">{copy("saved")}</p>
      ) : null}

      {!versions.length ? (
        <p className="form-message" data-status="warning" role="status">{copy("noInstructions")}</p>
      ) : (
        <section className="admin-payment-instruction-history" aria-labelledby="payment-instruction-history-title">
          <h2 id="payment-instruction-history-title">{copy("historyTitle")}</h2>
          <div className="admin-payment-instruction-list">
            {versions.map((version) => {
              const starts = new Date(version.active_from).getTime();
              const ends = version.active_to ? new Date(version.active_to).getTime() : null;
              const status = starts <= now && (ends === null || ends > now)
                ? "active"
                : starts > now ? "scheduled" : "ended";
              return (
                <article className="admin-payment-instruction-card" key={version.id}>
                  <div>
                    <strong>{version.beneficiary_name}</strong>
                    <span>{version.bank_name}</span>
                    <code dir="ltr">{version.iban_restricted_value}</code>
                  </div>
                  <div>
                    <span>{copy(status)}</span>
                    <time dateTime={version.active_from}>{formatter.format(new Date(version.active_from))}</time>
                    {version.active_to ? (
                      <time dateTime={version.active_to}>{formatter.format(new Date(version.active_to))}</time>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="admin-payment-instructions-form-section" aria-labelledby="payment-instruction-form-title">
        <h2 id="payment-instruction-form-title">{copy("instructionsTitle")}</h2>
        <form action={savePaymentInstructionsAction} className="admin-payment-instructions-form">
          <label>
            {copy("beneficiaryName")}
            <input autoComplete="organization" maxLength={120} name="beneficiaryName" required />
          </label>
          <label>
            {copy("bankName")}
            <input maxLength={120} name="bankName" required />
          </label>
          <label>
            {copy("iban")}
            <input
              autoCapitalize="characters"
              autoComplete="off"
              dir="ltr"
              maxLength={34}
              name="ibanRestrictedValue"
              pattern="[A-Za-z]{2}[0-9]{2}[A-Za-z0-9 ]{11,30}"
              placeholder="TR…"
              required
              spellCheck={false}
            />
          </label>
          <label>
            {copy("additionalInstructions")}
            <textarea maxLength={5000} name="instructions" rows={4} />
          </label>
          <button className="button button-dark" type="submit">{copy("saveInstructions")}</button>
        </form>
      </section>
    </main>
  );
}
