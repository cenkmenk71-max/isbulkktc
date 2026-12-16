import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { PaymentInstructionsForm, PaymentInstructionHistory } from "@/features/billing/admin-payment-forms";
import { getPaymentInstructionVersions } from "@/server/dal/admin-payments";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;
type PaymentInstructionsPageProps = { params: Promise<{ locale: string }> };

export default async function AdminPaymentInstructionsPage({params}:PaymentInstructionsPageProps) {
  const {locale:requestedLocale}=await params;
  const locale=routing.locales.find((item)=>item===requestedLocale);
  if(!locale)notFound();
  setRequestLocale(locale);
  const [mfa,copy]=await Promise.all([getPlatformAdminMfaStatus(),getTranslations("AdminPayments")]);
  if(!mfa.aal2) return <main className="admin-payments-page page-container"><AdminConsoleNav/><AdminMfaGate verifiedFactorId={mfa.verifiedTotpFactorId}/></main>;
  const instructions=await getPaymentInstructionVersions();
  return <main className="admin-payments-page page-container">
    <AdminConsoleNav/>
    <header className="admin-payments-heading"><p className="eyebrow"><span className="eyebrow-rule"/>{copy("ibanSectionEyebrow")}</p><h1>{copy("ibanSectionTitle")}</h1><p>{copy("ibanSectionDescription")}</p></header>
    <section className="admin-payments-section"><PaymentInstructionsForm/><PaymentInstructionHistory instructions={instructions}/></section>
  </main>;
}
