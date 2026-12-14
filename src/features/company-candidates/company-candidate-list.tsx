import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { ArrowLeft, BriefcaseBusiness, ExternalLink, MapPin, Search, Sparkles } from "lucide-react";
import {
  type EmployerTalentPoolPage,
  type EmployerTalentPoolPreviewItem,
  type EmployerTalentPoolProfileItem,
} from "@/server/dal/talent-pool";
import { talentPoolLocations } from "@/features/talent-pool/schemas";
import { CandidateContactReveal } from "./candidate-contact-reveal";

function objectValue(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function textValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function dateRange(item: Record<string, unknown>): string | null {
  const start = textValue(item.startDate);
  const end = textValue(item.endDate);
  if (!start && !end) return null;
  return [start, end].filter(Boolean).join(" – ");
}

function ExperienceList({
  entries,
  title,
}: {
  entries: EmployerTalentPoolProfileItem["experience"];
  title: string;
}) {
  const valid = entries
    .map(objectValue)
    .filter((entry): entry is Record<string, unknown> => Boolean(entry));
  if (!valid.length) return null;

  return (
    <details className="company-candidate-detail-section">
      <summary>{title}</summary>
      <ul>
        {valid.map((entry, index) => {
          const primary = textValue(entry.role) ??
            textValue(entry.institution) ??
            textValue(entry.name);
          const secondary = textValue(entry.organization) ??
            textValue(entry.qualification) ??
            textValue(entry.issuer) ??
            textValue(entry.proficiency);
          const details = textValue(entry.description) ?? textValue(entry.field);
          const place = textValue(entry.location);
          const dates = dateRange(entry);
          return (
            <li key={index}>
              {primary ? <strong>{primary}</strong> : null}
              {secondary ? <span>{secondary}</span> : null}
              {place ? <span>{place}</span> : null}
              {dates ? <small>{dates}</small> : null}
              {details ? <p>{details}</p> : null}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

export function CompanyCandidateList({
  companyId,
  page,
  filters,
}: {
  companyId: string;
  page: EmployerTalentPoolPage;
  filters: {
    search: string;
    location: string;
    skill: string;
    language: string;
    education: string;
    license: string;
  };
}) {
  const copy = useTranslations("CompanyCandidates");
  const previews = page.items as EmployerTalentPoolPreviewItem[];
  const profiles = page.items as EmployerTalentPoolProfileItem[];

  return (
    <section className="company-talent-pool">
      <header className="company-talent-pool-heading">
        <div>
          <p className="eyebrow">{copy("eyebrow")}</p>
          <h1>{copy("title")}</h1>
          <p>{copy("description")}</p>
        </div>
        <Link className="button button-outline" href={{ pathname: "/company/dashboard", query: { company: companyId } }}>
          <ArrowLeft size={16} aria-hidden="true" />
          {copy("backToDashboard")}
        </Link>
      </header>

      <form method="get" className="company-candidate-filters">
        <input type="hidden" name="company" value={companyId} />
        <label className="company-candidate-filter-search">
          <span>{copy("searchPlaceholder")}</span>
          <input
            type="search"
            name="q"
            defaultValue={filters.search}
            maxLength={80}
            placeholder={copy("searchPlaceholder")}
          />
        </label>
        <label>
          <span>{copy("districtFilter")}</span>
          <select name="location" defaultValue={filters.location}>
            <option value="">{copy("allDistricts")}</option>
            {talentPoolLocations.map((location) => (
              <option value={location} key={location}>{location}</option>
            ))}
          </select>
        </label>
        <details className="company-candidate-advanced-filters">
          <summary><Sparkles size={15} aria-hidden="true" />{copy("advancedFilters")}</summary>
          <div className="company-candidate-advanced-grid">
            <label>
              <span>{copy("skillsFilter")}</span>
              <input name="skill" defaultValue={filters.skill} maxLength={80} placeholder={copy("skillPlaceholder")} />
            </label>
            <label>
              <span>{copy("languagesFilter")}</span>
              <input name="language" defaultValue={filters.language} maxLength={80} placeholder={copy("languagePlaceholder")} />
            </label>
            <label>
              <span>{copy("educationFilter")}</span>
              <input name="education" defaultValue={filters.education} maxLength={100} placeholder={copy("educationPlaceholder")} />
            </label>
            <label>
              <span>{copy("licensesFilter")}</span>
              <input name="license" defaultValue={filters.license} maxLength={100} placeholder={copy("licensePlaceholder")} />
            </label>
          </div>
        </details>
        <div className="company-candidate-filter-actions">
          <button type="submit" className="button button-dark">
            <Search size={16} aria-hidden="true" />{copy("searchButton")}
          </button>
          <Link className="button button-outline" href={{ pathname: "/company/talent-pool", query: { company: companyId } }}>
            {copy("clearFilters")}
          </Link>
        </div>
      </form>

      {!page.fullAccess ? (
        <section className="company-talent-pool-paywall" aria-labelledby="talent-pool-preview-title">
          <div className="company-talent-pool-paywall-icon"><BriefcaseBusiness size={22} aria-hidden="true" /></div>
          <div>
            <h2 id="talent-pool-preview-title">{copy("maskedPreviewTitle")}</h2>
            <p>{copy("maskedPreviewDescription")}</p>
            <p>{copy("packageRequired")}</p>
            <Link className="button button-dark" href="/packages">{copy("packageLink")}</Link>
          </div>
        </section>
      ) : (
        <header className="company-talent-pool-results-heading">
          <p>{copy("fullAccessTitle")}</p>
          <span>{copy("pageSummary", { count: page.totalCount })}</span>
        </header>
      )}

      {!page.fullAccess ? (
        <section className="company-talent-pool-preview-list" aria-label={copy("maskedPreviewTitle")}>
          {previews.length ? previews.map((candidate) => (
            <article key={candidate.maskedLabel} className="company-candidate-card company-candidate-card--masked">
              <span className="company-candidate-mask">{candidate.maskedLabel}</span>
              <h2>{candidate.headline ?? copy("eyebrow")}</h2>
              <p>{candidate.location ? <><MapPin size={14} aria-hidden="true" />{candidate.location}</> : null}</p>
              <span>{candidate.skillCount} · {copy("skills")}</span>
            </article>
          )) : <p role="status">{copy("noResults")}</p>}
        </section>
      ) : (
        <>
          <p className="company-talent-pool-data-note">{copy("fullAccessDescription")}</p>
          <section className="company-talent-pool-results">
            {profiles.length ? profiles.map((candidate) => (
              <article key={candidate.candidateType + ":" + candidate.id} className="company-candidate-card">
                <header className="company-candidate-card-header">
                  <div>
                    <h2>{candidate.fullName}</h2>
                    {candidate.headline ? <p className="company-candidate-headline">{candidate.headline}</p> : null}
                    {candidate.location ? <p className="company-candidate-location"><MapPin size={14} aria-hidden="true" />{candidate.location}</p> : null}
                  </div>
                </header>
                {candidate.summary ? <p className="company-candidate-summary">{candidate.summary}</p> : null}
                {candidate.skills.length ? (
                  <section className="company-candidate-skills" aria-label={copy("skills")}>
                    <h3>{copy("skills")}</h3>
                    <ul>{candidate.skills.map((skill) => <li key={skill}>{skill}</li>)}</ul>
                  </section>
                ) : null}
                <div className="company-candidate-details-grid">
                  <ExperienceList entries={candidate.experience} title={copy("experience")} />
                  <ExperienceList entries={candidate.education} title={copy("education")} />
                  <ExperienceList entries={candidate.languages} title={copy("languages")} />
                  <ExperienceList entries={candidate.certifications} title={copy("certifications")} />
                </div>
                {candidate.jobTypePreference.length || candidate.workplaceModePreference.length || candidate.availability ? (
                  <section className="company-candidate-preferences">
                    <h3>{copy("jobPreferences")}</h3>
                    {candidate.jobTypePreference.length ? <p>{copy("jobTypePreference")}: {candidate.jobTypePreference.join(", ")}</p> : null}
                    {candidate.workplaceModePreference.length ? <p>{copy("workplaceModePreference")}: {candidate.workplaceModePreference.join(", ")}</p> : null}
                    {candidate.availability ? <p>{copy("availability")}: {candidate.availability}</p> : null}
                  </section>
                ) : null}
                {candidate.links.length ? (
                  <section className="company-candidate-links" aria-label={copy("links")}>
                    {candidate.links.map((rawLink, index) => {
                      const link = objectValue(rawLink);
                      const label = link ? textValue(link.label) : null;
                      const rawUrl = link ? textValue(link.url) : null;
                      if (!rawUrl) return null;
                      try {
                        const parsedUrl = new URL(rawUrl);
                        if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") return null;
                        return (
                          <a
                            key={index}
                            href={parsedUrl.toString()}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {label ?? parsedUrl.hostname}
                            <ExternalLink size={13} aria-hidden="true" />
                          </a>
                        );
                      } catch {
                        return null;
                      }
                    })}
                  </section>
                ) : null}
                <CandidateContactReveal
                  companyId={companyId}
                  candidateId={candidate.id}
                  candidateType={candidate.candidateType}
                />
              </article>
            )) : <p className="company-talent-pool-empty" role="status">{copy("noResults")}</p>}
          </section>
          <nav className="company-talent-pool-pagination" aria-label={copy("pagination")}>
            <span>{copy("pageInfo", { current: page.page, total: Math.max(1, Math.ceil(page.totalCount / page.pageSize)) })}</span>
            <div>
              {page.page > 1 ? (
                <Link
                  className="button button-outline"
                  href={{
                    pathname: "/company/talent-pool",
                    query: {
                      company: companyId,
                      q: filters.search || undefined,
                      location: filters.location || undefined,
                      skill: filters.skill || undefined,
                      language: filters.language || undefined,
                      education: filters.education || undefined,
                      license: filters.license || undefined,
                      page: page.page - 1,
                    },
                  }}
                >{copy("previous")}</Link>
              ) : null}
              {page.page < Math.max(1, Math.ceil(page.totalCount / page.pageSize)) ? (
                <Link
                  className="button button-outline"
                  href={{
                    pathname: "/company/talent-pool",
                    query: {
                      company: companyId,
                      q: filters.search || undefined,
                      location: filters.location || undefined,
                      skill: filters.skill || undefined,
                      language: filters.language || undefined,
                      education: filters.education || undefined,
                      license: filters.license || undefined,
                      page: page.page + 1,
                    },
                  }}
                >{copy("next")}</Link>
              ) : null}
            </div>
          </nav>
        </>
      )}
    </section>
  );
}
