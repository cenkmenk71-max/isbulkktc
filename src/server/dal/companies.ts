import "server-only";

import { redirect } from "next/navigation";
import { redirectLocalized } from "@/i18n/redirect";
import { getLocalePrefix } from "@/i18n/routing";
import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
} from "@/server/db/supabase-server";
import {
  getActiveCandidateContact,
  getCurrentUser,
  requirePlatformRole,
} from "./user";
import type { Database } from "@/types/database";

type CompanyRow = Database["public"]["Tables"]["companies"]["Row"];
type CompanyProfileSubmission =
  Database["public"]["Tables"]["company_profile_submissions"]["Row"];
type CompanyDirectoryOverride =
  Database["public"]["Tables"]["company_directory_overrides"]["Row"];
type CompanyVerificationQueue =
  Database["public"]["Functions"]["admin_list_company_verifications"]["Returns"];

export async function hasActiveCompanyOwnership(userId: string): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("company_members")
    .select("company_id")
    .eq("user_id", userId)
    .eq("membership_role", "owner")
    .eq("status", "active")
    .limit(1);

  if (error) {
    throw new Error("The user's active company ownership could not be verified.", {
      cause: error,
    });
  }

  return data.length > 0;
}

export async function getOwnedCompany(
  userId: string,
  companyId: string,
): Promise<CompanyRow | null> {
  const user = await getCurrentUser();
  if (!user || user.id !== userId || user.status !== "active") return null;

  const supabase = await createSupabaseServerClient();
  const { data: membership, error: membershipError } = await supabase
    .from("company_members")
    .select("company_id")
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .eq("membership_role", "owner")
    .eq("status", "active")
    .maybeSingle();

  if (membershipError) {
    throw new Error("Company ownership could not be verified.", {
      cause: membershipError,
    });
  }
  if (!membership) return null;

  // Private company contacts are not selectable through the authenticated
  // Data API. This service-role read is reached only after the caller's active
  // owner membership has been verified above.
  const service = createSupabaseServiceClient();
  const { data: company, error } = await service
    .from("companies")
    .select(
      "id, name, slug, verification_status, profile_description, categories, website, phone, public_email, address, municipality, directory_entry_id, directory_location_index, source_profile_url, logo_url, created_at, updated_at",
    )
    .eq("id", companyId)
    .maybeSingle();

  if (error) {
    throw new Error("The owned company profile could not be loaded.", {
      cause: error,
    });
  }

  return company;
}

export async function getEmployerWorkspace(requestedCompanyId?: string): Promise<{
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  companies: CompanyRow[];
  company: CompanyRow;
  latestSubmission: CompanyProfileSubmission | null;
}> {
  const user = await getCurrentUser();
  if (!user) return redirectLocalized("/login?audience=employer");
  if (user.status !== "active") {
    redirect(`${getLocalePrefix(user.locale)}/login?audience=employer&error=account`);
  }

  const supabase = await createSupabaseServerClient();
  const { data: memberships, error: membershipError } = await supabase
    .from("company_members")
    .select("company_id")
    .eq("user_id", user.id)
    .eq("membership_role", "owner")
    .eq("status", "active");

  if (membershipError) {
    throw new Error("The employer's company memberships could not be loaded.", {
      cause: membershipError,
    });
  }

  const companyIds = memberships.map(({ company_id }) => company_id);
  if (companyIds.length === 0) {
    redirect(`${getLocalePrefix(user.locale)}/company/new`);
  }

  // Memberships above are resolved through the caller's authenticated
  // session. Only those verified owner-company IDs are passed to this
  // server-only service-role read for the employer's private workspace fields.
  const service = createSupabaseServiceClient();
  const { data: companies, error: companyError } = await service
    .from("companies")
    .select(
      "id, name, slug, verification_status, profile_description, categories, website, phone, public_email, address, municipality, directory_entry_id, directory_location_index, source_profile_url, logo_url, created_at, updated_at",
    )
    .in("id", companyIds)
    .order("name");

  if (companyError) {
    throw new Error("The employer's company profiles could not be loaded.", {
      cause: companyError,
    });
  }

  const company =
    companies.find(({ id }) => id === requestedCompanyId) ?? companies[0];
  if (!company) {
    throw new Error("An active company membership is missing its company record.");
  }

  const { data: latestSubmission, error: submissionError } = await supabase
    .from("company_profile_submissions")
    .select(
      "id, company_id, submitted_by, company_name, profile_description, categories, website, phone, public_email, address, municipality, directory_entry_id, directory_location_index, status, review_note, reviewed_by, reviewed_at, created_at, updated_at",
    )
    .eq("company_id", company.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (submissionError) {
    throw new Error("The latest company profile submission could not be loaded.", {
      cause: submissionError,
    });
  }

  return { user, companies, company, latestSubmission };
}

const ADMIN_COMPANY_PAGE_SIZE = 25;

function normalizeAdminCompanySearch(value: string): string {
  return value
    .replace(/[^\p{L}\p{N}\s@.+_-]/gu, "")
    .trim()
    .slice(0, 80);
}
type AdminCompanyQueuePayload = {
  totalCount: number;
  items: CompanyVerificationQueue;
};

export async function getAdminCompanyProfileReviewQueues(input: {
  search?: string;
  verificationStatus?: "all" | "pending" | "rejected" | "verified";
  submissionsPage?: number;
  companiesPage?: number;
} = {}): Promise<{
  submissions: CompanyProfileSubmission[];
  submissionCount: number;
  submissionPage: number;
  submissionPageCount: number;
  verifications: CompanyVerificationQueue;
  verificationCount: number;
  verificationPage: number;
  verificationPageCount: number;
}> {
  await requirePlatformRole("platform_admin");
  const supabase = await createSupabaseServerClient();
  const search = normalizeAdminCompanySearch(input.search ?? "");
  const verificationStatus = input.verificationStatus ?? "all";
  const requestedSubmissionsPage = Math.max(1, Math.min(input.submissionsPage ?? 1, 100_000));
  const requestedCompaniesPage = Math.max(1, Math.min(input.companiesPage ?? 1, 100_000));

  const buildSubmissionQuery = (page: number) => {
    let query = supabase
      .from("company_profile_submissions")
      .select(
        "id, company_id, submitted_by, company_name, profile_description, categories, website, phone, public_email, address, municipality, directory_entry_id, directory_location_index, status, review_note, reviewed_by, reviewed_at, created_at, updated_at",
        { count: "exact" },
      )
      .eq("status", "pending")
      .order("created_at")
      .order("id")
      .range(
        (page - 1) * ADMIN_COMPANY_PAGE_SIZE,
        page * ADMIN_COMPANY_PAGE_SIZE - 1,
      );

    if (search) {
      const pattern = `%${search}%`;
      query = query.or([
        `company_name.ilike.${pattern}`,
        `profile_description.ilike.${pattern}`,
        `public_email.ilike.${pattern}`,
        `phone.ilike.${pattern}`,
        `website.ilike.${pattern}`,
        `address.ilike.${pattern}`,
        `municipality.ilike.${pattern}`,
      ].join(","));
    }
    return query;
  };

  const [submissionResult, companyResult] = await Promise.all([
    buildSubmissionQuery(requestedSubmissionsPage),
    supabase.rpc("admin_list_company_records_page", {
      _search: search || null,
      _status: verificationStatus,
      _limit: ADMIN_COMPANY_PAGE_SIZE,
      _offset: (requestedCompaniesPage - 1) * ADMIN_COMPANY_PAGE_SIZE,
    }),
  ]);

  if (submissionResult.error) {
    throw new Error("Pending company profile submissions could not be loaded.", {
      cause: submissionResult.error,
    });
  }
  if (submissionResult.count === null) {
    throw new Error("Pending company profile submission count could not be loaded.");
  }
  if (companyResult.error) {
    throw new Error("Company verification records could not be loaded.", {
      cause: companyResult.error,
    });
  }

  const companyPayload = companyResult.data as unknown as AdminCompanyQueuePayload | null;
  if (
    !companyPayload ||
    !Number.isSafeInteger(companyPayload.totalCount) ||
    !Array.isArray(companyPayload.items)
  ) {
    throw new Error("Company verification page returned an invalid result.");
  }

  const submissionCount = submissionResult.count;
  const submissionPageCount = Math.max(
    1,
    Math.ceil(submissionCount / ADMIN_COMPANY_PAGE_SIZE),
  );
  const submissionPage = Math.min(requestedSubmissionsPage, submissionPageCount);
  let submissions = submissionResult.data;
  if (submissionPage !== requestedSubmissionsPage) {
    const corrected = await buildSubmissionQuery(submissionPage);
    if (corrected.error || corrected.count === null) {
      throw new Error("Pending company profile submissions could not be loaded.", {
        cause: corrected.error,
      });
    }
    submissions = corrected.data;
  }

  const verificationCount = companyPayload.totalCount;
  const verificationPageCount = Math.max(
    1,
    Math.ceil(verificationCount / ADMIN_COMPANY_PAGE_SIZE),
  );
  const verificationPage = Math.min(requestedCompaniesPage, verificationPageCount);
  let verifications = companyPayload.items;
  if (verificationPage !== requestedCompaniesPage) {
    const corrected = await supabase.rpc("admin_list_company_records_page", {
      _search: search || null,
      _status: verificationStatus,
      _limit: ADMIN_COMPANY_PAGE_SIZE,
      _offset: (verificationPage - 1) * ADMIN_COMPANY_PAGE_SIZE,
    });
    if (corrected.error) {
      throw new Error("Company verification records could not be loaded.", {
        cause: corrected.error,
      });
    }
    const correctedPayload = corrected.data as unknown as AdminCompanyQueuePayload | null;
    if (!correctedPayload || !Array.isArray(correctedPayload.items)) {
      throw new Error("Company verification page returned an invalid result.");
    }
    verifications = correctedPayload.items;
  }

  return {
    submissions,
    submissionCount,
    submissionPage,
    submissionPageCount,
    verifications,
    verificationCount,
    verificationPage,
    verificationPageCount,
  };
}

export async function getPublicCompanyDirectoryOverrides(): Promise<
  CompanyDirectoryOverride[]
> {
  try {
    const supabase = await createSupabaseServerClient();
    const candidateContact = await getActiveCandidateContact().catch(() => null);
    const selectColumns =
      "directory_entry_id, directory_location_index, company_name, profile_description, categories, website, municipality, updated_at";

    if (candidateContact) {
      const service = createSupabaseServiceClient();
      const { data, error } = await service
        .from("company_directory_overrides")
        .select(
          "directory_entry_id, directory_location_index, company_name, profile_description, categories, website, phone, public_email, address, municipality, updated_at",
        );

      if (error) {
        throw new Error("Approved company directory updates could not be loaded.", {
          cause: error,
        });
      }

      return data;
    }

    // Public directory overrides remain discoverable, but company-submitted
    // contact fields are not included in the anonymous query or its response.
    const { data, error } = await supabase
      .from("company_directory_overrides")
      .select(selectColumns);

    if (error) {
      throw new Error("Approved company directory updates could not be loaded.", {
        cause: error,
      });
    }

    return (data ?? []).map((override) => ({
      ...override,
      phone: null,
      public_email: null,
      address: null,
    }));
  } catch (error) {
    // The published directory ships with the deployment, so approved
    // overrides are an enhancement: keep the page fully functional and fall
    // back to the bundled directory when the database is unreachable.
    console.warn(
      "Onaylanmış şirket rehberi güncellemeleri alınamadı; paketlenmiş rehber verisi kullanılıyor.",
      error,
    );
    return [];
  }
}

export async function getAllVerifiedCompanies(): Promise<
  {
    id: string;
    name: string;
    slug: string;
    verification_status: string;
    profile_description: string | null;
    categories: string[];
    website: string | null;
    phone: string | null;
    public_email: string | null;
    address: string | null;
    municipality: string | null;
    directory_entry_id: string | null;
    directory_location_index: number | null;
    source_profile_url: string | null;
    logo_url: string | null;
    created_at: string;
    updated_at: string;
  }[]
> {
  const supabase = await createSupabaseServerClient();
  const candidateContact = await getActiveCandidateContact().catch(() => null);

  if (candidateContact) {
    const service = createSupabaseServiceClient();
    const { data, error } = await service
      .from("companies")
      .select(
        "id, name, slug, verification_status, profile_description, categories, website, phone, public_email, address, municipality, directory_entry_id, directory_location_index, source_profile_url, logo_url, created_at, updated_at",
      )
      .eq("verification_status", "verified")
      .order("name");

    if (error) {
      throw new Error("Verified companies could not be loaded.", { cause: error });
    }

    return data ?? [];
  }

  // The anonymous projection intentionally does not even request contact
  // columns; Postgres also denies those columns to the anon role.
  const { data, error } = await supabase
    .from("companies")
    .select(
      "id, name, slug, verification_status, profile_description, categories, website, municipality, directory_entry_id, directory_location_index, source_profile_url, logo_url, created_at, updated_at",
    )
    .eq("verification_status", "verified")
    .order("name");

  if (error) {
    throw new Error("Verified companies could not be loaded.", { cause: error });
  }

  return (data ?? []).map((company) => ({
    ...company,
    phone: null,
    public_email: null,
    address: null,
  }));
}
