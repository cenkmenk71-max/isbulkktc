import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { routing } from "@/i18n/routing";
import { AudienceLoginPage, audienceAuthMetadata } from "@/features/identity/audience-auth-pages";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: requestedLocale } = await params;
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  return audienceAuthMetadata(locale, "candidate", "login");
}

export default async function CandidateLoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string; reason?: string; reset?: string }>;
}) {
  const { locale: requestedLocale } = await params;
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  return AudienceLoginPage({
    locale,
    audience: "candidate",
    searchParams: await searchParams,
  });
}
