import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { startBankTransferReviewAction, reconcileBankTransferAction } from "@/features/billing/actions";
import { getPendingBankTransferSubmissions } from "@/server/dal/billing";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type BankTransfersPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: "review" | "reconcile"; reconciled?: string; reviewed?: string }>;
};

function amount(locale: string, currency: string, value: number): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

function snapshotName(value: unknown): string {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const name = (value as Record<string, unknown>).name;
    if (typeof name === "string") return name;
  }
  return "Listing package";
}

export default async function BankTransfersPage({ params, searchParams }: BankTransfersPageProps) {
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

  const submissions = await getPendingBankTransferSubmissions();
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });

  return (
    <main className="admin-payments-page page-container">
      <AdminConsoleNav />
      <header className="admin-payments-heading">
        <p className="eyebrow">{copy("transfersTitle")}</p>
        <h1>{copy("transfersTitle")}</h1>
        <p>{copy("transfersDescription")}</p>
      </header>

      {query.error === "review" ? (
        <p className="form-message" data-status="error" role="alert">{copy("errors.review")}</p>
      ) : null}
      {query.error === "reconcile" ? (
        <p className="form-message" data-status="error" role="alert">{copy("errors.reconcile")}</p>
      ) : null}
      {query.reviewed === "1" || query.reconciled === "1" ? (
        <p className="form-message" data-status="success" role="status">
          {query.reconciled === "1" ? copy("reconciled") : copy("reviewStarted")}
        </p>
      ) : null}

      {submissions.length ? (
        <div className="admin-payments-table-container">
          <table className="admin-payments-table">
            <thead>
              <tr>
                <th scope="col">{copy("company")}</th>
                <th scope="col">{copy("package")}</th>
                <th scope="col">{copy("amount")}</th>
                <th scope="col">{copy("sender")}</th>
                <th scope="col">{copy("transferReference")}</th>
                <th scope="col">{copy("transferredAt")}</th>
                <th scope="col">{copy("status")}</th>
                <th scope="col">{copy("actions")}</th>
              </tr>
            </thead>
            <tbody>
              {submissions.map(({ id, order, company, ...submission }) => {
                const amountMatches =
                  submission.amount_minor === order.total_minor &&
                  submission.currency === order.currency;
                return (
                  <tr key={id}>
                    <td>
                      <div className="payment-company">
                        <strong>{company.name}</strong>
                        <span className="payment-slug">{company.slug}</span>
                      </div>
                      <small>{order.reference_code}</small>
                    </td>
                    <td>{snapshotName(order.package_snapshot)}</td>
                    <td className="payment-amount">
                      <strong>{amount(locale, order.currency, order.total_minor)}</strong>
                      <span data-status={amountMatches ? "success" : "error"}>
                        {amount(locale, submission.currency, submission.amount_minor)}
                      </span>
                      {!amountMatches ? <small role="alert">{copy("amountMismatch")}</small> : null}
                    </td>
                    <td>{submission.sender_name}</td>
                    <td dir="ltr">{submission.transfer_reference}</td>
                    <td>{formatter.format(new Date(submission.transferred_at))}</td>
                    <td>{copy(`orderStatus.${order.status}` as never)}</td>
                    <td>
                      {submission.status === "submitted" ? (
                        <form action={startBankTransferReviewAction}>
                          <input name="orderId" type="hidden" value={order.id} />
                          <input name="submissionId" type="hidden" value={id} />
                          <button className="button button-outline" type="submit">
                            {copy("startReview")}
                          </button>
                        </form>
                      ) : (
                        <div className="admin-bank-transfer-actions">
                          <form action={reconcileBankTransferAction} className="admin-bank-transfer-decision">
                            <input name="orderId" type="hidden" value={order.id} />
                            <input name="submissionId" type="hidden" value={id} />
                            <input name="decision" type="hidden" value="accepted" />
                            <label>
                              {copy("bankReference")}
                              <input
                                autoComplete="off"
                                maxLength={128}
                                name="bankReferenceNormalized"
                                required
                              />
                            </label>
                            <button className="button button-dark" disabled={!amountMatches} type="submit">
                              {copy("accept")}
                            </button>
                          </form>
                          <form action={reconcileBankTransferAction} className="admin-bank-transfer-decision">
                            <input name="orderId" type="hidden" value={order.id} />
                            <input name="submissionId" type="hidden" value={id} />
                            <input name="decision" type="hidden" value="rejected" />
                            <input name="bankReferenceNormalized" type="hidden" value="" />
                            <label>
                              {copy("rejectionNotes")}
                              <textarea maxLength={2000} name="notes" required rows={2} />
                            </label>
                            <button className="button button-outline" type="submit">
                              {copy("reject")}
                            </button>
                          </form>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="admin-payments-empty" role="status">{copy("emptyQueue")}</p>
      )}
    </main>
  );
}
