import { setRequestLocale } from "next-intl/server";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { notFound } from "next/navigation";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";
import { AdminTalentPoolClient } from "@/features/talent-pool/admin-talent-pool-client";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { createSupabaseServerClient } from "@/server/db/supabase-server";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type AdminTalentPoolPageProps = {
  params: Promise<{ locale: string }>;
};

export default async function AdminTalentPoolPage({
  params,
}: AdminTalentPoolPageProps) {
  const { locale: requestedLocale } = await params;
  const locale = routing.locales.find(
    (supportedLocale) => supportedLocale === requestedLocale,
  );
  if (!locale) notFound();

  setRequestLocale(locale);
  const mfa = await getPlatformAdminMfaStatus();
  if (!mfa.aal2) {
    return (
      <main className="admin-talent-pool-page page-container">
        <AdminConsoleNav />
        <AdminMfaGate verifiedFactorId={mfa.verifiedTotpFactorId} />
      </main>
    );
  }

  const supabase = await createSupabaseServerClient();
  const [importedResult, memberResult, entriesResult] = await Promise.all([
    supabase
      .from("talent_pool_entries")
      .select("id", { head: true, count: "exact" }),
    supabase
      .from("candidate_profiles")
      .select("id", { head: true, count: "exact" })
      .eq("visibility", "public"),
    supabase
      .from("talent_pool_entries")
      .select("id, full_name, email, phone, headline, location, skills, summary, created_at")
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  if (importedResult.error || memberResult.error || entriesResult.error) {
    // A failed query is not an empty candidate pool. Stop the page so the
    // localized retry boundary is shown instead of misleading zero counts.
    console.error("Admin talent-pool data could not be loaded.", {
      importedCode: importedResult.error?.code,
      memberCode: memberResult.error?.code,
      entriesCode: entriesResult.error?.code,
    });
    throw new Error("Talent-pool counts and records could not be loaded.", {
      cause: importedResult.error ?? memberResult.error ?? entriesResult.error,
    });
  }

  const importedCandidates = importedResult.count ?? 0;
  const memberCandidates = memberResult.count ?? 0;
  const totalCandidates = importedCandidates + memberCandidates;
  const entries = (entriesResult.data ?? []) as Array<{
    id: string;
    full_name: string;
    email: string;
    phone: string | null;
    headline: string | null;
    location: string | null;
    skills: string[];
    summary: string | null;
    created_at: string;
  }>;

  return (
    <main className="admin-talent-pool-page page-container">
      <AdminConsoleNav />
      <AdminTalentPoolClient
        _locale={locale}
        totalCandidates={totalCandidates}
        importedCandidates={importedCandidates}
        memberCandidates={memberCandidates}
        entries={entries}
      />
    </main>
  );
}
