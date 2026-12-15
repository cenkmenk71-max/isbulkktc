import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AccountAudienceGate } from "@/components/layout/account-audience-picker";
import { EditorialFormPage } from "@/components/layout/editorial-form-page";
import { SignUpForm } from "@/features/identity/sign-up-form";
import { accountAudienceSchema } from "@/features/identity/schemas";
import { createAuthPageMetadata } from "@/features/identity/auth-metadata";
import { resolveEnabledOAuthProviders } from "@/features/identity/oauth-providers";
import { routing } from "@/i18n/routing";
import { getEnabledOAuthProviders } from "@/server/config/oauth-providers";
import { getSignedInAuthDestination } from "@/server/dal/user";

// The page's own title/description; without this the route inherits the locale
// layout's home-page metadata and announces itself as the home page.
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ audience?: string }>;
}): Promise<Metadata> {
  const [{ locale: requestedLocale }, { audience: requestedAudience }] =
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
  searchParams: Promise<{ audience?: string }>;
}) {
  const [{ locale: requestedLocale }, { audience: requestedAudience }] =
    await Promise.all([params, searchParams]);
  const locale =
    routing.locales.find((supported) => supported === requestedLocale) ??
    routing.defaultLocale;
  // No default audience: the visitor must pick candidate or employer through
  // the gate unless a `?audience=` deep link is provided.
  const audience = accountAudienceSchema.safeParse(requestedAudience);
  // When no `?audience=` deep link is present, the candidate form renders by
  // default; the page shell still needs a concrete audience for its copy.
  const resolvedAudience = audience.success ? audience.data : "candidate";
  const destination = await getSignedInAuthDestination(resolvedAudience, locale);
  if (destination) redirect(destination);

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
      <AccountAudienceGate page="/register" currentAudience={resolvedAudience} />
      {audience.success ? (
        <SignUpForm audience={audience.data} providers={providers} />
      ) : null}
    </EditorialFormPage>
  );
}
