import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { CompanyWorkspaceNav } from "@/components/company/company-workspace-nav";
import { CompanyCandidateList } from "@/features/company-candidates/company-candidate-list";
import {
  getCompanyTalentPoolPage,
  getEmployerTalentPoolWorkspace,
} from "@/server/dal/talent-pool";
import { routing } from "@/i18n/routing";
import { noIndexMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

type EmployerTalentPoolPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    company?: string;
    q?: string;
    location?: string;
    skill?: string;
    language?: string;
    education?: string;
    license?: string;
    page?: string;
  }>;
};

export default async function EmployerTalentPoolPage({
  params,
  searchParams,
}: EmployerTalentPoolPageProps) {
  const [{ locale: requestedLocale }, query] = await Promise.all([
    params,
    searchParams,
  ]);
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  setRequestLocale(locale);

  const { company } = await getEmployerTalentPoolWorkspace(query.company);
  if (query.company && company.id !== query.company) notFound();

  const filters = {
    search: query.q ?? "",
    location: query.location ?? "",
    skill: query.skill ?? "",
    language: query.language ?? "",
    education: query.education ?? "",
    license: query.license ?? "",
    page: Number.parseInt(query.page ?? "1", 10),
  };
  const page = await getCompanyTalentPoolPage(company.id, filters);

  return (
    <main className="company-talent-pool-page page-container">
      <CompanyWorkspaceNav
        companyId={company.id}
        activeSection="talentPool"
        canReviewApplications={true}
      />
      <CompanyCandidateList
        companyId={company.id}
        page={page}
        filters={{
          search: filters.search,
          location: filters.location,
          skill: filters.skill,
          language: filters.language,
          education: filters.education,
          license: filters.license,
        }}
      />
    </main>
  );
}
