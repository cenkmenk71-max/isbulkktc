import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { CompanyWorkspaceNav } from "@/components/company/company-workspace-nav";
import { TransferDateTimeField } from "@/features/billing/transfer-datetime-field";
import {
  createCompanyOrderAction,
  submitCompanyPaymentAction,
} from "@/features/billing/actions";
import {
  getCompanyBillingDashboard,
  getOrderPaymentInstructions,
} from "@/server/dal/billing";
import { getEmployerWorkspace } from "@/server/dal/companies";
import { requireAuthenticatedUser } from "@/server/dal/user";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type CompanyBillingPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    company?: string;
    order?: string;
    error?: "order" | "payment";
    submitted?: string;
  }>;
};

function formatTry(locale: string, amount: number): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "TRY",
    maximumFractionDigits: 0,
  }).format(amount);
}

function readPackageSnapshot(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export default async function CompanyBillingPage({
  params,
  searchParams,
}: CompanyBillingPageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();

  setRequestLocale(locale);
  await requireAuthenticatedUser({ audience: "employer" });
  const [{ company }, copy] = await Promise.all([
    getEmployerWorkspace(query.company),
    getTranslations("CompanyBilling"),
  ]);
  if (query.company && company.id !== query.company) notFound();

  const billing = await getCompanyBillingDashboard(company.id);
  const selectedOrder = query.order
    ? billing.orders.find((order) => order.id === query.order) ?? null
    : null;
  if (query.order && !selectedOrder) notFound();

  let paymentInstructions: Awaited<ReturnType<typeof getOrderPaymentInstructions>> | null = null;
  if (selectedOrder?.status === "awaiting_transfer") {
    try {
      paymentInstructions = await getOrderPaymentInstructions(selectedOrder.id);
    } catch (error) {
      console.error("Order payment instructions could not be loaded.", {
        error: error instanceof Error ? error.message : "unknown_error",
      });
    }
  }

  const formatter = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const currency = (amount: number) => formatTry(locale, amount);

  return (
    <main className="company-billing-page page-container">
      <CompanyWorkspaceNav
        companyId={company.id}
        activeSection="billing"
        canReviewApplications={true}
      />
      <header className="page-heading">
        <p className="eyebrow">{company.name}</p>
        <h1>{copy("title")}</h1>
        <p>{copy("description")}</p>
      </header>

      {query.error === "order" ? (
        <p className="form-message" data-status="error" role="alert">{copy("orderError")}</p>
      ) : null}
      {query.error === "payment" ? (
        <p className="form-message" data-status="error" role="alert">{copy("paymentError")}</p>
      ) : null}
      {query.submitted === "1" ? (
        <p className="form-message" data-status="success" role="status">{copy("transferSubmitted")}</p>
      ) : null}

      <section className="company-billing-balance" aria-labelledby="company-billing-balance-title">
        <div>
          <p className="eyebrow">{copy("creditsTitle")}</p>
          <h2 id="company-billing-balance-title" className="company-billing-credit-count">
            {billing.availableBalance.toLocaleString(locale)}
          </h2>
        </div>
        <span className="company-billing-credit-unit">{copy("creditsTitle")}</span>
      </section>

      {!billing.checkoutAvailable ? (
        <p className="form-message" data-status="warning" role="status">
          {copy("noBankInstructions")}
        </p>
      ) : null}

      <section className="company-billing-plans" aria-labelledby="company-billing-plans-title">
        <header className="section-heading">
          <h2 id="company-billing-plans-title">{copy("plansTitle")}</h2>
          <p>{copy("plansDescription")}</p>
        </header>
        <div className="company-billing-plan-grid">
          {billing.plans.map((plan) => (
            <article className="company-billing-plan-card" key={plan.code}>
              <header>
                <h3>{plan.name}</h3>
                <p>{plan.blurb}</p>
              </header>
              <p className="company-billing-plan-credits">
                {plan.listing_count?.toLocaleString(locale)} {copy("creditsTitle")}
              </p>
              <dl className="company-billing-plan-prices">
                <div>
                  <dt>{copy("day1")}</dt>
                  <dd>{currency(plan.price_1)}</dd>
                </div>
                <div>
                  <dt>{copy("day7")}</dt>
                  <dd>{currency(plan.price_7)}</dd>
                </div>
                <div>
                  <dt>{copy("day30")}</dt>
                  <dd>{currency(plan.price_30)}</dd>
                </div>
              </dl>
              <form action={createCompanyOrderAction} className="company-billing-order-form">
                <input name="companyId" type="hidden" value={company.id} />
                <input name="listingPlanCode" type="hidden" value={plan.code} />
                <label>
                  {copy("chooseDuration")}
                  <select defaultValue="30" name="durationDays" required>
                    <option value="1">{copy("day1")} · {currency(plan.price_1)}</option>
                    <option value="7">{copy("day7")} · {currency(plan.price_7)}</option>
                    <option value="30">{copy("day30")} · {currency(plan.price_30)}</option>
                  </select>
                </label>
                <button className="button button-dark" disabled={!billing.checkoutAvailable} type="submit">
                  {copy("createOrder")}
                </button>
              </form>
            </article>
          ))}
        </div>
      </section>

      {selectedOrder ? (
        <section className="company-billing-selected-order" aria-labelledby="selected-order-title">
          <header className="section-heading">
            <h2 id="selected-order-title">{copy("instructionsTitle")}</h2>
            <p>{copy("orderReference")}: <strong>{selectedOrder.reference_code}</strong></p>
          </header>
          <dl className="company-billing-instruction-grid">
            <div><dt>{copy("amount")}</dt><dd>{currency(selectedOrder.total_minor)}</dd></div>
            <div><dt>{copy("statusLabel")}</dt><dd>{copy(`status.${selectedOrder.status}` as never)}</dd></div>
            <div><dt>{copy("expires")}</dt><dd>{formatter.format(new Date(selectedOrder.expires_at))}</dd></div>
          </dl>

          {selectedOrder.status === "awaiting_transfer" && !paymentInstructions ? (
            <p className="form-message" data-status="error" role="alert">{copy("paymentError")}</p>
          ) : null}
          {selectedOrder.status === "awaiting_transfer" && paymentInstructions ? (
            <>
              <dl className="company-billing-bank-details">
                <div><dt>{copy("beneficiaryName")}</dt><dd>{paymentInstructions.beneficiary_name}</dd></div>
                <div><dt>{copy("bankName")}</dt><dd>{paymentInstructions.bank_name}</dd></div>
                <div><dt>{copy("iban")}</dt><dd dir="ltr">{paymentInstructions.iban_restricted_value}</dd></div>
                <div><dt>{copy("reference")}</dt><dd dir="ltr">{paymentInstructions.reference_code}</dd></div>
                <div><dt>{copy("amount")}</dt><dd>{currency(paymentInstructions.total_minor)}</dd></div>
                {paymentInstructions.instructions ? (
                  <div><dt>{copy("extraInstructions")}</dt><dd>{paymentInstructions.instructions}</dd></div>
                ) : null}
              </dl>
              <p className="company-billing-transfer-help">{copy("transferHelp")}</p>
              {new Date(paymentInstructions.expires_at).getTime() > Date.now() ? (
                <form action={submitCompanyPaymentAction} className="company-billing-transfer-form">
                  <input name="companyId" type="hidden" value={company.id} />
                  <input name="orderId" type="hidden" value={selectedOrder.id} />
                  <h3>{copy("submitTitle")}</h3>
                  <label>
                    {copy("senderName")}
                    <input autoComplete="name" maxLength={120} name="senderName" required />
                  </label>
                  <label>
                    {copy("transferReference")}
                    <input maxLength={128} name="transferReference" required />
                  </label>
                  <TransferDateTimeField label={copy("transferredAt")} />
                  <button className="button button-dark" type="submit">{copy("submitTransfer")}</button>
                </form>
              ) : (
                <p className="form-message" data-status="error" role="alert">{copy("status.expired")}</p>
              )}
            </>
          ) : selectedOrder.status === "payment_submitted" || selectedOrder.status === "payment_under_review" ? (
            <p className="form-message" data-status="success" role="status">{copy(`status.${selectedOrder.status}` as never)}</p>
          ) : null}
        </section>
      ) : null}

      <section className="company-billing-orders" aria-labelledby="company-billing-orders-title">
        <header className="section-heading">
          <h2 id="company-billing-orders-title">{copy("ordersTitle")}</h2>
        </header>
        {billing.orders.length ? (
          <div className="company-billing-order-list">
            {billing.orders.map((order) => {
              const snapshot = readPackageSnapshot(order.package_snapshot);
              const statusKey = `status.${order.status}`;
              return (
                <article className="company-billing-order-card" key={order.id}>
                  <div>
                    <h3>{typeof snapshot.name === "string" ? snapshot.name : copy("orderReference")}</h3>
                    <p>{order.reference_code}</p>
                    <p>{formatter.format(new Date(order.created_at))}</p>
                  </div>
                  <div>
                    <strong>{currency(order.total_minor)}</strong>
                    <span>{copy(statusKey as never)}</span>
                  </div>
                  {order.status === "awaiting_transfer" ? (
                    <Link
                      className="button button-outline"
                      href={{ pathname: "/company/billing", query: { company: company.id, order: order.id } }}
                    >
                      {copy("instructionsTitle")}
                    </Link>
                  ) : null}
                </article>
              );
            })}
          </div>
        ) : (
          <p className="company-billing-empty" role="status">{copy("noOrders")}</p>
        )}
      </section>

      <section className="company-billing-ledger" aria-labelledby="company-billing-ledger-title">
        <header className="section-heading">
          <h2 id="company-billing-ledger-title">{copy("ledgerTitle")}</h2>
        </header>
        {billing.ledger.length ? (
          <ul className="company-billing-ledger-list">
            {billing.ledger.map((entry) => (
              <li key={entry.id}>
                <span>{copy(`ledger.${entry.entry_type}` as never)}</span>
                <strong data-direction={entry.quantity_delta > 0 ? "positive" : "negative"}>
                  {entry.quantity_delta > 0 ? "+" : ""}{entry.quantity_delta.toLocaleString(locale)}
                </strong>
                <time dateTime={entry.created_at}>{formatter.format(new Date(entry.created_at))}</time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="company-billing-empty" role="status">{copy("emptyLedger")}</p>
        )}
      </section>
    </main>
  );
}
