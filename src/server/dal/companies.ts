import "server-only";

import { redirect } from "next/navigation";
import { redirectLocalized } from "@/i18n/redirect";
import { getLocalePrefix } from "@/i18n/routing";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import {
  getActiveCandidateViewerContact,
  getCurrentUser,
  requireAuthenticatedUser,
  requirePlatformRole,
} from "./user";
import type { Database } from "@/types/database";

type CompanyRow = Database["public"]["Tables"]["companies"]["Row"];
type CompanyProfileSubmission =
  Database["public"]["Tables"]["company_profile_submissions"]["Row"];
type CompanyDirectoryOverride =
  Database["public"]["Tables"]["company_directory_overrides"]["Row"];
type PublicDirectoryOverride = Omit<
  CompanyDirectoryOverride,
  "phone" | "public_email" | "address"
>;
type PublicDirectoryCompany = Omit<
  CompanyRow,
  "phone" | "public_email" | "address"
>;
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

  const { data: company, error } = await supabase
    .from("companies")
    .select(
      "id, name, slug, verification_status, profile_description, categories, website, phone, public_email, address, municipality, directory_entry_id, directory_location_index, source_profile_url, logo_url, verified_logo_url, created_at, updated_at",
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
  const user = await requireAuthenticatedUser({ audience: "employer" });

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

  const { data: companies, error: companyError } = await supabase
    .from("companies")
    .select(
      "id, name, slug, verification_status, profile_description, categories, website, phone, public_email, address, municipality, directory_entry_id, directory_location_index, source_profile_url, logo_url, verified_logo_url, created_at, updated_at",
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


export async function getEmployerBillingWorkspace(requestedCompanyId?: string): Promise<{
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  companies: CompanyRow[];
  company: CompanyRow;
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
    .eq("status", "active")
    .in("membership_role", ["owner", "recruiter", "billing"]);

  if (membershipError) {
    throw new Error("The employer's billing memberships could not be loaded.", { cause: membershipError });
  }

  const companyIds = [...new Set((memberships ?? []).map(({ company_id }) => company_id))];
  if (!companyIds.length) redirect(`${getLocalePrefix(user.locale)}/company/new`);

  const { data: companies, error: companyError } = await supabase
    .from("companies")
    .select("id, name, slug, verification_status, profile_description, categories, website, phone, public_email, address, municipality, directory_entry_id, directory_location_index, source_profile_url, logo_url, verified_logo_url, created_at, updated_at")
    .in("id", companyIds)
    .order("name");

  if (companyError) {
    throw new Error("The employer billing companies could not be loaded.", { cause: companyError });
  }

  const companyList = companies ?? [];
  const company = companyList.find(({ id }) => id === requestedCompanyId) ?? companyList[0];
  if (!company || (requestedCompanyId && company.id !== requestedCompanyId)) {
    throw new Error("The selected company is not available in this billing workspace.");
  }

  return { user, companies: companyList, company };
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

export type AdminUnassignedApplicationCompany = {
  company_id: string;
  company_name: string;
  slug: string;
  application_count: number;
};

type AdminUnassignedApplicationCompanyPayload = {
  totalCount: number;
  items: AdminUnassignedApplicationCompany[];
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
  unassignedApplicationCompanies: AdminUnassignedApplicationCompany[];
  unassignedApplicationCompanyCount: number;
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

  const [submissionResult, companyResult, unassignedCompanyResult] = await Promise.all([
    buildSubmissionQuery(requestedSubmissionsPage),
    supabase.rpc("admin_list_company_records_page", {
      _search: search || null,
      _status: verificationStatus,
      _limit: ADMIN_COMPANY_PAGE_SIZE,
      _offset: (requestedCompaniesPage - 1) * ADMIN_COMPANY_PAGE_SIZE,
    }),
    supabase.rpc("admin_list_unassigned_application_companies", {
      _search: search || null,
      _limit: 100,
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
  if (unassignedCompanyResult.error) {
    throw new Error("Unassigned application companies could not be loaded.", {
      cause: unassignedCompanyResult.error,
    });
  }

  const unassignedPayload =
    unassignedCompanyResult.data as unknown as AdminUnassignedApplicationCompanyPayload | null;
  if (
    !unassignedPayload ||
    !Number.isSafeInteger(unassignedPayload.totalCount) ||
    !Array.isArray(unassignedPayload.items) ||
    !unassignedPayload.items.every(
      (company) =>
        typeof company.company_id === "string" &&
        typeof company.company_name === "string" &&
        typeof company.slug === "string" &&
        Number.isSafeInteger(company.application_count) &&
        company.application_count > 0,
    )
  ) {
    throw new Error("The unassigned application company queue returned an invalid result.");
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
    unassignedApplicationCompanies: unassignedPayload.items,
    unassignedApplicationCompanyCount: unassignedPayload.totalCount,
  };
}

export async function getPublicCompanyDirectoryOverrides(): Promise<
  CompanyDirectoryOverride[]
> {
  try {
    const supabase = await createSupabaseServerClient();
    const candidateContact = await getActiveCandidateViewerContact().catch(() => null);
    if (candidateContact) {
      const { data, error } = await supabase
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

    // Callers without candidate contact entitlement (guests and employers) use a SECURITY DEFINER projection that redacts
    // embedded phone, e-mail and labelled street-address values from the
    // public free-text profile description.
    const { data, error } = await supabase.rpc(
      "get_public_directory_overrides",
    );

    if (error) {
      throw new Error("Approved company directory updates could not be loaded.", {
        cause: error,
      });
    }

    const publicOverrides = (data ?? []) as PublicDirectoryOverride[];
    return publicOverrides.map((override) => ({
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
  const candidateContact = await getActiveCandidateViewerContact().catch(() => null);

  if (candidateContact) {
    const { data, error } = await supabase
      .from("companies")
      .select(
        "id, name, slug, verification_status, profile_description, categories, website, phone, public_email, address, municipality, directory_entry_id, directory_location_index, source_profile_url, logo_url, verified_logo_url, created_at, updated_at",
      )
      .eq("verification_status", "verified")
      .order("name");

    if (error) {
      throw new Error("Verified companies could not be loaded.", { cause: error });
    }

    return data ?? [];
  }

  // Callers without candidate contact entitlement cannot read raw profile_description. This public RPC
  // returns the same non-contact company fields with embedded contact values
  // redacted in the database, before PostgREST serializes the result.
  const { data, error } = await supabase.rpc("get_public_directory_companies");

  if (error) {
    throw new Error("Verified companies could not be loaded.", { cause: error });
  }

  const publicCompanies = (data ?? []) as PublicDirectoryCompany[];
  return publicCompanies.map((company) => ({
    ...company,
    phone: null,
    public_email: null,
    address: null,
  }));
}
