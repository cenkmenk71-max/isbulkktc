import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AlertTriangle, CheckCircle } from "lucide-react";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { OutreachComposer } from "@/features/admin/outreach-composer";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { getAppBaseUrl } from "@/server/config/app-url";
import { getMarketingCampaignReadiness } from "@/server/email/marketing-readiness";
import { renderMarketingEmail } from "../../../../../../supabase/functions/_shared/email-render.ts";
import { EMAIL_LOCALES, type EmailLocale } from "../../../../../../supabase/functions/_shared/email-copy.ts";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type AdminOutreachPageProps = {
  params: Promise<{ locale: string }>;
};

export default async function AdminOutreachPage({
  params,
}: AdminOutreachPageProps) {
  const { locale: requestedLocale } = await params;
  const locale = routing.locales.find(
    (supportedLocale) => supportedLocale === requestedLocale,
  );
  if (!locale) notFound();

  setRequestLocale(locale);
  const mfa = await getPlatformAdminMfaStatus();
  const [copy, readiness] = await Promise.all([getTranslations("AdminOutreach"), getMarketingCampaignReadiness()]);

  if (!mfa.aal2) {
    return (
      <main className="admin-outreach-page page-container">
        <AdminConsoleNav />
        <AdminMfaGate verifiedFactorId={mfa.verifiedTotpFactorId} />
      </main>
    );
  }

  let previewBaseUrl: URL;
  try {
    previewBaseUrl = getAppBaseUrl();
  } catch {
    // The preview remains inspectable during an origin configuration incident;
    // the readiness card still reports the missing production origin.
    previewBaseUrl = new URL("https://isbulkktc.com");
  }
  const previewUnsubscribeUrl =
    "https://isbulkktc.com/api/email/unsubscribe?e=preview%40example.invalid&s=PREVIEW-ONLY";
  const previewHtmlByLocale = Object.fromEntries(
    EMAIL_LOCALES.map((emailLocale) => [
      emailLocale,
      renderMarketingEmail({
        locale: emailLocale,
        siteUrl: new URL(emailLocale === "tr" ? "/" : `/${emailLocale}/`, previewBaseUrl).toString(),
        unsubscribeUrl: previewUnsubscribeUrl,
      }).html,
    ]),
  ) as Record<EmailLocale, string>;

  return (
    <main className="admin-outreach-page page-container">
      <AdminConsoleNav />
      <header className="admin-packages-heading">
        <p className="eyebrow">
          <span className="eyebrow-rule" />
          {copy("eyebrow")}
        </p>
        <h1>{copy("title")}</h1>
        <p>{copy("description")}</p>
      </header>

      <section className="admin-outreach-status-section" aria-labelledby="resend-status-title">
        <header className="admin-packages-section-heading">
          <div>
            <p className="eyebrow">
              <span className="eyebrow-rule" />
              {copy("resendStatusEyebrow")}
            </p>
            <h2 id="resend-status-title">{copy("resendStatusTitle")}</h2>
            <p>{copy("resendStatusDescription")}</p>
          </div>
        </header>
        <div className="admin-outreach-status-card">
          {readiness.testReady ? (
            <div className="status-ready">
              <CheckCircle size={24} aria-hidden="true" className="status-icon ready" />
              <div className="status-content">
                <h3>{copy("readyTitle")}</h3>
                <p>{copy("readyDescription")}</p>
              </div>
            </div>
          ) : (
            <div className="status-warning">
              <AlertTriangle size={24} aria-hidden="true" className="status-icon warning" />
              <div className="status-content">
                <h3>{copy("notConfiguredTitle")}</h3>
                <p>{copy("notConfiguredDescription")}</p>
                <ul className="missing-vars">
                  {!readiness.checks.productionContext && <li>{copy("missingProductionContext")}</li>}
                  {!readiness.checks.resendKey && <li><code>RESEND_API_KEY</code> {copy("missingResendKey")}</li>}
                  {!readiness.checks.unsubscribeSigning && <li>{copy("missingUnsubscribeSigning")}</li>}
                  {!readiness.checks.serviceRole && <li>{copy("missingServiceRole")}</li>}
                  {!readiness.checks.suppressionSchema && <li>{copy("missingSuppressionSchema")}</li>}
                </ul>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="admin-outreach-status-section" aria-labelledby="campaign-status-title">
        <header className="admin-packages-section-heading">
          <div>
            <p className="eyebrow">
              <span className="eyebrow-rule" />
              {copy("campaignStatusEyebrow")}
            </p>
            <h2 id="campaign-status-title">{copy("campaignStatusTitle")}</h2>
          </div>
        </header>
        <div className="admin-outreach-status-card">
          {readiness.ready ? (
            <div className="status-ready">
              <CheckCircle size={24} aria-hidden="true" className="status-icon ready" />
              <div className="status-content">
                <h3>{copy("campaignReadyTitle")}</h3>
                <p>{copy("campaignReadyDescription")}</p>
              </div>
            </div>
          ) : (
            <div className="status-warning">
              <AlertTriangle size={24} aria-hidden="true" className="status-icon warning" />
              <div className="status-content">
                <h3>{copy("campaignBlockedTitle")}</h3>
                <p>{copy("campaignBlockedDescription")}</p>
                <ul className="missing-vars">
                  {!readiness.checks.productionContext && <li>{copy("missingProductionContext")}</li>}
                  {!readiness.checks.resendKey && <li><code>RESEND_API_KEY</code> {copy("missingResendKey")}</li>}
                  {!readiness.checks.cronSecret && <li><code>MARKETING_CRON_SECRET</code> {copy("missingCronSecret")}</li>}
                  {!readiness.checks.consentFlag && <li><code>MARKETING_CAMPAIGN_CONSENT_READY</code> {copy("missingConsentFlag")}</li>}
                  {!readiness.checks.unsubscribeSigning && <li>{copy("missingUnsubscribeSigning")}</li>}
                  {!readiness.checks.appUrl && <li>{copy("missingAppUrl")}</li>}
                  {!readiness.checks.serviceRole && <li>{copy("missingServiceRole")}</li>}
                  {!readiness.checks.suppressionSchema && <li>{copy("missingSuppressionSchema")}</li>}
                  {readiness.checks.consentSchema === false && <li>{copy("missingConsentSchema")}</li>}
                  {readiness.checks.recipientRpc === false && <li>{copy("missingRecipientRpc")}</li>}
                </ul>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="admin-outreach-composer-section" aria-labelledby="composer-title">
        <header className="admin-packages-section-heading">
          <div>
            <p className="eyebrow">
              <span className="eyebrow-rule" />
              {copy("composerEyebrow")}
            </p>
            <h2 id="composer-title">{copy("composerTitle")}</h2>
            <p>{copy("composerDescription")}</p>
          </div>
        </header>
        <OutreachComposer previewHtmlByLocale={previewHtmlByLocale} />
      </section>
    </main>
  );
}