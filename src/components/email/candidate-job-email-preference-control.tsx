"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Mail, Loader2 } from "lucide-react";
import { setCandidateJobEmailPreference } from "@/features/candidates/email-job-preferences";

type Props = {
  initialEnabled: boolean;
  available: boolean;
};

export function CandidateJobEmailPreferenceControl({
  initialEnabled,
  available,
}: Props) {
  const t = useTranslations("CandidateDashboard");
  const [enabled, setEnabled] = useState(initialEnabled);
  const [savedEnabled, setSavedEnabled] = useState(initialEnabled);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    setSaved(false);
    startTransition(async () => {
      const result = await setCandidateJobEmailPreference(enabled);
      if (!result.ok) {
        setError(true);
        return;
      }
      setEnabled(result.enabled);
      setSavedEnabled(result.enabled);
      setSaved(true);
    });
  }

  return (
    <div className="candidate-job-email-preference" data-email-preference={available ? "available" : "unavailable"}>
      <div className="candidate-job-email-preference__copy">
        <p className="candidate-job-email-preference__title">
          <Mail size={17} aria-hidden="true" />
          {t("jobEmailTitle")}
        </p>
        <p>{t("jobEmailDescription")}</p>
      </div>
      {!available ? (
        <p className="candidate-job-email-preference__feedback" role="status">
          {t("jobEmailLoadFailed")}
        </p>
      ) : (
        <form onSubmit={submit} className="candidate-job-email-preference__form">
          <label className="candidate-job-email-preference__choice">
            <input
              type="checkbox"
              checked={enabled}
              disabled={busy}
              onChange={(event) => {
                setEnabled(event.currentTarget.checked);
                setSaved(false);
                setError(false);
              }}
            />
            <span>{t("jobEmailConsentLabel")}</span>
          </label>
          <p className="candidate-job-email-preference__note">
            {t("jobEmailOptInNote")}
          </p>
          <button
            type="submit"
            className="button button-outline"
            disabled={busy || enabled === savedEnabled}
          >
            {busy ? <Loader2 className="pwa-spin" size={16} aria-hidden="true" /> : null}
            {busy ? t("jobEmailSaving") : t("jobEmailSave")}
          </button>
          {error ? (
            <p className="candidate-job-email-preference__feedback" role="alert">
              {t("jobEmailSaveFailed")}
            </p>
          ) : saved ? (
            <p className="candidate-job-email-preference__feedback" role="status">
              {savedEnabled ? t("jobEmailEnabled") : t("jobEmailDisabled")}
            </p>
          ) : null}
        </form>
      )}
    </div>
  );
}
