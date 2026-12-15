import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AccountAudienceGate } from "@/components/layout/account-audience-picker";
import { EditorialFormPage } from "@/components/layout/editorial-form-page";
import { SignUpForm } from "@/features/identity/sign-up-form";
import { accountAudienceSchema } from "@/features/identity/schemas";
import { createAuthPageMetadata } from "@/features/identity/auth-metadata";
import { resolveEnabledOAuthProviders } from "@/features/identity/oauth-providers";
import { getLocalePrefix, routing } from "@/i18n/routing";
import { getEnabledOAuthProviders } from "@/server/config/oauth-providers";
import { getActiveAccountTypes, getCurrentUser } from "@/server/dal/user";
import { resolveAuthDestination } from "@/features/identity/auth-routing";
import { AccountTypeActivationForm } from "@/features/identity/account-type-activation-form";

// The page's own title/description; without this the route inherits the locale
// layout's home-page metadata and announces itself as the home page.
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ audience?: string; error?: string }>;
}): Promise<Metadata> {
  const [{ locale: requestedLocale }, { audience: requestedAudience, error }] =
    await Promise.all([params, searchParams]);
  const locale =
    routing.locales.find((supported) => supported === requestedLocale) ??
    routing.defaultLocale;
  // Metadata needs a concrete audience for the page title; it is not the user
  // gate, so fall back to the default audience only here.
  const audience = accountAudienceSchema.catch("candidate").parse(requestedAudience);
  const copy = await getTranslations({
    locale,
    namespace: "AccountPages.register",
  });

  return createAuthPageMetadata({
    locale,
    pathname: "/register",
    title: copy(`${audience}.title`),
    description: copy(`${audience}.description`),
  });
}

export default async function RegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ audience?: string; error?: string }>;
}) {
  const [{ locale: requestedLocale }, { audience: requestedAudience }] =
    await Promise.all([params, searchParams]);
  const locale =
    routing.locales.find((supported) => supported === requestedLocale) ??
    routing.defaultLocale;
  // No default audience: the visitor must pick candidate or employer through
  // the gate unless a `?audience=` deep link is provided.
  const audience = accountAudienceSchema.safeParse(requestedAudience);
  // The generic route is a chooser. A signed-in user can add the other
  // workspace without creating another login or losing the first one.
  const resolvedAudience = audience.success ? audience.data : "candidate";
  if (!audience.success) {
    const copy = await getTranslations("AccountPages.register");
    return (
      <EditorialFormPage
        backHref="/"
        backLabel={copy("back")}
        description={copy("candidate.description")}
        eyebrow={copy("candidate.eyebrow")}
        sceneMediaLabel={copy("sceneMediaLabel")}
        sceneVideoUnavailable={copy("sceneVideoUnavailable")}
        storyBody={copy("candidate.storyBody")}
        storyEyebrow={copy("candidate.storyEyebrow")}
        storyTitle={copy("candidate.storyTitle")}
        title={copy("candidate.title")}
      >
        <AccountAudienceGate page="/register" />
      </EditorialFormPage>
    );
  }

  const user = await getCurrentUser();
  if (user && user.status !== "active") {
    redirect(`${getLocalePrefix(locale)}/login?audience=${resolvedAudience}&error=account`);
  }
  if (user) {
    const activeTypes = await getActiveAccountTypes(user.id);
    if (activeTypes.includes(resolvedAudience)) {
      redirect(resolveAuthDestination(resolvedAudience, locale));
    }
  }

  const copy = await getTranslations("AccountPages.register");
  // A malformed AUTH_OAUTH_PROVIDERS must not 500 the registration page; it
  // degrades to "no provider enabled", exactly like an empty value.
  const providers = resolveEnabledOAuthProviders(getEnabledOAuthProviders);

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
      {user ? (
        <AccountTypeActivationForm
          audience={resolvedAudience}
          hasActivationError={error === "activation"}
        />
      ) : (
        <SignUpForm audience={resolvedAudience} providers={providers} />
      )}
    </EditorialFormPage>
  );
}
