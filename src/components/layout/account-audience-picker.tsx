import { ArrowUpRight, Building2, UserRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { createAuthPageMetadata } from "@/features/identity/auth-metadata";
import type { AppLocale } from "@/i18n/routing";

export type AccountEntryMode = "login" | "register";

export async function accountEntryMetadata(locale: AppLocale, mode: AccountEntryMode) {
  const copy = await getTranslations({ locale, namespace: "AccountEntry" });
  return createAuthPageMetadata({
    locale,
    pathname: `/${mode}`,
    title: copy(mode === "login" ? "loginHeading" : "registerHeading"),
    description: copy(mode === "login" ? "loginDescription" : "registerDescription"),
  });
}

/** A dedicated choice screen; it never silently selects a candidate form. */
export async function AccountEntryPage({
  mode,
  notice,
}: {
  mode: AccountEntryMode;
  notice?: string;
}) {
  const copy = await getTranslations("AccountEntry");
  const options = [
    { value: "candidate" as const, Icon: UserRound },
    { value: "employer" as const, Icon: Building2 },
  ];

  return (
    <div className={`account-entry-page account-entry-page--${mode} page-container`}>
      <div className="account-entry-brand">
        <Link href="/" aria-label={copy("homeLabel")}>
          <Logo tone="light" />
        </Link>
      </div>
      <header className="account-entry-heading">
        <p className="eyebrow">
          <span className="eyebrow-rule" />
          {copy(mode === "login" ? "loginEyebrow" : "registerEyebrow")}
        </p>
        <h1>{copy(mode === "login" ? "loginHeading" : "registerHeading")}</h1>
        <p>{copy(mode === "login" ? "loginDescription" : "registerDescription")}</p>
      </header>

      <nav aria-label={copy("chooseWorkspace")} className="account-entry-grid">
        {options.map(({ value, Icon }) => (
          <Link
            key={value}
            className="account-entry-card"
            data-audience={value}
            data-testid={`account-entry-${mode}-${value}`}
            href={`/${value}/${mode}`}
          >
            <span className="account-entry-card-icon" aria-hidden="true">
              <Icon size={28} strokeWidth={1.7} />
            </span>
            <span className="account-entry-card-copy">
              <span className="account-entry-card-eyebrow">
                {copy(value === "candidate" ? "candidate.eyebrow" : "employer.eyebrow")}
              </span>
              <strong>{copy(value === "candidate" ? "candidate.title" : "employer.title")}</strong>
              <span className="account-entry-card-description">
                {copy(value === "candidate" ? "candidate.description" : "employer.description")}
              </span>
              <span className="account-entry-card-action">
                {value === "candidate"
                  ? copy(mode === "login" ? "candidate.loginAction" : "candidate.registerAction")
                  : copy(mode === "login" ? "employer.loginAction" : "employer.registerAction")}
                <ArrowUpRight size={17} aria-hidden="true" />
              </span>
            </span>
          </Link>
        ))}
      </nav>
      {notice ? (
        <p className="editorial-page-alert" data-status="success" role="status" aria-live="polite">
          {notice}
        </p>
      ) : null}
      <p className="account-entry-note">{copy("sameAccountNote")}</p>
    </div>
  );
}
