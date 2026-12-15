import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { routing } from "@/i18n/routing";
import { AudienceRegisterPage, audienceAuthMetadata } from "@/features/identity/audience-auth-pages";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: requestedLocale } = await params;
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  return audienceAuthMetadata(locale, "candidate", "register");
}

export default async function CandidateRegisterPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: requestedLocale } = await params;
  const locale = routing.locales.find((item) => item === requestedLocale);
  if (!locale) notFound();
  return AudienceRegisterPage({
    locale,
    audience: "candidate",
  });
}
