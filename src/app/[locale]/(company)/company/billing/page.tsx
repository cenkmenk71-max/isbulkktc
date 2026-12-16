import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { CompanyWorkspaceNav } from "@/components/company/company-workspace-nav";
import { submitPackagePaymentAction } from "@/features/billing/package-transfer-actions";
import { getEmployerBillingWorkspace } from "@/server/dal/companies";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { requireAuthenticatedUser } from "@/server/dal/user";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;
type EmployerBillingPageProps = { params: Promise<{ locale: string }>; searchParams: Promise<{ company?: string; paymentStatus?: string }> };

export default async function EmployerBillingPage({ params, searchParams }: EmployerBillingPageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  setRequestLocale(locale);
  await requireAuthenticatedUser({ audience: "employer" });
  const [{ company }, copy] = await Promise.all([getEmployerBillingWorkspace(query.company), getTranslations("CompanyBilling")]);
  if (query.company && company.id !== query.company) notFound();

  const supabase = await createSupabaseServerClient();
  const { data: payments, error: paymentError } = await supabase
    .from("payment_confirmations")
    .select("id, company_id, amount, currency, request_reference, duration_days, package_name_snapshot, max_active_jobs_snapshot, status, payment_instruction_version_id, transfer_sender_name, transfer_reference, transfer_transferred_at, transfer_submitted_at, review_note, requested_at")
    .eq("company_id", company.id).order("requested_at", { ascending: false }).limit(50);
  if (paymentError) throw new Error("Company package payment history could not be loaded.", { cause: paymentError });
  const instructionIds = [...new Set((payments ?? []).map((p) => p.payment_instruction_version_id).filter((id): id is string => Boolean(id)))];
  let instructions: Array<{id:string;beneficiary_name:string;bank_name:string;iban_restricted_value:string;currency:string;instructions:string|null}> = [];
  if (instructionIds.length) {
    const result = await supabase.from("payment_instruction_versions")
      .select("id, beneficiary_name, bank_name, iban_restricted_value, currency, instructions").in("id", instructionIds);
    if (result.error) throw new Error("Payment instruction snapshot could not be loaded.", { cause: result.error });
    instructions = result.data ?? [];
  }
  const bankById = new Map(instructions.map((item) => [item.id,item]));
  const money = (amount:number,currency:string) => new Intl.NumberFormat(locale,{style:"currency",currency,maximumFractionDigits:0}).format(amount);
  const date = (value:string) => new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeStyle:"short"}).format(new Date(value));
  const statusLabel = (status:string) => {
    switch(status) {
      case "pending": return copy("status.pending");
      case "payment_submitted": return copy("status.payment_submitted");
      case "confirmed": return copy("status.confirmed");
      case "rejected": return copy("status.rejected");
      default: return status;
    }
  };
  const feedback = query.paymentStatus === "reported" ? copy("messages.reported")
    : query.paymentStatus === "failed" ? copy("messages.failed")
    : query.paymentStatus === "invalid" ? copy("messages.invalid")
    : query.paymentStatus === "duplicateReference" ? copy("messages.duplicateReference") : null;

  return (
    <main className="company-billing-page page-container">
      <CompanyWorkspaceNav companyId={company.id} activeSection="billing" canReviewApplications={false}/>
      <header className="company-billing-heading">
        <p className="eyebrow"><span className="eyebrow-rule"/>{company.name}</p>
        <h1>{copy("title")}</h1><p>{copy("description")}</p>
        <Link className="button button-outline" href="/packages">{copy("backToPackages")}</Link>
      </header>
      {feedback ? <p className="company-billing-feedback" role={query.paymentStatus === "reported" ? "status" : "alert"}>{feedback}</p> : null}
      {company.verification_status !== "verified" ? <section className="company-billing-card"><h2>{copy("verificationRequiredTitle")}</h2><p>{copy("verificationRequired")}</p></section> : null}
      <section className="company-billing-section">
        <header className="company-billing-section-heading"><div><p className="eyebrow">{copy("historyEyebrow")}</p><h2>{copy("historyTitle")}</h2></div><span className="company-billing-count">{payments?.length ?? 0}</span></header>
        {payments?.length ? (
          <div className="company-billing-list">
            {payments.map((payment) => {
              const bank = payment.payment_instruction_version_id ? bankById.get(payment.payment_instruction_version_id) : undefined;
              return (
                <article className="company-billing-card" key={payment.id}>
                  <header className="company-billing-card-heading"><div><p className="company-billing-reference">{payment.request_reference}</p><h3>{payment.package_name_snapshot}</h3></div><span className={`company-billing-status company-billing-status--${payment.status}`}>{statusLabel(payment.status)}</span></header>
                  <dl className="company-billing-details">
                    <div><dt>{copy("duration")}</dt><dd>{payment.duration_days} {copy("days")}</dd></div>
                    <div><dt>{copy("capacity")}</dt><dd>{payment.max_active_jobs_snapshot}</dd></div>
                    <div><dt>{copy("amount")}</dt><dd>{money(payment.amount,payment.currency)}</dd></div>
                    <div><dt>{copy("requestedAt")}</dt><dd>{date(payment.requested_at)}</dd></div>
                  </dl>
                  {bank ? <section className="company-billing-bank"><h4>{copy("bankDetails")}</h4><dl>
                    <div><dt>{copy("bank")}</dt><dd>{bank.bank_name}</dd></div><div><dt>{copy("beneficiary")}</dt><dd>{bank.beneficiary_name}</dd></div>
                    <div><dt>{copy("iban")}</dt><dd><strong>{bank.iban_restricted_value}</strong></dd></div><div><dt>{copy("currency")}</dt><dd>{bank.currency}</dd></div>
                    <div><dt>{copy("transferDescription")}</dt><dd><strong>{payment.request_reference}</strong></dd></div>
                  </dl>{bank.instructions ? <p>{bank.instructions}</p> : null}</section> : null}
                  {payment.status === "pending" && company.verification_status === "verified" ? bank ? (
                    <form action={submitPackagePaymentAction} className="company-billing-transfer-form">
                      <input type="hidden" name="confirmationId" value={payment.id}/><input type="hidden" name="companyId" value={company.id}/><input type="hidden" name="locale" value={locale}/>
                      <h4>{copy("transferTitle")}</h4><p>{copy("transferHelp")}</p>
                      <label>{copy("senderName")}<input autoComplete="name" minLength={2} maxLength={120} name="senderName" required/></label>
                      <label>{copy("transferReference")}<input autoComplete="off" minLength={2} maxLength={128} name="transferReference" required/></label>
                      <label>{copy("transferredAt")}<input type="date" name="transferredAt" defaultValue={new Date().toISOString().slice(0,10)} required/></label>
                      <button className="button button-dark" type="submit">{copy("submitTransfer")}</button>
                    </form>
                  ) : <p role="status">{copy("noInstructions")}</p> : null}
                  {payment.status === "payment_submitted" ? <p className="company-billing-notice" role="status">{copy("transferUnderReview",{sender:payment.transfer_sender_name ?? "",reference:payment.transfer_reference ?? ""})}</p> : null}
                  {payment.status === "confirmed" ? <p className="company-billing-notice" role="status">{copy("packageActivated")}</p> : null}
                  {payment.status === "rejected" ? <p className="company-billing-notice company-billing-notice--error" role="status">{payment.review_note || copy("paymentRejected")}</p> : null}
                </article>
              );
            })}
          </div>
        ) : <div className="company-billing-empty"><h3>{copy("emptyTitle")}</h3><p>{copy("emptyDescription")}</p><Link className="button button-dark" href="/packages">{copy("backToPackages")}</Link></div>}
      </section>
    </main>
  );
}
