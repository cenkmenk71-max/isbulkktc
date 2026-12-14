import "server-only";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getCurrentUser, requireAuthenticatedUser } from "@/server/dal/user";
import { getLocalePrefix } from "@/i18n/routing";
import type { Json } from "@/types/database";

const companyIdSchema = z.string().uuid();

export type EmployerTalentPoolFilters = {
  search?: string;
  location?: string;
  skill?: string;
  language?: string;
  education?: string;
  license?: string;
  page?: number;
};

export type EmployerTalentPoolPreviewItem = {
  kind: "masked";
  maskedLabel: string;
  headline: string | null;
  location: string | null;
  skillCount: number;
};

export type EmployerTalentPoolProfileItem = {
  kind: "profile";
  id: string;
  candidateType: "member" | "external";
  fullName: string;
  headline: string | null;
  location: string | null;
  summary: string | null;
  skills: string[];
  experience: Json[];
  education: Json[];
  languages: Json[];
  certifications: Json[];
  links: Json[];
  jobTypePreference: string[];
  workplaceModePreference: string[];
  availability: string | null;
  updatedAt: string;
};

export type EmployerTalentPoolPage = {
  fullAccess: boolean;
  totalCount: number;
  page: number;
  pageSize: number;
  items: EmployerTalentPoolPreviewItem[] | EmployerTalentPoolProfileItem[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown, maximum = 2000): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim();
  return clean ? clean.slice(0, maximum) : null;
}

function textArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function jsonArray(value: unknown): Json[] {
  return Array.isArray(value) ? value as Json[] : [];
}

function normalizeFilter(value: string | undefined, maximum: number): string | null {
  const clean = (value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maximum);
  return clean || null;
}

export async function getEmployerTalentPoolWorkspace(requestedCompanyId?: string): Promise<{
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  company: { id: string; name: string; verification_status: string };
}> {
  const user = await requireAuthenticatedUser({ audience: "employer" });
  const supabase = await createSupabaseServerClient();

  const membershipsQuery = supabase
    .from("company_members")
    .select("company_id")
    .eq("user_id", user.id)
    .eq("status", "active")
    .in("membership_role", ["owner", "recruiter"])
    .order("company_id");

  if (requestedCompanyId) {
    if (!companyIdSchema.safeParse(requestedCompanyId).success) {
      throw new Error("A valid company identifier is required.");
    }
    membershipsQuery.eq("company_id", requestedCompanyId);
  }

  const { data: memberships, error: membershipError } = await membershipsQuery;
  if (membershipError) {
    throw new Error("The talent-pool company membership could not be verified.", {
      cause: membershipError,
    });
  }

  const companyIds = (memberships ?? []).map((item) => item.company_id);
  if (!companyIds.length) {
    if (requestedCompanyId) {
      redirect(getLocalePrefix(user.locale) + "/company/dashboard");
    }
    redirect(getLocalePrefix(user.locale) + "/company/new");
  }

  const { data: companies, error: companyError } = await supabase
    .from("companies")
    .select("id, name, verification_status")
    .in("id", companyIds)
    .order("name");

  if (companyError) {
    throw new Error("The company information for the talent pool could not be loaded.", {
      cause: companyError,
    });
  }

  const company = requestedCompanyId
    ? companies?.find((item) => item.id === requestedCompanyId)
    : companies?.[0];

  if (!company) {
    redirect(getLocalePrefix(user.locale) + "/company/dashboard");
  }

  return { user, company };
}

export async function getCompanyTalentPoolPage(
  companyId: string,
  filters: EmployerTalentPoolFilters = {},
): Promise<EmployerTalentPoolPage> {
  if (!companyIdSchema.safeParse(companyId).success) {
    throw new Error("A valid company identifier is required.");
  }

  const requestedPage = Number.isSafeInteger(filters.page) && (filters.page ?? 0) > 0
    ? Math.min(filters.page ?? 1, 4_000)
    : 1;
  const pageSize = 25;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("list_company_talent_pool", {
    _company_id: companyId,
    _search: normalizeFilter(filters.search, 80),
    _location: normalizeFilter(filters.location, 120),
    _skill: normalizeFilter(filters.skill, 80),
    _language: normalizeFilter(filters.language, 80),
    _education: normalizeFilter(filters.education, 100),
    _license: normalizeFilter(filters.license, 100),
    _limit: pageSize,
    _offset: (requestedPage - 1) * pageSize,
  });

  if (error) {
    throw new Error("The employer talent-pool search could not be completed.", {
      cause: error,
    });
  }
  if (!isRecord(data)) {
    throw new Error("The employer talent-pool search returned an invalid response.");
  }

  const fullAccess = data.fullAccess === true;
  const totalCount = data.totalCount;
  const page = data.page;
  const resultPageSize = data.pageSize;
  const items = data.items;

  if (Number.isSafeInteger(totalCount) && (totalCount as number) > 0 && Array.isArray(items) && items.length === 0 && fullAccess) {
    const lastPage = Math.max(1, Math.ceil((totalCount as number) / pageSize));
    if (requestedPage > lastPage) {
      return getCompanyTalentPoolPage(companyId, { ...filters, page: lastPage });
    }
  }

  if (
    !Number.isSafeInteger(totalCount) || (totalCount as number) < 0 ||
    !Number.isSafeInteger(page) || (page as number) < 1 ||
    !Number.isSafeInteger(resultPageSize) || (resultPageSize as number) < 1 ||
    !Array.isArray(items)
  ) {
    throw new Error("The employer talent-pool search returned incomplete pagination data.");
  }

  if (!fullAccess) {
    const previews = items.map((item): EmployerTalentPoolPreviewItem => {
      if (
        !isRecord(item) ||
        typeof item.maskedLabel !== "string" ||
        typeof item.skillCount !== "number" ||
        !Number.isSafeInteger(item.skillCount)
      ) {
        throw new Error("The masked talent-pool preview contains an invalid candidate.");
      }
      return {
        kind: "masked",
        maskedLabel: item.maskedLabel,
        headline: optionalText(item.headline, 140),
        location: optionalText(item.location, 120),
        skillCount: item.skillCount,
      };
    });
    return {
      fullAccess: false,
      totalCount: totalCount as number,
      page: 1,
      pageSize: 3,
      items: previews,
    };
  }

  const profiles = items.map((item): EmployerTalentPoolProfileItem => {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      !companyIdSchema.safeParse(item.id).success ||
      (item.candidateType !== "member" && item.candidateType !== "external") ||
      typeof item.fullName !== "string" ||
      typeof item.updatedAt !== "string"
    ) {
      throw new Error("The full talent-pool response contains an invalid candidate.");
    }
    return {
      kind: "profile",
      id: item.id,
      candidateType: item.candidateType,
      fullName: item.fullName,
      headline: optionalText(item.headline, 140),
      location: optionalText(item.location, 120),
      summary: optionalText(item.summary),
      skills: textArray(item.skills),
      experience: jsonArray(item.experience),
      education: jsonArray(item.education),
      languages: jsonArray(item.languages),
      certifications: jsonArray(item.certifications),
      links: jsonArray(item.links),
      jobTypePreference: textArray(item.jobTypePreference),
      workplaceModePreference: textArray(item.workplaceModePreference),
      availability: optionalText(item.availability, 80),
      updatedAt: item.updatedAt,
    };
  });

  return {
    fullAccess: true,
    totalCount: totalCount as number,
    page: page as number,
    pageSize: resultPageSize as number,
    items: profiles,
  };
}
