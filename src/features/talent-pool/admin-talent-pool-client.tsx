"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { talentPoolLocations } from "./schemas";
import { importTalentPool } from "./import-talent-pool";
import {
  aiConvertTalentPool,
  aiImportConvertedTalentPool,
  deleteTalentPoolEntry,
} from "./ai-convert-talent-pool";
import {
  FileText,
  Plus,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Bot,
  Sparkles,
} from "lucide-react";

const TALENT_POOL_TEMPLATE = [
  {
    full_name: "Ayşe Demir",
    email: "ayse.demir@example.com",
    phone: "+90 539 111 22 33",
    headline: "Yazılım Mühendisi",
    location: "Lefkoşa",
    summary: "React ve TypeScript ile web uygulamaları geliştiren full-stack yazılım mühendisi.",
    skills: ["React", "TypeScript", "Node.js", "PostgreSQL"],
    experience: [],
    education: [],
    languages: [],
    certifications: [],
    links: [],
    source: "bulk_import",
    is_searchable: false,
  },
];

const initialState: Awaited<ReturnType<typeof importTalentPool>> = {
  status: "idle",
  message: "idle",
};

const initialAiState: Awaited<ReturnType<typeof aiConvertTalentPool>> = {
  status: "idle",
  message: "idle",
};

const initialImportState: Awaited<ReturnType<typeof aiImportConvertedTalentPool>> = {
  status: "idle",
  message: "idle",
};

type TalentPoolEntry = {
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
};

export function AdminTalentPoolClient({
  _locale,
  totalCandidates,
  importedCandidates,
  memberCandidates,
  entries,
  search,
  locationFilter,
  sourceFilter,
  currentPage,
  pageCount,
  filteredEntryCount,
}: {
  _locale: string;
  totalCandidates: number;
  importedCandidates: number;
  memberCandidates: number;
  entries: TalentPoolEntry[];
  search: string;
  locationFilter: string;
  sourceFilter: string;
  currentPage: number;
  pageCount: number;
  filteredEntryCount: number;
}) {
  const t = useTranslations("TalentPool");
  const [jsonInput, setJsonInput] = useState("");
  const [state, formAction, isImporting] = useActionState(importTalentPool, initialState);

  // AI conversion
  const [rawText, setRawText] = useState("");
  const [aiState, aiAction, isConverting] = useActionState(aiConvertTalentPool, initialAiState);
  const [convertedJson, setConvertedJson] = useState<string | null>(null);
  const currentConvertedJson = convertedJson ?? aiState.json ?? "";
  const [importState, importAction, isImportingConverted] = useActionState(
    aiImportConvertedTalentPool,
    initialImportState,
  );

  // Delete
  const [deleteState, deleteAction, isDeleting] = useActionState(deleteTalentPoolEntry, {
    status: "idle",
    message: "idle",
  });

  function handleFillTemplate() {
    setJsonInput(JSON.stringify(TALENT_POOL_TEMPLATE, null, 2));
  }

  const entrySkills = (entry: TalentPoolEntry) =>
    (entry.skills ?? []).slice(0, 5).join(", ") + ((entry.skills?.length ?? 0) > 5 ? "…" : "");

  const dateFormatter = new Intl.DateTimeFormat(_locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <section className="admin-talent-pool">
      <header className="admin-talent-pool-header">
        <div className="admin-talent-pool-stats">
          <div className="admin-stat-card">
            <span className="admin-stat-label">{t("totalCandidates")}</span>
            <span className="admin-stat-value">{totalCandidates ?? 0}</span>
          </div>
          <div className="admin-stat-card">
            <span className="admin-stat-label">{t("importedCandidates")}</span>
            <span className="admin-stat-value">{importedCandidates ?? 0}</span>
          </div>
          <div className="admin-stat-card">
            <span className="admin-stat-label">{t("memberCandidates")}</span>
            <span className="admin-stat-value">{memberCandidates ?? 0}</span>
          </div>
        </div>
        <h1>{t("adminTitle")}</h1>
        <p>{t("adminDescription")}</p>
      </header>

      {/* AI Conversion Section */}
      <section className="admin-talent-pool-ai">
        <div className="admin-ai-header">
          <Bot size={20} aria-hidden="true" />
          <div>
            <h2>{t("aiConvertTitle")}</h2>
            <p>{t("aiConvertDescription")}</p>
          </div>
          <Sparkles size={20} aria-hidden="true" />
        </div>
        <form action={aiAction} className="admin-ai-form" onSubmit={() => setConvertedJson(null)}>
          <textarea
            name="rawText"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={t("aiConvertPlaceholder")}
            rows={6}
            className="admin-ai-textarea"
            spellCheck={false}
          />
          <button
            type="submit"
            disabled={isConverting || !rawText.trim()}
            className="button button-dark"
          >
            {isConverting ? <Bot size={16} className="spinning" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
            {isConverting ? t("aiConverting") : t("aiConvertButton")}
          </button>
        </form>

        {aiState.status !== "idle" && (
          <div
            className={`admin-ai-result ${aiState.status}`}
            role="status"
            aria-live="polite"
          >
            {aiState.status === "success" ? (
              <>
                <CheckCircle2 size={20} aria-hidden="true" className="admin-result-icon" />
                <span>{aiState.message}</span>
              </>
            ) : (
              <>
                <AlertCircle size={20} aria-hidden="true" className="admin-result-icon" />
                <span>{aiState.message}</span>
              </>
            )}
          </div>
        )}

        {aiState.status === "success" && aiState.json && (
          <div className="admin-ai-converted">
            <label htmlFor="ai-converted-json">{t("aiConvertedJson")}</label>
            <textarea
              id="ai-converted-json"
              value={currentConvertedJson}
              onChange={(e) => setConvertedJson(e.target.value)}
              rows={8}
              className="admin-ai-json"
              spellCheck={false}
            />
            <form action={importAction} className="admin-ai-import-form">
              <input name="jsonData" type="hidden" value={currentConvertedJson} />
              <label className="talent-pool-consent-check">
                <input type="checkbox" name="consentConfirmed" />
                <span>{t("searchConsentConfirm")}</span>
              </label>
              <p className="admin-talent-pool-fields-note">{t("privateByDefault")}</p>
              <button
                type="submit"
                disabled={isImportingConverted || !currentConvertedJson.trim()}
                className="button button-primary"
              >
                {isImportingConverted ? <LoaderInline /> : <Plus size={16} aria-hidden="true" />}
                {isImportingConverted ? t("aiImporting") : t("aiImportButton")}
              </button>
            </form>
            {importState.status !== "idle" && (
              <p className="admin-ai-import-msg" data-status={importState.status}>
                {importState.message}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Existing JSON Import Section */}
      <section className="admin-talent-pool-import">
        <h2>{t("importTitle")}</h2>
        <p>{t("importDescription")}</p>
        <form action={formAction} className="admin-talent-pool-form">
          <input name="jsonData" type="hidden" value={jsonInput} />
          <div className="admin-talent-pool-actions">
            <button
              type="button"
              onClick={handleFillTemplate}
              disabled={isImporting}
              className="button button-outline"
            >
              <FileText size={16} aria-hidden="true" />
              {t("importTemplateButton")}
            </button>
            <p className="admin-talent-pool-fields-note">{t("fieldsNote")}</p>
          </div>
          <textarea
            value={jsonInput}
            onChange={(event) => setJsonInput(event.target.value)}
            placeholder={t("importPlaceholder")}
            rows={12}
            className="admin-talent-pool-json"
            spellCheck={false}
          />
          <label className="talent-pool-consent-check">
            <input type="checkbox" name="consentConfirmed" />
            <span>{t("searchConsentConfirm")}</span>
          </label>
          <p className="admin-talent-pool-fields-note">{t("privateByDefault")}</p>
          <button
            type="submit"
            disabled={isImporting || !jsonInput.trim()}
            className="button button-dark"
          >
            <Plus size={16} aria-hidden="true" />
            {isImporting ? t("importing") : t("importButton")}
          </button>
        </form>

        {state && state.status !== "idle" && (
          <div
            className={`admin-talent-pool-result ${state.status}`}
            role="status"
            aria-live="polite"
          >
            {state.status === "success" ? (
              <>
                <CheckCircle2 size={20} aria-hidden="true" className="admin-result-icon" />
                <span>{t("importSuccess", { count: state.count ?? 0 })}</span>
              </>
            ) : (
              <>
                <AlertCircle size={20} aria-hidden="true" className="admin-result-icon" />
                <span>{state.message}</span>
              </>
            )}
          </div>
        )}
      </section>

      {/* Searchable and paginated entries */}
      <section className="admin-talent-pool-entries">
        <header className="admin-talent-pool-list-heading">
          <div>
            <h2>{t("entriesTitle")}</h2>
            <p>{t("filteredCount", { count: filteredEntryCount })}</p>
          </div>
          <span className="admin-count">{filteredEntryCount}</span>
        </header>

        <form action="" method="get" className="admin-list-filters">
          <label className="admin-list-search">
            <span>{t("searchLabel")}</span>
            <input
              type="search"
              name="q"
              value={search}
              placeholder={t("searchPlaceholder")}
              maxLength={80}
            />
          </label>
          <label>
            <span>{t("locationFilter")}</span>
            <select name="location" defaultValue={locationFilter}>
              <option value="">{t("allLocations")}</option>
              {talentPoolLocations.map((location) => (
                <option key={location} value={location}>{location}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{t("sourceFilter")}</span>
            <select name="source" defaultValue={sourceFilter}>
              <option value="">{t("allSources")}</option>
              <option value="bulk_import">{t("sourceBulkImport")}</option>
              <option value="directory">{t("sourceDirectory")}</option>
              <option value="partner">{t("sourcePartner")}</option>
            </select>
          </label>
          <div className="admin-list-filter-actions">
            <button type="submit" className="button button-dark">{t("searchButton")}</button>
            <Link href="/admin/talent-pool" className="button button-outline">{t("resetFilters")}</Link>
          </div>
        </form>

        {entries.length === 0 ? (
          <section className="company-review-empty" role="status">
            <p>{search || locationFilter || sourceFilter ? t("noMatches") : t("empty")}</p>
          </section>
        ) : (
          <div className="admin-entries-table-wrap">
            <table className="admin-entries-table">
              <thead>
                <tr>
                  <th>{t("candidateName")}</th>
                  <th>{t("candidateEmail")}</th>
                  <th>{t("headline")}</th>
                  <th>{t("location")}</th>
                  <th>{t("skills")}</th>
                  <th>{t("source")}</th>
                  <th>{t("poolVisibility")}</th>
                  <th>{t("addedAt")}</th>
                  <th>{t("actions")}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id} className="admin-entry-row">
                    <td>{entry.full_name}</td>
                    <td>{entry.email}</td>
                    <td>{entry.headline ?? "—"}</td>
                    <td>{entry.location ?? "—"}</td>
                    <td>{entrySkills(entry) || "—"}</td>
                    <td>
                      {t(
                        entry.source === "directory"
                          ? "sourceDirectory"
                          : entry.source === "partner"
                            ? "sourcePartner"
                            : "sourceBulkImport",
                      )}
                    </td>
                    <td>
                      <span
                        className="admin-pool-visibility"
                        data-visible={entry.is_searchable && Boolean(entry.consent_confirmed_at)}
                      >
                        {entry.is_searchable && entry.consent_confirmed_at
                          ? t("visibleToEmployers")
                          : t("private")}
                      </span>
                      {entry.is_searchable && entry.consent_confirmed_at ? (
                        <small className="admin-pool-consent-date">
                          {dateFormatter.format(new Date(entry.consent_confirmed_at))}
                        </small>
                      ) : null}
                    </td>
                    <td>{dateFormatter.format(new Date(entry.created_at))}</td>
                    <td>
                      <form action={deleteAction} className="admin-delete-form">
                        <input name="entryId" type="hidden" value={entry.id} />
                        <button
                          type="submit"
                          disabled={isDeleting}
                          className="button button-ghost button-sm delete-btn"
                          aria-label={t("deleteEntry", { name: entry.full_name })}
                          onClick={(event) => {
                            if (!window.confirm(t("confirmDeleteEntry"))) event.preventDefault();
                          }}
                        >
                          {isDeleting ? (
                            <LoaderInline size={14} />
                          ) : (
                            <Trash2 size={14} aria-hidden="true" />
                          )}
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {deleteState.status !== "idle" && deleteState.status === "success" && (
          <p className="admin-delete-msg success">{t("entryDeleted")}</p>
        )}
        {deleteState.status === "error" && (
          <p className="admin-delete-msg error" role="alert">{deleteState.message}</p>
        )}
        <nav className="admin-list-pagination" aria-label={t("paginationLabel")}>
          <span>{t("pageOf", { current: currentPage, total: pageCount })}</span>
          <div>
            {currentPage > 1 ? (
              <Link
                className="button button-outline"
                href={{
                  pathname: "/admin/talent-pool",
                  query: {
                    q: search || undefined,
                    location: locationFilter || undefined,
                    source: sourceFilter || undefined,
                    page: currentPage - 1,
                  },
                }}
              >
                {t("previousPage")}
              </Link>
            ) : null}
            {currentPage < pageCount ? (
              <Link
                className="button button-outline"
                href={{
                  pathname: "/admin/talent-pool",
                  query: {
                    q: search || undefined,
                    location: locationFilter || undefined,
                    source: sourceFilter || undefined,
                    page: currentPage + 1,
                  },
                }}
              >
                {t("nextPage")}
              </Link>
            ) : null}
          </div>
        </nav>
      </section>
    </section>
  );
}

function LoaderInline({ size = 14 }: { size?: number }) {
  return (
    <svg
      className="spinning"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="3"
        strokeDasharray="62.83"
        strokeDashoffset="25"
      >
        <animate
          attributeName="strokeDashoffset"
          values="25; -12.83"
          dur="1.2s"
          repeatCount="indefinite"
        />
      </circle>
    </svg>
  );
}
