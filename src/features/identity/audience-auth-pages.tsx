import { Building2, UserRound } from "lucide-react";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { EditorialFormPage } from "@/components/layout/editorial-form-page";
import { PendingActionSubmitButton } from "@/components/forms/pending-action-submit-button";
import { signOut } from "@/features/identity/actions";
import { SignInForm } from "@/features/identity/sign-in-form";
import { SignUpForm } from "@/features/identity/sign-up-form";
import { messageKeyForOAuthFailureReason } from "@/features/identity/auth-errors";
import { createAuthPageMetadata } from "@/features/identity/auth-metadata";
import { resolveEnabledOAuthProviders } from "@/features/identity/oauth-providers";
import { resolveAccountBlockedPath, resolveAuthDestination } from "@/features/identity/auth-routing";
import { getEnabledOAuthProviders } from "@/server/config/oauth-providers";
import { getCurrentUser } from "@/server/dal/user";
import type { AccountAudience } from "@/features/identity/schemas";
import type { AppLocale } from "@/i18n/routing";

export type AudienceAuthSearchParams = {
  error?: string;
  reason?: string;
  reset?: string;
};

export async function audienceAuthMetadata(
  locale: AppLocale,
  audience: AccountAudience,
  mode: "login" | "register",
) {
  const copy = await getTranslations({ locale, namespace: `AccountPages.${mode}` });
  return createAuthPageMetadata({
    locale,
    pathname: `/${audience}/${mode}`,
    title: copy(`${audience}.title`),
    description: copy(`${audience}.description`),
  });
}

function AudienceContext({
  audience,
  eyebrow,
  title,
}: {
  audience: AccountAudience;
  eyebrow: string;
  title: string;
}) {
  const Icon = audience === "employer" ? Building2 : UserRound;
  return (
    <div className="auth-audience-context" data-audience={audience} data-testid="auth-audience-context">
      <span className="auth-audience-context-icon" aria-hidden="true">
        <Icon size={20} />
      </span>
      <span className="auth-audience-context-copy">
        <span>{eyebrow}</span>
        <strong>{title}</strong>
      </span>
    </div>
  );
}

export async function AudienceLoginPage({
  locale,
  audience,
  searchParams,
}: {
  locale: AppLocale;
  audience: AccountAudience;
  searchParams: AudienceAuthSearchParams;
}) {
  const user = await getCurrentUser();
  if (user?.status === "active" && searchParams.error !== "account") {
    redirect(resolveAuthDestination(audience, locale));
  }

  const [copy, entryCopy] = await Promise.all([
    getTranslations({ locale, namespace: "AccountPages.login" }),
    getTranslations({ locale, namespace: "AccountEntry" }),
  ]);
  const providers = resolveEnabledOAuthProviders(getEnabledOAuthProviders);
  const effectiveError = user && user.status !== "active" ? "account" : searchParams.error;
  const oauthMessageKey = messageKeyForOAuthFailureReason(searchParams.reason);

  return (
    <EditorialFormPage
      backHref="/login"
      backLabel={copy("back")}
      description={copy(`${audience}.description`)}
      eyebrow={copy(`${audience}.eyebrow`)}
      sceneMediaLabel={copy("sceneMediaLabel")}
      sceneVideoUnavailable={copy("sceneVideoUnavailable")}
      storyBody={copy(`${audience}.storyBody`)}
      storyEyebrow={copy(`${audience}.storyEyebrow`)}
      storyTitle={copy(`${audience}.storyTitle`)}
      title={copy(`${audience}.title`)}
    >
      <AudienceContext
        audience={audience}
        eyebrow={entryCopy(audience === "candidate" ? "candidate.eyebrow" : "employer.eyebrow")}
        title={entryCopy(audience === "candidate" ? "candidate.title" : "employer.title")}
      />
      {effectiveError === "account" ? (
        <>
          <p className="editorial-page-alert" aria-live="polite" role="status">
            {copy("inactiveMessage")}
          </p>
          <form action={signOut} className="editorial-signout">
            <PendingActionSubmitButton className="button button-outline">
              {copy("signOut")}
            </PendingActionSubmitButton>
          </form>
        </>
      ) : (
        <>
          {searchParams.reset === "1" ? (
            <p className="editorial-page-alert" data-status="success" aria-live="polite" role="status">
              {copy("resetSuccessMessage")}
            </p>
          ) : effectiveError === "verification" || effectiveError === "oauth" ? (
            <>
              <p className="editorial-page-alert" data-status={effectiveError === "oauth" ? "error" : undefined} aria-live="polite" role="status">
                {copy(effectiveError === "oauth" ? oauthMessageKey : "verificationMessage")}
              </p>
              {effectiveError === "oauth" && searchParams.reason === "accountExists" ? (
                <Link className="button button-dark editorial-submit" href="/forgot-password">
                  {copy("oauthAccountExistsAction")}
                </Link>
              ) : null}
            </>
          ) : null}
          <SignInForm audience={audience} providers={providers} />
        </>
      )}
    </EditorialFormPage>
  );
}

export async function AudienceRegisterPage({
  locale,
  audience,
}: {
  locale: AppLocale;
  audience: AccountAudience;
}) {
  const user = await getCurrentUser();
  if (user?.status === "active") redirect(resolveAuthDestination(audience, locale));
  if (user && user.status !== "active") redirect(resolveAccountBlockedPath(locale, audience));

  const [copy, entryCopy] = await Promise.all([
    getTranslations({ locale, namespace: "AccountPages.register" }),
    getTranslations({ locale, namespace: "AccountEntry" }),
  ]);
  const providers = resolveEnabledOAuthProviders(getEnabledOAuthProviders);

  return (
    <EditorialFormPage
      backHref="/register"
      backLabel={copy("back")}
      description={copy(`${audience}.description`)}
      eyebrow={copy(`${audience}.eyebrow`)}
      sceneMediaLabel={copy("sceneMediaLabel")}
      sceneVideoUnavailable={copy("sceneVideoUnavailable")}
      storyBody={copy(`${audience}.storyBody`)}
      storyEyebrow={copy(`${audience}.storyEyebrow`)}
      storyTitle={copy(`${audience}.storyTitle`)}
      title={copy(`${audience}.title`)}
    >
      <AudienceContext
        audience={audience}
        eyebrow={entryCopy(audience === "candidate" ? "candidate.eyebrow" : "employer.eyebrow")}
        title={entryCopy(audience === "candidate" ? "candidate.title" : "employer.title")}
      />
      <SignUpForm audience={audience} providers={providers} />
    </EditorialFormPage>
  );
}
