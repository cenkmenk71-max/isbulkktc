import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AccountEntryPage, accountEntryMetadata } from "@/components/layout/account-audience-picker";
import { accountAudienceSchema } from "@/features/identity/schemas";
import { getLocalePrefix, routing } from "@/i18n/routing";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: requestedLocale } = await params;
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  return accountEntryMetadata(locale, "register");
}

export default async function RegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ audience?: string }>;
}) {
  const [{ locale: requestedLocale }, query] = await Promise.all([params, searchParams]);
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  const audience = accountAudienceSchema.safeParse(query.audience);
  if (audience.success) redirect(`${getLocalePrefix(locale)}/${audience.data}/register`);
  return <AccountEntryPage mode="register" />;
}
