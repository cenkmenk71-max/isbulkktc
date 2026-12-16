import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";

type CompanyWorkspaceNavProps = {
  companyId: string;
  activeSection: "dashboard" | "jobs" | "talentPool" | "billing";
  canReviewApplications: boolean;
};

export function CompanyWorkspaceNav({
  companyId,
  activeSection,
  canReviewApplications,
}: CompanyWorkspaceNavProps) {
  const copy = useTranslations("CompanyManagement");
  const jobCopy = useTranslations("JobManagement.employer");
  const dashboardHref = `/company/dashboard?company=${encodeURIComponent(companyId)}`;
  const isDashboard = activeSection === "dashboard";

  return (
    <nav
      aria-label={copy("workspace.navigation")}
      className="company-workspace-nav"
    >
      {isDashboard ? (
        <>
          <a href="#overview">{copy("workspace.overview")}</a>
          <a href="#company-profile">{copy("workspace.companyProfile")}</a>
          <a href="#directory-listing">{copy("workspace.directoryListing")}</a>
          {canReviewApplications ? (
            <a href="#applications">{copy("applicationsTitle")}</a>
          ) : null}
        </>
      ) : (
        <>
          <Link href={`${dashboardHref}#overview`}>
            {copy("workspace.overview")}
          </Link>
          <Link href={`${dashboardHref}#company-profile`}>
            {copy("workspace.companyProfile")}
          </Link>
          <Link href={`${dashboardHref}#directory-listing`}>
            {copy("workspace.directoryListing")}
          </Link>
          {canReviewApplications ? (
            <Link href={`${dashboardHref}#applications`}>
              {copy("applicationsTitle")}
            </Link>
          ) : null}
        </>
      )}
      <Link
        href={{ pathname: "/company/jobs", query: { company: companyId } }}
        aria-current={activeSection === "jobs" ? "page" : undefined}
      >
        {jobCopy("title")}
      </Link>
      <Link
        href={{ pathname: "/company/billing", query: { company: companyId } }}
        aria-current={activeSection === "billing" ? "page" : undefined}
      >
        {copy("workspace.billing")}
      </Link>
      <Link
        href={{ pathname: "/company/talent-pool", query: { company: companyId } }}
        aria-current={activeSection === "talentPool" ? "page" : undefined}
      >
        {copy("workspace.talentPool")}
      </Link>
    </nav>
  );
}
