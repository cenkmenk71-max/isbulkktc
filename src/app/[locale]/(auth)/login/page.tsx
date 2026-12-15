import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOut } from "@/features/identity/actions";
import { SignInForm } from "@/features/identity/sign-in-form";
import { EditorialFormPage } from "@/components/layout/editorial-form-page";
import { AccountAudienceGate } from "@/components/layout/account-audience-picker";
import { accountAudienceSchema } from "@/features/identity/schemas";
import { messageKeyForOAuthFailureReason } from "@/features/identity/auth-errors";
import { createAuthPageMetadata } from "@/features/identity/auth-metadata";
import { resolveEnabledOAuthProviders } from "@/features/identity/oauth-providers";
import { resolveAuthDestination } from "@/features/identity/auth-routing";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getLocalePrefix, routing } from "@/i18n/routing";
import { getEnabledOAuthProviders } from "@/server/config/oauth-providers";
import { PendingActionSubmitButton } from "@/components/forms/pending-action-submit-button";
import { getActiveAccountTypes, getCurrentUser } from "@/server/dal/user";

type LoginSearchParams = {
  audience?: string;
  error?: string;
  reason?: string;
  reset?: string;
};

// The page's own title/description, not the locale layout's home-page ones: the
// layout metadata is what used to make /login announce itself as the home page.
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<LoginSearchParams>;
}): Promise<Metadata> {
  const [{ locale: requestedLocale }, { audience: requestedAudience }] =
    await Promise.all([params, searchParams]);
  const locale =
    routing.locales.find((supported) => supported === requestedLocale) ??
    routing.defaultLocale;
  // Metadata needs a concrete audience for the page title; it is not the user
  // gate, so fall back to the default audience only here.
  const audience = accountAudienceSchema.catch("candidate").parse(requestedAudience);
  const copy = await getTranslations({ locale, namespace: "AccountPages.login" });

  return createAuthPageMetadata({
    locale,
    pathname: "/login",
    title: copy(`${audience}.title`),
    description: copy(`${audience}.description`),
  });
}

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<LoginSearchParams>;
}) {
  const [
    { locale: requestedLocale },
    { audience: requestedAudience, error, reason, reset },
  ] = await Promise.all([params, searchParams]);
  const locale =
    routing.locales.find((supported) => supported === requestedLocale) ??
    routing.defaultLocale;
  // No default audience: the visitor must pick candidate or employer through
  // the gate unless a `?audience=` deep link is provided.
  const audience = accountAudienceSchema.safeParse(requestedAudience);

  if (error !== "account") {
    const currentUser = await getCurrentUser();
    if (currentUser?.status === "active") {
      const activeTypes = await getActiveAccountTypes(currentUser.id);
      if (audience.success && activeTypes.includes(audience.data)) {
        redirect(resolveAuthDestination(audience.data, locale));
      }
      if (!audience.success && activeTypes.length === 1) {
        redirect(resolveAuthDestination(activeTypes[0], locale));
      }
      if (audience.success && !activeTypes.includes(audience.data)) {
        redirect(`${getLocalePrefix(locale)}/${audience.data}/register?activate=1`);
      }
    }
  }

  const copy = await getTranslations("AccountPages.login");
  // A malformed AUTH_OAUTH_PROVIDERS must not 500 the sign-in page; it degrades
  // to "no provider enabled", exactly like an empty value.
  const providers = resolveEnabledOAuthProviders(getEnabledOAuthProviders);
  // The callback carries *why* it failed in `?reason=` (already reduced from the
  // GoTrue code); map that reason to the specific copy so a visitor whose account
  // already exists is told to sign in instead of being asked to "try again"
  // forever.
  const oauthMessageKey = messageKeyForOAuthFailureReason(reason);
  // When no `?audience=` deep link is present, the candidate form renders by
  // default; the page shell still needs a concrete audience for its copy.
  const resolvedAudience = audience.success ? audience.data : "candidate";

  return (
    <EditorialFormPage
      backHref="/"
      backLabel={copy("back")}
      description={copy(`${resolvedAudience}.description`)}
      eyebrow={copy(`${resolvedAudience}.eyebrow`)}
      sceneMediaLabel={copy("sceneMediaLabel")}
      sceneVideoUnavailable={copy("sceneVideoUnavailable")}
      storyBody={copy(`${resolvedAudience}.storyBody`)}
      storyEyebrow={copy(`${resolvedAudience}.storyEyebrow`)}
      storyTitle={copy(`${resolvedAudience}.storyTitle`)}
      title={copy(`${resolvedAudience}.title`)}
    >
      {!audience.success ? (
        <AccountAudienceGate page="/login" />
      ) : (
      <>
        {error === "account" ? (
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
            {reset === "1" ? (
              <p
                className="editorial-page-alert"
                data-status="success"
                aria-live="polite"
                role="status"
              >
                {copy("resetSuccessMessage")}
              </p>
            ) : error === "activation" ? (
              <p className="editorial-page-alert" data-status="error" role="alert">
                {copy("activationFailed")}
              </p>
            ) : error === "verification" || error === "oauth" ? (
              <>
                <p
                  className="editorial-page-alert"
                  data-status={error === "oauth" ? "error" : undefined}
                  aria-live="polite"
                  role="status"
                >
                  {copy(
                    error === "oauth" ? oauthMessageKey : "verificationMessage",
                  )}
                </p>
                {error === "oauth" && reason === "accountExists" ? (
                  <Link
                    className="button button-dark editorial-submit"
                    href={{ pathname: "/forgot-password" }}
                  >
                    {copy("oauthAccountExistsAction")}
                  </Link>
                ) : null}
              </>
            ) : null}
            <SignInForm audience={resolvedAudience} providers={providers} />
          </>
        )}
      </>
      )}
    </EditorialFormPage>
  );
}
