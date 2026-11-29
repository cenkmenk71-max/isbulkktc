import { notFound } from "next/navigation";
import { Link } from "@/i18n/navigation";
import CVManagementClient from "@/features/candidates/cv-management-client";
import { listMyResumes } from "@/server/dal/resumes";
import { requireAuthenticatedUser } from "@/server/dal/user";
import { routing } from "@/i18n/routing";

export const dynamic = "force-dynamic";
export const metadata = { title: "CV Management" };

type CVManagementPageProps = {
  params: Promise<{ locale: string }>;
};

export default async function CVManagementPage({
  params,
}: CVManagementPageProps) {
  const { locale: requestedLocale } = await params;
  const locale = routing.locales.find(
    (supportedLocale) => supportedLocale === requestedLocale,
  );
  if (!locale) notFound();

  await requireAuthenticatedUser();
  const resumes = await listMyResumes();

  return (
    <CVManagementClient locale={locale} resumes={resumes} />
  );
}
