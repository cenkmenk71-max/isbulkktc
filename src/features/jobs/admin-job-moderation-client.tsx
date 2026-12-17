"use client";

import { useActionState, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, ChevronDown, Plus, Trash2, X } from "lucide-react";
import { AiPreCheckButton } from "@/features/admin/ai-pre-check-button";
import { adminBulkCreateJobs, bulkDeletePendingJobs, bulkReviewJobs } from "@/features/jobs/actions";
import { JobReviewForm } from "@/features/jobs/job-management-forms";
import { cleanPublicJobText, splitPublicJobCopySections } from "@/features/jobs/presentation";
import { northernCyprusDistricts } from "@/features/locations/northern-cyprus-districts";
import type { AdminJobBulkActionState } from "@/features/jobs/schemas";
import type { Database } from "@/types/database";

type JobRow = Database["public"]["Tables"]["jobs"]["Row"];
type CompanyOption = { id: string; name: string };
type DraftRow = {
  rowKey: number;
  companyId: string;
  title: string;
  summary: string;
  description: string;
  requirements: string;
  responsibilities: string;
  jobType: "full_time" | "part_time" | "contract" | "temporary" | "internship" | "freelance";
  workplaceMode: "on_site" | "hybrid" | "remote";
  district: string;
  applicationContactEmail: string;
};

type Props = {
  jobs: JobRow[];
  companies: CompanyOption[];
  companyNames: Record<string, string>;
  creatorNames: Record<string, string>;
  companyVerificationStatuses: Record<string, string>;
};

const initialActionState: AdminJobBulkActionState = { status: "idle", message: "idle" };
const jobTypes = ["full_time", "part_time", "contract", "temporary", "internship", "freelance"] as const;
const workplaceModes = ["on_site", "hybrid", "remote"] as const;

function emptyDraft(rowKey: number, companyId: string): DraftRow {
  return {
    rowKey, companyId, title: "", summary: "", description: "",
    requirements: "", responsibilities: "", jobType: "full_time",
    workplaceMode: "on_site", district: "",
    applicationContactEmail: "",
  };
}

function uniqueLines(lines: string[]): string[] {
  return lines.filter((line, index) =>
    lines.findIndex((candidate) =>
      candidate.replace(/\s+/g, " ").trim().replace(/[.!?…]+$/, "").toLocaleLowerCase("tr") ===
      line.replace(/\s+/g, " ").trim().replace(/[.!?…]+$/, "").toLocaleLowerCase("tr")
    ) === index
  );
}

function ActionFeedback({ state }: { state: AdminJobBulkActionState }) {
  const copy = useTranslations("JobManagement.admin");
  if (state.status === "idle") return null;
  return (
    <p className="admin-job-review-feedback" data-status={state.status}
      role={state.status === "error" ? "alert" : "status"} aria-live="polite">
      {copy(state.message)}
      {typeof state.count === "number" ? <strong> {state.count}</strong> : null}
    </p>
  );
}

export function AdminJobModerationClient({
  jobs, companies, companyNames, creatorNames, companyVerificationStatuses,
}: Props) {
  const copy = useTranslations("JobManagement.admin");
  const listingCopy = useTranslations("JobManagement.employer");
  const companyCopy = useTranslations("CompanyManagement");
  const locale = useLocale();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [draftRows, setDraftRows] = useState<DraftRow[]>([emptyDraft(1, companies[0]?.id ?? "")]);
  const [nextRowKey, setNextRowKey] = useState(2);

  // Keep success-driven UI updates inside the async form actions instead of effects.
  // This avoids an extra cascading render and only clears state after server confirmation.
  const [reviewState, reviewAction, reviewPending] = useActionState(
    async (previousState: AdminJobBulkActionState, formData: FormData) => {
      const result = await bulkReviewJobs(previousState, formData);
      if (result.status === "success") setSelectedIds([]);
      return result;
    },
    initialActionState,
  );
  const [deleteState, deleteAction, deletePending] = useActionState(
    async (previousState: AdminJobBulkActionState, formData: FormData) => {
      const result = await bulkDeletePendingJobs(previousState, formData);
      if (result.status === "success") setSelectedIds([]);
      return result;
    },
    initialActionState,
  );
  const [createState, createAction, createPending] = useActionState(
    async (previousState: AdminJobBulkActionState, formData: FormData) => {
      const result = await adminBulkCreateJobs(previousState, formData);
      if (result.status === "success") {
        setDraftRows([emptyDraft(1, companies[0]?.id ?? "")]);
        setNextRowKey(2);
      }
      return result;
    },
    initialActionState,
  );
  const allSelected = jobs.length > 0 && jobs.every((job) => selectedIds.includes(job.id));
  const dateFormatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });

  function toggleSelected(jobId: string) {
    setSelectedIds((current) =>
      current.includes(jobId) ? current.filter((id) => id !== jobId) : [...current, jobId]
    );
  }

  function updateDraft<K extends keyof Omit<DraftRow, "rowKey">>(
    rowKey: number, key: K, value: DraftRow[K],
  ) {
    setDraftRows((current) =>
      current.map((row) => row.rowKey === rowKey ? { ...row, [key]: value } : row)
    );
  }

  return (
    <section className="admin-job-moderation-workspace" aria-label={copy("bulkTools")}>
      <section className="admin-job-review-bulk-toolbar" aria-labelledby="admin-bulk-tools-title">
        <div className="admin-job-review-bulk-heading">
          <div>
            <p className="eyebrow">{copy("bulkToolsEyebrow")}</p>
            <h2 id="admin-bulk-tools-title">{copy("bulkTools")}</h2>
            <p>{copy("bulkToolsDescription")}</p>
          </div>
          <div className="admin-job-review-selection-count" aria-live="polite">
            <strong>{selectedIds.length}</strong>
            <span>{copy("selectedCount")}</span>
          </div>
        </div>

        <div className="admin-job-review-selection-row">
          <label className="admin-job-review-select-all">
            <input checked={allSelected} disabled={jobs.length === 0}
              onChange={(event) => setSelectedIds(event.target.checked ? jobs.map((job) => job.id) : [])}
              type="checkbox" />
            <span>{allSelected ? copy("clearSelection") : copy("selectAll")}</span>
          </label>
          {selectedIds.length > 0 ? (
            <button className="admin-job-review-text-button" onClick={() => setSelectedIds([])} type="button">
              <X size={15} aria-hidden="true" /> {copy("clearSelection")}
            </button>
          ) : null}
        </div>

        <div className="admin-job-review-bulk-grid">
          <form action={reviewAction} className="admin-job-review-bulk-review-form">
            {selectedIds.map((id) => <input key={id} name="jobIds" type="hidden" value={id} />)}
            <label>
              <span>{copy("bulkNoteLabel")}</span>
              <textarea maxLength={1000} name="reviewNote"
                placeholder={copy("bulkNotePlaceholder")} rows={2} />
            </label>
            <div className="admin-job-review-bulk-actions">
              <button className="button button-dark"
                disabled={selectedIds.length === 0 || reviewPending}
                name="decision" type="submit" value="approved">
                <Check size={16} aria-hidden="true" />
                {reviewPending ? copy("reviewing") : copy("approveSelected")}
              </button>
              <button className="button button-outline"
                disabled={selectedIds.length === 0 || reviewPending}
                name="decision" type="submit" value="rejected">
                {copy("rejectSelected")}
              </button>
            </div>
            <ActionFeedback state={reviewState} />
          </form>

          <form action={deleteAction} className="admin-job-review-bulk-delete-form"
            onSubmit={(event) => {
              if (!window.confirm(copy("bulkDeleteConfirm"))) event.preventDefault();
            }}>
            {selectedIds.map((id) => <input key={id} name="jobIds" type="hidden" value={id} />)}
            <div>
              <strong>{copy("deleteSelectedTitle")}</strong>
              <p>{copy("deleteSelectedDescription")}</p>
            </div>
            <button className="admin-job-review-danger-button"
              disabled={selectedIds.length === 0 || deletePending} type="submit">
              <Trash2 size={16} aria-hidden="true" />
              {deletePending ? copy("deleting") : copy("deleteSelected")}
            </button>
            <ActionFeedback state={deleteState} />
          </form>
        </div>
      </section>

      <details className="admin-job-review-create-panel">
        <summary>
          <span className="admin-job-review-create-summary-icon"><Plus size={18} aria-hidden="true" /></span>
          <span>
            <strong>{copy("addManyTitle")}</strong>
            <small>{copy("addManyDescription")}</small>
          </span>
          <ChevronDown className="admin-job-review-create-chevron" size={18} aria-hidden="true" />
        </summary>
        <form action={createAction} className="admin-job-review-create-form">
          <input name="jobsJson" type="hidden"
            value={JSON.stringify(draftRows.map(({ rowKey: _rowKey, ...row }) => ({
              ...row, district: row.district || null,
            })))} />
          {companies.length === 0 ? (
            <p className="admin-job-review-empty" role="status">{copy("noCompanies")}</p>
          ) : (
            <>
              <div className="admin-job-review-create-list">
                {draftRows.map((row, index) => (
                  <fieldset className="admin-job-review-create-row" key={row.rowKey}>
                    <legend>
                      <span>{copy("listingNumber")} {index + 1}</span>
                      {draftRows.length > 1 ? (
                        <button aria-label={copy("removeJobRow") + " " + (index + 1)}
                          className="admin-job-review-icon-button"
                          onClick={() => setDraftRows((current) => current.filter((item) => item.rowKey !== row.rowKey))}
                          type="button">
                          <X size={16} aria-hidden="true" />
                        </button>
                      ) : null}
                    </legend>
                    <div className="admin-job-review-create-fields">
                      <label>
                        <span>{copy("companyField")}</span>
                        <select onChange={(event) => updateDraft(row.rowKey, "companyId", event.target.value)}
                          required value={row.companyId}>
                          <option value="">{copy("chooseCompany")}</option>
                          {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
                        </select>
                      </label>
                      <label>
                        <span>{listingCopy("jobTitle")}</span>
                        <input maxLength={140} minLength={5}
                          onChange={(event) => updateDraft(row.rowKey, "title", event.target.value)}
                          required value={row.title} />
                      </label>
                      <label className="admin-job-review-create-wide">
                        <span>{listingCopy("summary")}</span>
                        <textarea maxLength={500} minLength={20}
                          onChange={(event) => updateDraft(row.rowKey, "summary", event.target.value)}
                          required rows={2} value={row.summary} />
                      </label>
                      <label className="admin-job-review-create-wide">
                        <span>{listingCopy("descriptionLabel")}</span>
                        <textarea maxLength={20000} minLength={50}
                          onChange={(event) => updateDraft(row.rowKey, "description", event.target.value)}
                          required rows={4} value={row.description} />
                      </label>
                      <label>
                        <span>{listingCopy("jobType")}</span>
                        <select onChange={(event) => updateDraft(row.rowKey, "jobType", event.target.value as DraftRow["jobType"])}
                          value={row.jobType}>
                          {jobTypes.map((jobType) => <option key={jobType} value={jobType}>{listingCopy(jobType)}</option>)}
                        </select>
                      </label>
                      <label>
                        <span>{listingCopy("workplaceMode")}</span>
                        <select onChange={(event) => updateDraft(row.rowKey, "workplaceMode", event.target.value as DraftRow["workplaceMode"])}
                          value={row.workplaceMode}>
                          {workplaceModes.map((mode) => <option key={mode} value={mode}>{listingCopy(mode)}</option>)}
                        </select>
                      </label>
                      <label>
                        <span>{listingCopy("district")}</span>
                        <select onChange={(event) => updateDraft(row.rowKey, "district", event.target.value)}
                          value={row.district}>
                          <option value="">{listingCopy("selectDistrict")}</option>
                          {northernCyprusDistricts.map(({ value, key }) => (
                            <option key={value} value={value}>{companyCopy(`districts.${key}`)}</option>
                          ))}
                        </select>
                      </label>
                      <label className="admin-job-review-create-wide">
                        <span>{copy("applicationEmailField")}</span>
                        <input
                          autoComplete="off"
                          inputMode="email"
                          maxLength={254}
                          onChange={(event) =>
                            updateDraft(row.rowKey, "applicationContactEmail", event.target.value)
                          }
                          placeholder={copy("applicationEmailPlaceholder")}
                          required
                          type="email"
                          value={row.applicationContactEmail}
                        />
                        <small>{copy("applicationEmailHint")}</small>
                      </label>
                      <label>
                        <span>{listingCopy("requirements")}</span>
                        <textarea maxLength={10000}
                          onChange={(event) => updateDraft(row.rowKey, "requirements", event.target.value)}
                          rows={2} value={row.requirements} />
                      </label>
                      <label className="admin-job-review-create-wide">
                        <span>{listingCopy("responsibilities")}</span>
                        <textarea maxLength={10000}
                          onChange={(event) => updateDraft(row.rowKey, "responsibilities", event.target.value)}
                          rows={2} value={row.responsibilities} />
                      </label>
                    </div>
                  </fieldset>
                ))}
              </div>
              <div className="admin-job-review-create-footer">
                <button className="button button-outline" disabled={draftRows.length >= 25}
                  onClick={() => {
                    setDraftRows((current) => [...current, emptyDraft(nextRowKey, companies[0]?.id ?? "")]);
                    setNextRowKey((current) => current + 1);
                  }} type="button">
                  <Plus size={16} aria-hidden="true" /> {copy("addAnotherJob")}
                </button>
                <button className="button button-dark" disabled={createPending || companies.length === 0} type="submit">
                  {createPending ? copy("creatingJobs") : copy("createJobs")}
                  <span aria-hidden="true">· {draftRows.length}/25</span>
                </button>
              </div>
              <p className="admin-job-review-create-notice">{copy("createPendingNotice")}</p>
              <ActionFeedback state={createState} />
            </>
          )}
        </form>
      </details>

      {jobs.length === 0 ? (
        <p className="admin-job-review-empty" role="status">{copy("noPending")}</p>
      ) : (
        <ol className="admin-job-review-list">
          {jobs.map((job) => {
            const summary = cleanPublicJobText(job.summary);
            const copySections = splitPublicJobCopySections(job.description);
            const responsibilities = uniqueLines([
              ...copySections.responsibilities,
              ...(cleanPublicJobText(job.responsibilities)?.split(/\n+|\s*•\s*/) ?? []),
            ]);
            const requirements = uniqueLines([
              ...copySections.requirements,
              ...(cleanPublicJobText(job.requirements)?.split(/\n+|\s*•\s*/) ?? []),
            ]);
            const isSelected = selectedIds.includes(job.id);
            const verification = companyVerificationStatuses[job.id] ?? "unknown";
            return (
              <li key={job.id}>
                <article className="admin-job-review-card" data-selected={isSelected}>
                  <header className="admin-job-review-card-heading">
                    <label className="admin-job-review-card-select">
                      <input aria-label={copy("selectJob") + " " + job.title}
                        checked={isSelected} onChange={() => toggleSelected(job.id)} type="checkbox" />
                      <span>{copy("selectJob")}</span>
                    </label>
                    <div className="admin-job-review-card-main">
                      <p className="admin-job-review-company">{companyNames[job.company_id] ?? job.company_id}</p>
                      <h2>{job.title}</h2>
                      <p className="admin-job-review-slug">{job.slug}</p>
                    </div>
                    <div className="admin-job-review-card-date">
                      <span className="admin-job-review-status" data-status="pending_review">{copy("pendingStatus")}</span>
                      <time dateTime={job.created_at}>{dateFormatter.format(new Date(job.created_at))}</time>
                    </div>
                  </header>
                  {summary ? <p className="admin-job-review-summary">{summary}</p> : null}
                  <dl className="admin-job-review-details">
                    <div><dt>{copy("createdAt")}</dt><dd>{dateFormatter.format(new Date(job.created_at))}</dd></div>
                    <div><dt>{copy("creatorLabel")}</dt><dd>{job.created_by ? creatorNames[job.id] ?? copy("unknownCreator") : copy("unknownCreator")}</dd></div>
                    <div>
                      <dt>{copy("companyVerification")}</dt>
                      <dd className="admin-job-review-verification" data-status={verification}>
                        {verification === "verified" ? copy("verified")
                          : verification === "pending" ? copy("verificationPending")
                            : verification === "rejected" ? copy("verificationRejected")
                              : verification === "suspended" ? copy("verificationSuspended")
                                : copy("verificationUnknown")}
                      </dd>
                    </div>
                    <div><dt>{copy("sourceLabel")}</dt><dd>{job.created_by ? copy("employerAccount") : copy("unknownSource")}</dd></div>
                  </dl>
                  <details className="admin-job-review-full-details">
                    <summary>{copy("viewDetails")}</summary>
                    <dl className="admin-job-review-details">
                      <div><dt>{listingCopy("jobType")}</dt><dd>{listingCopy(job.job_type as typeof jobTypes[number])}</dd></div>
                      <div><dt>{listingCopy("workplaceMode")}</dt><dd>{listingCopy(job.workplace_mode as typeof workplaceModes[number])}</dd></div>
                      <div><dt>{listingCopy("district")}</dt><dd>{job.district ?? "—"}</dd></div>
                    </dl>
                    <h3>{listingCopy("descriptionLabel")}</h3>
                    {copySections.description ? <p>{copySections.description}</p> : null}
                    {responsibilities.length > 0 ? <><h3>{listingCopy("responsibilities")}</h3><ul>{responsibilities.map((line, index) => <li key={index}>{line}</li>)}</ul></> : null}
                    {requirements.length > 0 ? <><h3>{listingCopy("requirements")}</h3><ul>{requirements.map((line, index) => <li key={index}>{line}</li>)}</ul></> : null}
                  </details>
                  {job.moderation_note ? (
                    <aside className="admin-job-review-moderation-note" aria-label={copy("moderationNoteTitle")}>
                      <h3>{copy("moderationNoteTitle")}</h3><p>{job.moderation_note}</p>
                    </aside>
                  ) : null}
                  <div className="admin-job-review-card-actions">
                    <JobReviewForm jobId={job.id} />
                    <AiPreCheckButton type="job" data={{
                      id: job.id, title: job.title, slug: job.slug, summary: summary ?? "",
                      description: copySections.description ?? "", requirements: requirements.join("\n"),
                      responsibilities: responsibilities.join("\n"), job_type: job.job_type,
                      workplace_mode: job.workplace_mode, district: job.district, company_id: job.company_id,
                    }} />
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
