"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useState, type SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Edit2, Trash2 } from "lucide-react";
import { Link } from "@/i18n/navigation";
import {
  deleteCandidateResume,
  registerCandidateResume,
  updateCandidateResumeTitle,
  type RegisterCandidateResumeState,
  type ResumeActionState,
} from "@/features/candidates/actions";
import type { ResumeRow } from "@/features/candidates/resume-schemas";

export default function CVManagementClient({
  locale,
  resumes,
}: {
  locale: string;
  resumes: ResumeRow[];
}) {
  const copy = useTranslations("CVManagement");

  return (
    <div className="candidate-cv-management page-container">
      <header className="candidate-cv-heading">
        <p className="eyebrow">
          <span className="eyebrow-rule" />
          {copy("title")}
        </p>
        <div className="candidate-cv-heading-row">
          <div>
            <h1>{copy("title")}</h1>
            <p>{copy("description")}</p>
          </div>
          <div className="candidate-cv-heading-actions">
            <Link className="button button-outline" href="/profile/dashboard">
              <ArrowLeft size={16} aria-hidden="true" />
              {copy("title")}
            </Link>
          </div>
        </div>
      </header>

      <main className="candidate-cv-main">
        <section aria-labelledby="candidate-cv-upload-title" className="candidate-cv-upload-section">
          <header>
            <h2 id="candidate-cv-upload-title">{copy("uploadLabel")}</h2>
            <p>{copy("uploadHint")}</p>
          </header>
          <CVUploadForm
            initialState={{ status: "idle", message: "idle" } as RegisterCandidateResumeState}
            copy={copy}
          />
        </section>

        <section aria-labelledby="candidate-cv-list-title" className="candidate-cv-list-section">
          <header>
            <h2 id="candidate-cv-list-title">{copy("title")}</h2>
          </header>
          {resumes.length === 0 ? (
            <div className="candidate-cv-empty">
              <p>{copy("noCVs")}</p>
              <p>{copy("noCVsDescription")}</p>
            </div>
          ) : (
            <ul className="candidate-cv-list">
              {resumes.map((resume: ResumeRow, index: number) => (
                <li key={resume.id} className="candidate-cv-list-item">
                  <CVListItem
                    resume={resume}
                    _index={index}
                    _total={resumes.length}
                    copy={copy}
                    locale={locale}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}

function CVUploadForm({
  initialState,
  copy,
}: {
  initialState: RegisterCandidateResumeState;
  copy: ReturnType<typeof useTranslations<"CVManagement">>;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(
    registerCandidateResume,
    initialState,
  );

  // The resume list is server-rendered. Refresh its RSC payload after a
  // successful upload so the newly registered CV becomes immediately visible.
  useEffect(() => {
    if (state.status === "success" && state.resumeId) {
      router.refresh();
    }
  }, [router, state.status, state.resumeId]);

  return (
    <form action={formAction} className="candidate-cv-upload-form">
      <input type="file" name="resumeFile" accept=".pdf" required />
      {state.status === "error" && (
        <p className="candidate-cv-error" role="alert">
          {state.message}
        </p>
      )}
      {state.status === "success" && (
        <p className="candidate-cv-success" role="status">
          CV uploaded
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="button button-primary"
      >
        {pending ? copy("uploading") : copy("uploadButton")}
      </button>
    </form>
  );
}

function CVListItem({
  resume,
  _index,
  _total,
  copy,
  locale,
}: {
  resume: ResumeRow;
  _index: number;
  _total: number;
  copy: ReturnType<typeof useTranslations<"CVManagement">>;
  locale: string;
}) {
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState<string>(
    resume.title || resume.original_filename || "",
  );
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const router = useRouter();
  const [state, deleteAction, deletePending] = useActionState(
    deleteCandidateResume,
    { status: "idle", message: "idle" } as ResumeActionState,
  );
  const [updateState, updateAction, updatePending] = useActionState(
    updateCandidateResumeTitle,
    { status: "idle", message: "idle" } as ResumeActionState,
  );

  useEffect(() => {
    if (state.status === "success" || updateState.status === "success") {
      router.refresh();
    }
  }, [router, state.status, updateState.status]);

  const handleDelete = (e: SubmitEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const fd = new FormData();
    fd.set("resumeId", resume.id);
    deleteAction(fd);
  };

  const handleRename = (e: SubmitEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const fd = new FormData();
    fd.set("resumeId", resume.id);
    fd.set("title", editTitle);
    updateAction(fd);
  };

  return (
    <article className="candidate-cv-item">
      <div className="candidate-cv-item-info">
        {editing ? (
          <input
            autoFocus
            defaultValue={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            maxLength={255}
            className="candidate-cv-edit-input"
          />
        ) : (
          <span className="candidate-cv-title">
            {resume.title || resume.original_filename}
          </span>
        )}
        <div className="candidate-cv-item-meta">
          <span>{resume.original_filename ?? "-"}</span>
          <span>·</span>
          <span>
            {((resume.file_size_bytes ?? 0) / 1024 / 1024).toFixed(2)} MB
          </span>
          <span>·</span>
          <span>
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(new Date(resume.created_at ?? ""))}
          </span>
          <span>·</span>
          <span className={`candidate-cv-status candidate-cv-status--${resume.status ?? "unknown"}`}>
            {resume.status === "uploaded"
              ? copy("statusUploaded")
              : resume.status === "processing"
                ? copy("statusProcessing")
                : resume.status === "parsed"
                  ? copy("statusParsed")
                  : resume.status === "failed"
                    ? copy("statusFailed")
                    : copy("status")}
          </span>
        </div>
      </div>
      <div className="candidate-cv-item-actions">
        {editing ? (
          <>
            <button
              type="button"
              onClick={() => {
                setEditTitle(resume.title || resume.original_filename || "");
                setEditing(false);
              }}
              className="button button-outline candidate-cv-btn-cancel"
            >
              {copy("title")}
            </button>
            <form action={updateAction} onSubmit={handleRename} className="candidate-cv-rename-form">
              <button type="submit" disabled={updatePending} className="button button-primary candidate-cv-btn-save">
                {updatePending ? copy("renaming") : copy("renameButton")}
              </button>
              {updateState.status === "error" && (
                <span className="candidate-cv-error">{copy("messages.updateFailed")}</span>
              )}
              {updateState.status === "success" && (
                <span className="candidate-cv-success">{copy("messages.updated")}</span>
              )}
            </form>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="button button-outline candidate-cv-btn-edit"
              title={copy("renameButton")}
            >
              <Edit2 size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setDeleteConfirm(true)}
              className="button button-outline candidate-cv-btn-delete"
              title={copy("deleteButton")}
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          </>
        )}
        {deleteConfirm ? (
          <form action={deleteAction} onSubmit={handleDelete} className="candidate-cv-delete-confirm">
            <p>{copy("deleteButton")}</p>
            <button type="submit" disabled={deletePending || state.status === "success"} className="button button-danger candidate-cv-btn-confirm-delete">
              {deletePending ? copy("deleting") : copy("deleteButton")}
            </button>
            <button type="button" onClick={() => setDeleteConfirm(false)} className="button button-outline candidate-cv-btn-cancel-delete">
              {copy("title")}
            </button>
            {state.status === "error" && (
              <span className="candidate-cv-error">
                {state.message === "inUse"
                  ? copy("messages.inUse")
                  : copy("messages.deleteFailed")}
              </span>
            )}
            {state.status === "success" && (
              <span className="candidate-cv-success">{copy("messages.deleted")}</span>
            )}
          </form>
        ) : null}
      </div>
    </article>
  );
}
