import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AccountEntryPage, accountEntryMetadata } from "@/components/layout/account-audience-picker";
import { accountAudienceSchema } from "@/features/identity/schemas";
import { getLocalePrefix, routing } from "@/i18n/routing";

type LoginSearchParams = {
  audience?: string;
  error?: string;
  reason?: string;
  reset?: string;
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: requestedLocale } = await params;
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  return accountEntryMetadata(locale, "login");
}

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<LoginSearchParams>;
}) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();

  const audience = accountAudienceSchema.safeParse(query.audience);
  if (audience.success) {
    const forwarded = new URLSearchParams();
    for (const key of ["error", "reason", "reset"] as const) {
      const value = query[key];
      if (typeof value === "string" && value.length <= 80) forwarded.set(key, value);
    }
    const suffix = forwarded.size ? `?${forwarded.toString()}` : "";
    redirect(`${getLocalePrefix(locale)}/${audience.data}/login${suffix}`);
  }
  return <AccountEntryPage mode="login" />;
}
