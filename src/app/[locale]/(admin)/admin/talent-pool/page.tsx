import { setRequestLocale } from "next-intl/server";
import { AdminMfaGate } from "@/features/identity/admin-mfa-gate";
import { notFound, redirect } from "next/navigation";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";
import { AdminTalentPoolClient } from "@/features/talent-pool/admin-talent-pool-client";
import { AdminConsoleNav } from "@/components/admin/admin-console-nav";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { talentPoolLocations } from "@/features/talent-pool/schemas";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type AdminTalentPoolPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    q?: string | string[];
    location?: string | string[];
    source?: string | string[];
    page?: string | string[];
  }>;
};

const TALENT_POOL_PAGE_SIZE = 25;
const TALENT_POOL_SOURCES = ["bulk_import", "directory", "partner"] as const;

function firstSearchValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function normalizeTalentPoolSearch(value: string): string {
  return value
    .replace(/[^\p{L}\p{N}\s@.+_-]/gu, "")
    .trim()
    .slice(0, 80);
}
export default async function AdminTalentPoolPage({
  params,
  searchParams,
}: AdminTalentPoolPageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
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

  const search = normalizeTalentPoolSearch(firstSearchValue(query.q));
  const locationFilter = talentPoolLocations.includes(
    firstSearchValue(query.location) as (typeof talentPoolLocations)[number],
  )
    ? (firstSearchValue(query.location) as (typeof talentPoolLocations)[number])
    : "";
  const requestedSource = firstSearchValue(query.source);
  const sourceFilter = TALENT_POOL_SOURCES.includes(
    requestedSource as (typeof TALENT_POOL_SOURCES)[number],
  )
    ? (requestedSource as (typeof TALENT_POOL_SOURCES)[number])
    : "";
  const parsedPage = Number.parseInt(firstSearchValue(query.page), 10);
  const requestedPage = Number.isSafeInteger(parsedPage) && parsedPage > 0
    ? Math.min(parsedPage, 100_000)
    : 1;

  const supabase = await createSupabaseServerClient();
  let entriesQuery = supabase
    .from("talent_pool_entries")
    .select("id, full_name, email, phone, headline, location, skills, summary, source, is_searchable, consent_confirmed_at, created_at", {
      count: "exact",
    })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (search) {
    // Restrict search syntax before building a PostgREST OR expression so
    // user-entered filter grammar cannot alter the query.
    const pattern = `%${search}%`;
    entriesQuery = entriesQuery.or(
      [
        `full_name.ilike.${pattern}`,
        `email.ilike.${pattern}`,
        `headline.ilike.${pattern}`,
        `location.ilike.${pattern}`,
        `summary.ilike.${pattern}`,
      ].join(","),
    );
  }
  if (locationFilter) entriesQuery = entriesQuery.eq("location", locationFilter);
  if (sourceFilter) entriesQuery = entriesQuery.eq("source", sourceFilter);

  const [importedResult, memberResult, entriesResult] = await Promise.all([
    supabase
      .from("talent_pool_entries")
      .select("id", { head: true, count: "exact" }),
    supabase
      .from("candidate_profiles")
      .select("user_id", { head: true, count: "exact" })
      .eq("visibility", "public"),
    entriesQuery.range(
      (requestedPage - 1) * TALENT_POOL_PAGE_SIZE,
      requestedPage * TALENT_POOL_PAGE_SIZE - 1,
    ),
  ]);

  if (
    importedResult.error ||
    memberResult.error ||
    entriesResult.error ||
    importedResult.count === null ||
    memberResult.count === null ||
    entriesResult.count === null
  ) {
    // A failed query is not an empty candidate pool. Stop the page so the
    // localized retry boundary is shown instead of misleading zero counts.
    console.error("Admin talent-pool data could not be loaded.", {
      importedCode: importedResult.error?.code,
      memberCode: memberResult.error?.code,
      entriesCode: entriesResult.error?.code,
      missingCounts: {
        imported: importedResult.count === null,
        members: memberResult.count === null,
        filteredEntries: entriesResult.count === null,
      },
    });
    throw new Error("Talent-pool counts and records could not be loaded.", {
      cause: importedResult.error ?? memberResult.error ?? entriesResult.error ?? undefined,
    });
  }

  const importedCandidates = importedResult.count;
  const memberCandidates = memberResult.count;
  const totalCandidates = importedCandidates + memberCandidates;
  const filteredEntryCount = entriesResult.count;
  const pageCount = Math.max(1, Math.ceil(filteredEntryCount / TALENT_POOL_PAGE_SIZE));
  if (requestedPage > pageCount) {
    const corrected = new URLSearchParams();
    if (search) corrected.set("q", search);
    if (locationFilter) corrected.set("location", locationFilter);
    if (sourceFilter) corrected.set("source", sourceFilter);
    corrected.set("page", String(pageCount));
    redirect(`/${locale}/admin/talent-pool?${corrected.toString()}`);
  }
  const entries = (entriesResult.data ?? []) as Array<{
    id: string;
    full_name: string;
    email: string;
    phone: string | null;
    headline: string | null;
    location: string | null;
    skills: string[];
    summary: string | null;
    source: "bulk_import" | "directory" | "partner";
    is_searchable: boolean;
    consent_confirmed_at: string | null;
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
        search={search}
        locationFilter={locationFilter}
        sourceFilter={sourceFilter}
        currentPage={requestedPage}
        pageCount={pageCount}
        filteredEntryCount={filteredEntryCount}
      />
    </main>
  );
}
