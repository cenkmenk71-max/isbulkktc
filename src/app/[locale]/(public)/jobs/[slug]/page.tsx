import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { setRequestLocale } from "next-intl/server";
import { JobDetailExperience } from "@/components/jobs/job-detail-experience";
import { buildJobPostingStructuredData } from "@/features/jobs/job-posting-structured-data";
import { cleanPublicJobText } from "@/features/jobs/presentation";
import { publicJobSlugSchema } from "@/features/jobs/schemas";
import { routing } from "@/i18n/routing";
import { createLocalizedPageMetadata } from "@/lib/seo";
import { getAppBaseUrl } from "@/server/config/app-url";
import { getPublicJobBySlug } from "@/server/dal/jobs";
import {
  getActiveCandidateContact,
  getActiveCandidateViewerContact,
  getCurrentUser,
} from "@/server/dal/user";

type JobDetailPageProps = {
  params: Promise<{ locale: string; slug: string }>;
};

// Metadata and the page body resolve within the same React server render.
// Cache only by the public slug, and only for this request: the DAL still uses
// the request-bound Supabase client, so contact visibility remains tied to the
// current visitor's selected account workspace and is never shared across users.
const getPublicJobBySlugOnce = cache((slug: string) => getPublicJobBySlug(slug));

export async function generateMetadata({
  params,
}: JobDetailPageProps): Promise<Metadata> {
  const { locale: requestedLocale, slug } = await params;
  const locale = routing.locales.find(
    (supportedLocale) => supportedLocale === requestedLocale,
  );
  const validSlug = publicJobSlugSchema.safeParse(slug);
  if (!locale || !validSlug.success) notFound();

  const job = await getPublicJobBySlugOnce(validSlug.data);
  if (!job) notFound();

  return createLocalizedPageMetadata({
    locale,
    pathname: `/jobs/${job.slug}`,
    title: job.title,
    description: cleanPublicJobText(job.summary) ?? cleanPublicJobText(job.description) ?? job.title,
    // Imported listings carry Turkish text in every locale, so each localized
    // URL canonicalises to the default-locale page rather than publishing six
    // copies of the same vacancy.
    contentLocale: routing.defaultLocale,
  });
}

export default async function JobDetailPage({ params }: JobDetailPageProps) {
  const { locale: requestedLocale, slug } = await params;
  const locale = routing.locales.find(
    (supportedLocale) => supportedLocale === requestedLocale,
  );
  const validSlug = publicJobSlugSchema.safeParse(slug);
  if (!locale || !validSlug.success) notFound();

  setRequestLocale(locale);
  const job = await getPublicJobBySlugOnce(validSlug.data);
  if (!job) notFound();

  // Only an active candidate account may view other employers' contact details.
  // Employer accounts remain able to manage their own company in the workspace.
  let viewerContact: { email: string | null; emailConfirmed: boolean } | null = null;
  let applicationContact: { email: string | null; emailConfirmed: boolean } | null = null;
  let isAuthenticatedMember = false;
  try {
    const currentUser = await getCurrentUser();
    isAuthenticatedMember = currentUser?.status === "active";
  } catch {
    isAuthenticatedMember = false;
  }
  try {
    viewerContact = await getActiveCandidateViewerContact();
  } catch {
    viewerContact = null;
  }
  try {
    applicationContact = await getActiveCandidateContact();
  } catch {
    applicationContact = null;
  }

  const jobPostingStructuredData = buildJobPostingStructuredData({
    job,
    baseUrl: getAppBaseUrl(),
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jobPostingStructuredData).replace(
            /</g,
            "\\u003c",
          ),
        }}
      />
      <JobDetailExperience
        locale={locale}
        job={job}
        viewerContact={viewerContact}
        applicationContact={applicationContact}
        isAuthenticatedMember={isAuthenticatedMember}
      />
    </>
  );
}
