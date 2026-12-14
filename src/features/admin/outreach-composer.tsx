"use client";

import { useState, useCallback, useMemo } from "react";
import { useTranslations } from "next-intl";
import { Mail, Plus, Trash2, Eye, Send, Loader2, AlertTriangle, CheckCircle, FileText } from "lucide-react";
import { sendOutreachEmails } from "./outreach-actions";
import { prepareAdminOutreachPreviewHtml } from "./outreach-preview";

type OutreachLocale = "tr" | "en" | "ru" | "el" | "fa" | "de" | "he";

type EmailPreviewItem = {
  id: string;
  title: string;
  category: string;
  subject: string;
  html: string;
  text: string;
};

const OUTREACH_LOCALES: ReadonlyArray<{ code: OutreachLocale; label: string }> = [
  { code: "tr", label: "Türkçe" },
  { code: "en", label: "English" },
  { code: "ru", label: "Русский" },
  { code: "el", label: "Ελληνικά" },
  { code: "fa", label: "فارسی" },
  { code: "de", label: "Deutsch" },
  { code: "he", label: "עברית" },
];

const OUTREACH_LOCALE_CODES = new Set(OUTREACH_LOCALES.map(({ code }) => code));

type Recipient = {
  id: string;
  companyName: string;
  email: string;
  locale: OutreachLocale;
};

type SendResult = {
  email: string;
  status: "sent" | "unsubscribed_skipped" | "invalid_email" | "error";
  message?: string;
};

type SendSummary = {
  sent: number;
  skipped: number;
  invalid: number;
  errors: number;
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function OutreachComposer({
  previewHtmlByLocale,
}: {
  previewHtmlByLocale: Record<OutreachLocale, EmailPreviewItem[]>;
}) {
  const t = useTranslations("AdminOutreach");
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [singleForm, setSingleForm] = useState({
    companyName: "",
    email: "",
    locale: "tr" as OutreachLocale,
  });
  const [bulkText, setBulkText] = useState("");
  const [bulkLocaleErrors, setBulkLocaleErrors] = useState(0);
  const [previewLocale, setPreviewLocale] = useState<OutreachLocale>("tr");
  const [previewTemplate, setPreviewTemplate] = useState("marketing");
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [sending, setSending] = useState(false);
  const [sendResults, setSendResults] = useState<{ results: SendResult[]; summary: SendSummary } | null>(null);
  const [testSending, setTestSending] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [activeTab, setActiveTab] = useState<"single" | "bulk">("single");
  const [toast, setToast] = useState<{ kind: "success" | "error"; message: string } | null>(null);

  const dismissToast = useCallback(() => setToast(null), []);

  const validRecipients = useMemo(() => recipients.filter((r) => EMAIL_REGEX.test(r.email)), [recipients]);
  const invalidCount = recipients.length - validRecipients.length;
  const duplicateEmails = useMemo(() => {
    const seen = new Set<string>();
    const dupes = new Set<string>();
    recipients.forEach((r) => {
      const norm = r.email.trim().toLowerCase();
      if (seen.has(norm)) dupes.add(norm);
      seen.add(norm);
    });
    return dupes;
  }, [recipients]);

  const addSingleRecipient = useCallback(() => {
    const { companyName, email, locale } = singleForm;
    if (!email || !EMAIL_REGEX.test(email)) return;
    const normEmail = email.trim().toLowerCase();
    if (recipients.some((r) => r.email.trim().toLowerCase() === normEmail)) return;
    setRecipients((prev) => [...prev, { id: crypto.randomUUID(), companyName: companyName.trim(), email: normEmail, locale }]);
    setSingleForm({ companyName: "", email: "", locale });
  }, [singleForm, recipients]);

  const parseBulkText = useCallback((text: string) => {
    const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
    const newRecipients: Recipient[] = [];
    let invalidLocales = 0;

    for (const line of lines) {
      if (newRecipients.length >= 25) break;
      const parts = line.split(",").map((part) => part.trim());
      let companyName = "";
      let email = "";
      let requestedLocale = "";

      if (parts.length === 1) {
        email = parts[0];
      } else if (EMAIL_REGEX.test(parts[0])) {
        // Also allow email,locale for recipients without a company name.
        email = parts[0];
        requestedLocale = parts[1] ?? parts[2] ?? "";
      } else {
        companyName = parts[0] ?? "";
        email = parts[1] ?? "";
        requestedLocale = parts[2] ?? "";
      }

      if (!EMAIL_REGEX.test(email)) continue;
      const localeCode = requestedLocale.toLowerCase();
      if (localeCode && !OUTREACH_LOCALE_CODES.has(localeCode as OutreachLocale)) {
        invalidLocales += 1;
        continue;
      }

      const normEmail = email.trim().toLowerCase();
      const duplicate =
        recipients.some((recipient) => recipient.email.trim().toLowerCase() === normEmail) ||
        newRecipients.some((recipient) => recipient.email === normEmail);
      if (duplicate) continue;

      newRecipients.push({
        id: crypto.randomUUID(),
        companyName: companyName.trim().slice(0, 200),
        email: normEmail,
        locale: localeCode ? (localeCode as OutreachLocale) : "tr",
      });
    }

    setRecipients((prev) => [...prev, ...newRecipients]);
    setBulkLocaleErrors(invalidLocales);
    setBulkText("");
  }, [recipients]);

  const removeRecipient = useCallback((id: string) => {
    setRecipients((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const handleSendTest = useCallback(async () => {
    setTestSending(true);
    setTestResult(null);
    setToast(null);
    try {
      const res = await sendOutreachEmails({ recipients: [], testMode: true });
      setTestResult({ success: res.success, message: res.results[0]?.message ?? (res.success ? t("testSent") : t("testFailed")) });
      if (res.success) {
        setToast({ kind: "success", message: t("testSent") });
      } else {
        setToast({ kind: "error", message: t("testFailed") });
      }
    } catch (error) {
      setTestResult({ success: false, message: error instanceof Error ? error.message : t("testError") });
      setToast({ kind: "error", message: t("testError") });
    } finally {
      setTestSending(false);
    }
  }, [t]);

  const handleSendAll = useCallback(async () => {
    if (validRecipients.length === 0) return;
    setSending(true);
    setSendResults(null);
    setToast(null);
    try {
      const res = await sendOutreachEmails({ recipients: validRecipients, testMode: false });
      setSendResults({ results: res.results, summary: res.summary });
      if (res.success) {
        setToast({ kind: "success", message: t("sendComplete", { sent: res.summary.sent, total: validRecipients.length }) });
      } else {
        setToast({ kind: "error", message: t("sendError") });
      }
    } catch (error) {
      setSendResults({
        results: validRecipients.map((r) => ({ email: r.email, status: "error" as const, message: error instanceof Error ? error.message : t("sendError") })),
        summary: { sent: 0, skipped: 0, invalid: invalidCount, errors: validRecipients.length },
      });
      setToast({ kind: "error", message: t("sendError") });
    } finally {
      setSending(false);
    }
  }, [validRecipients, invalidCount, t]);

  const localePreviews =
    previewHtmlByLocale[previewLocale] ?? previewHtmlByLocale.tr ?? [];
  const activePreview =
    localePreviews.find((preview) => preview.id === previewTemplate) ??
    localePreviews[0] ??
    null;

  const getPreviewHtml = useCallback(
    () => prepareAdminOutreachPreviewHtml(activePreview?.html ?? ""),
    [activePreview],
  );

  const statusColors = {
    sent: "status-sent",
    unsubscribed_skipped: "status-skipped",
    invalid_email: "status-invalid",
    error: "status-error",
  };

  const statusLabels = {
    sent: t("statusSent"),
    unsubscribed_skipped: t("statusSkipped"),
    invalid_email: t("statusInvalid"),
    error: t("statusError"),
  };

  return (
    <div className="admin-outreach-composer">
      {toast && (
        <div className={`outreach-toast outreach-toast--${toast.kind}`} role="alert" aria-live="polite">
          {toast.kind === "success" ? <CheckCircle size={16} aria-hidden="true" /> : <AlertTriangle size={16} aria-hidden="true" />}
          <span>{toast.message}</span>
          <button className="outreach-toast-dismiss" onClick={dismissToast} aria-label={t("dismissToast")}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
      )}

      <div className="composer-grid">
        <section className="composer-panel" aria-labelledby="recipients-title">
          <header className="panel-header">
            <h2 id="recipients-title">
              <Mail size={18} aria-hidden="true" />
              {t("recipientsTitle")}
            </h2>
            <span className="recipient-count">
              {recipients.length} {t("recipientCount", { count: recipients.length })}
            </span>
          </header>

          <div className="input-tabs" role="tablist">
            <button
              role="tab"
              aria-selected={activeTab === "single"}
              onClick={() => setActiveTab("single")}
              className={activeTab === "single" ? "tab-active" : ""}
            >
              {t("tabSingle")}
            </button>
            <button
              role="tab"
              aria-selected={activeTab === "bulk"}
              onClick={() => setActiveTab("bulk")}
              className={activeTab === "bulk" ? "tab-active" : ""}
            >
              {t("tabBulk")}
            </button>
          </div>

          {activeTab === "single" && (
            <div className="tab-panel">
              <div className="form-row">
                <label htmlFor="companyName">{t("companyName")}</label>
                <input
                  id="companyName"
                  type="text"
                  value={singleForm.companyName}
                  onChange={(e) => setSingleForm((prev) => ({ ...prev, companyName: e.target.value }))}
                  placeholder={t("companyNamePlaceholder")}
                  maxLength={200}
                />
              </div>
              <div className="form-row">
                <label htmlFor="singleEmail">{t("email")}</label>
                <input
                  id="singleEmail"
                  type="email"
                  value={singleForm.email}
                  onChange={(e) => setSingleForm((prev) => ({ ...prev, email: e.target.value }))}
                  placeholder={t("emailPlaceholder")}
                />
              </div>
              <div className="form-row">
                <label htmlFor="singleLocale">{t("locale")}</label>
                <select
                  id="singleLocale"
                  value={singleForm.locale}
                  onChange={(event) => {
                    const selected = OUTREACH_LOCALES.find(({ code }) => code === event.target.value);
                    if (selected) {
                      setSingleForm((prev) => ({ ...prev, locale: selected.code }));
                    }
                  }}
                >
                  {OUTREACH_LOCALES.map(({ code, label }) => (
                    <option key={code} value={code}>{label}</option>
                  ))}
                </select>
              </div>
              <button
                className="button button-primary"
                onClick={addSingleRecipient}
                disabled={!singleForm.email || !EMAIL_REGEX.test(singleForm.email)}
              >
                <Plus size={16} aria-hidden="true" /> {t("addRecipient")}
              </button>
            </div>
          )}

          {activeTab === "bulk" && (
            <div className="tab-panel">
              <label htmlFor="bulkInput" className="visually-hidden">{t("bulkPlaceholder")}</label>
              <textarea
                id="bulkInput"
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={t("bulkPlaceholder")}
                rows={8}
              />
              <p className="bulk-hint">{t("bulkHint")}</p>
              <button
                className="button button-primary"
                onClick={() => parseBulkText(bulkText)}
                disabled={!bulkText.trim()}
              >
                <Plus size={16} aria-hidden="true" /> {t("addFromBulk")}
              </button>
            </div>
          )}

          {invalidCount > 0 && (
            <div className="validation-warning">
              <AlertTriangle size={16} aria-hidden="true" />
              {t("invalidEmailWarning", { count: invalidCount })}
            </div>
          )}

          {duplicateEmails.size > 0 && (
            <div className="validation-warning">
              <AlertTriangle size={16} aria-hidden="true" />
              {t("duplicateEmailWarning", { count: duplicateEmails.size })}
            </div>
          )}
          {bulkLocaleErrors > 0 && (
            <div className="validation-warning" role="status">
              <AlertTriangle size={16} aria-hidden="true" />
              {t("bulkInvalidLocaleWarning", { count: bulkLocaleErrors })}
            </div>
          )}

          {recipients.length > 0 && (
            <div className="recipient-list" role="list" aria-label={t("recipientListLabel")}>
              {recipients.map((r) => (
                <div key={r.id} className="recipient-item">
                  <div className="recipient-info">
                    <span className="recipient-email">{r.email}</span>
                    {r.companyName && <span className="recipient-company">{r.companyName}</span>}
                    <span className={`recipient-locale locale-${r.locale}`}>{r.locale.toUpperCase()}</span>
                  </div>
                  <button
                    className="button button-ghost button-sm"
                    onClick={() => removeRecipient(r.id)}
                    aria-label={t("removeRecipient", { email: r.email })}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {recipients.length === 0 && (
            <p className="empty-recipients" role="status">
              <FileText size={24} aria-hidden="true" />
              {t("noRecipientsYet")}
            </p>
          )}
        </section>

        <section className="preview-panel" aria-labelledby="preview-title">
          <header className="panel-header">
            <h2 id="preview-title">
              <Eye size={18} aria-hidden="true" />
              {t("previewTitle")}
            </h2>
            <div className="preview-tabs" role="tablist" aria-label={t("previewTitle")}>
              {OUTREACH_LOCALES.map(({ code, label }) => (
                <button
                  key={code}
                  role="tab"
                  type="button"
                  aria-selected={previewLocale === code}
                  aria-controls="admin-outreach-preview"
                  onClick={() => setPreviewLocale(code)}
                  className={previewLocale === code ? "tab-active" : ""}
                >
                  {code.toUpperCase()}
                  <span className="visually-hidden"> {label}</span>
                </button>
              ))}
            </div>
          </header>

          <div className="preview-controls">
            <div className="preview-template-field">
              <label htmlFor="admin-email-preview-template">{t("previewTemplateLabel")}</label>
              <select
                id="admin-email-preview-template"
                value={activePreview?.id ?? ""}
                onChange={(event) => setPreviewTemplate(event.target.value)}
                disabled={localePreviews.length === 0}
              >
                {localePreviews.map((preview) => (
                  <option key={preview.id} value={preview.id}>
                    {preview.title} — {preview.subject}
                  </option>
                ))}
              </select>
            </div>
            <div className="preview-mode-tabs" role="tablist" aria-label={t("previewTitle")}>
              <button
                type="button"
                role="tab"
                aria-selected={previewDevice === "desktop"}
                onClick={() => setPreviewDevice("desktop")}
                className={previewDevice === "desktop" ? "tab-active" : ""}
              >
                {t("previewDesktop")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={previewDevice === "mobile"}
                onClick={() => setPreviewDevice("mobile")}
                className={previewDevice === "mobile" ? "tab-active" : ""}
              >
                {t("previewMobile")}
              </button>
            </div>
          </div>

          {activePreview && (
            <p className="preview-subject">
              <strong>{t("previewSubjectLabel")}:</strong> {activePreview.subject}
            </p>
          )}

          <div className={`preview-frame preview-frame--${previewDevice}`}>
            <iframe
              id="admin-outreach-preview"
              srcDoc={getPreviewHtml()}
              sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
              referrerPolicy="no-referrer"
              title={t("previewFrameTitle", { locale: previewLocale })}
              loading="eager"
            />
          </div>
        </section>
      </div>

      <section className="actions-section" aria-labelledby="actions-title">
        <h2 id="actions-title" className="visually-hidden">{t("actionsTitle")}</h2>
        <div className="validation-warning" role="status" aria-live="polite">
          <AlertTriangle size={16} aria-hidden="true" />
          {t("bulkSendDisabled")}
        </div>
        <div className="action-buttons">
          <button
            className="button button-secondary"
            onClick={handleSendTest}
            disabled={testSending}
          >
            {testSending ? <Loader2 size={16} className="spinning" /> : <Send size={16} aria-hidden="true" />}
            {t("sendTestEmail")}
          </button>
          <button
            className="button button-primary"
            onClick={handleSendAll}
            disabled={true}
            title={t("bulkSendDisabled")}
          >
            {sending ? <Loader2 size={16} className="spinning" /> : <Send size={16} aria-hidden="true" />}
            {t("sendToAll", { count: validRecipients.length })}
          </button>
        </div>

        {testResult && (
          <div className={`test-result ${testResult.success ? "success" : "error"}`} role="alert">
            {testResult.success ? <CheckCircle size={18} aria-hidden="true" /> : <AlertTriangle size={18} aria-hidden="true" />}
            <span>{testResult.message}</span>
          </div>
        )}

        {sendResults && (
          <div className="send-results" role="region" aria-label={t("sendResultsLabel")}>
            <h3>
              <CheckCircle size={18} aria-hidden="true" className="results-icon" />
              {t("sendComplete", { sent: sendResults.summary.sent, total: validRecipients.length })}
            </h3>
            <div className="results-summary">
              <span className="summary-item sent">{t("summarySent", { count: sendResults.summary.sent })}</span>
              <span className="summary-item skipped">{t("summarySkipped", { count: sendResults.summary.skipped })}</span>
              <span className="summary-item invalid">{t("summaryInvalid", { count: sendResults.summary.invalid })}</span>
              <span className="summary-item error">{t("summaryErrors", { count: sendResults.summary.errors })}</span>
            </div>
            <details className="results-details">
              <summary>{t("showDetails")}</summary>
              <table className="results-table">
                <thead>
                  <tr>
                    <th>{t("emailHeader")}</th>
                    <th>{t("statusHeader")}</th>
                    <th>{t("messageHeader")}</th>
                  </tr>
                </thead>
                <tbody>
                  {sendResults.results.map((r, i) => (
                    <tr key={i} className={statusColors[r.status]}>
                      <td>{r.email}</td>
                      <td><span className={`status-badge ${statusColors[r.status]}`}>{statusLabels[r.status]}</span></td>
                      <td>{r.message ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </div>
        )}
      </section>
    </div>
  );
}
