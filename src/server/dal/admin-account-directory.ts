import "server-only";

import {
  classifyAccountWorkspaces,
  type AccountClassification,
} from "@/features/admin/account-classification";
import type { AccountType } from "@/types/database";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { createSupabaseServiceClient } from "@/server/db/supabase-server";

const PAGE_SIZE = 25;
const MAX_PAGE = 100_000;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AdminAccountDirectoryEntry = {
  id: string;
  displayName: string;
  email: string | null;
  locale: string;
  status: string;
  accountAudience: "candidate" | "employer" | null;
  classification: AccountClassification;
  activeAccountTypes: AccountType[];
  suspendedAccountTypes: AccountType[];
  hasCandidateProfile: boolean;
  activeCompanies: { id: string; name: string }[];
  inactiveMembershipCount: number;
  createdAt: string;
};

export type AdminAccountDirectoryResult = {
  entries: AdminAccountDirectoryEntry[];
  totalCount: number;
  page: number;
  pageSize: number;
  pageCount: number;
  search: string;
};

function normalizeSearch(value: string): string {
  return value
    .replace(/[^\p{L}\p{N}\s@.+_-]/gu, "")
    .trim()
    .slice(0, 80);
}

function isMissingAuthUser(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { status?: unknown; code?: unknown };
  return candidate.status === 404 || candidate.code === "user_not_found";
}

/**
 * Reads account classifications only after a platform administrator has
 * completed AAL2. Auth admin email lookups and service-role reads are confined
 * to this server-only module.
 */
export async function getAdminAccountDirectory(input: {
  search?: string;
  page?: number;
} = {}): Promise<AdminAccountDirectoryResult> {
  const mfa = await getPlatformAdminMfaStatus();
  if (!mfa.aal2) {
    throw new Error("AAL2 is required to read the administrator account directory.");
  }

  const search = normalizeSearch(input.search ?? "");
  const requestedPage = Number.isSafeInteger(input.page) ? Number(input.page) : 1;
  const page = Math.min(Math.max(1, requestedPage), MAX_PAGE);
  const service = createSupabaseServiceClient();

  let profilesQuery = service
    .from("profiles")
    .select("id, display_name, locale, status, account_audience, created_at", {
      count: "exact",
    })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  profilesQuery = search
    ? UUID_PATTERN.test(search)
      ? profilesQuery.eq("id", search)
      : profilesQuery.ilike("display_name", `%${search}%`)
    : profilesQuery;

  const {
    data: profiles,
    error: profilesError,
    count,
  } = await profilesQuery.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  if (profilesError || count === null) {
    throw new Error("Administrator account records could not be loaded.", {
      cause: profilesError,
    });
  }

  const rows = profiles ?? [];
  if (rows.length === 0) {
    return {
      entries: [],
      totalCount: count,
      page,
      pageSize: PAGE_SIZE,
      pageCount: Math.max(1, Math.ceil(count / PAGE_SIZE)),
      search,
    };
  }

  const userIds = rows.map((row) => row.id);
  const [candidateResult, membershipResult, workspaceResult, authResults] = await Promise.all([
    service
      .from("candidate_profiles")
      .select("user_id")
      .in("user_id", userIds),
    service
      .from("company_members")
      .select("user_id, company_id, status")
      .in("user_id", userIds),
    service
      .from("user_account_types")
      .select("user_id, account_type, status")
      .in("user_id", userIds),
    Promise.all(
      userIds.map(async (userId) => ({
        userId,
        result: await service.auth.admin.getUserById(userId),
      })),
    ),
  ]);

  if (candidateResult.error || membershipResult.error || workspaceResult.error) {
    throw new Error("Account workspace evidence could not be loaded.", {
      cause:
        candidateResult.error ??
        membershipResult.error ??
        workspaceResult.error,
    });
  }

  const memberships = membershipResult.data ?? [];
  const companyIds = [...new Set(memberships.map((membership) => membership.company_id))];
  const companyNames = new Map<string, string>();

  if (companyIds.length > 0) {
    const { data: companies, error: companiesError } = await service
      .from("companies")
      .select("id, name")
      .in("id", companyIds);

    if (companiesError) {
      throw new Error("Company names for account memberships could not be loaded.", {
        cause: companiesError,
      });
    }
    for (const company of companies ?? []) {
      companyNames.set(company.id, company.name);
    }
  }

  const emails = new Map<string, string | null>();
  for (const { userId, result } of authResults) {
    if (result.error) {
      if (isMissingAuthUser(result.error)) {
        emails.set(userId, null);
        continue;
      }
      throw new Error("User identity details could not be loaded from Auth.", {
        cause: result.error,
      });
    }
    emails.set(userId, result.data.user?.email ?? null);
  }

  const candidateIds = new Set((candidateResult.data ?? []).map((row) => row.user_id));
  const membershipByUser = new Map<
    string,
    Array<{ company_id: string; status: string }>
  >();
  const workspacesByUser = new Map<
    string,
    { active: Set<AccountType>; suspended: Set<AccountType> }
  >();

  for (const membership of memberships) {
    const userMemberships = membershipByUser.get(membership.user_id) ?? [];
    userMemberships.push({
      company_id: membership.company_id,
      status: membership.status,
    });
    membershipByUser.set(membership.user_id, userMemberships);
  }

  for (const workspace of workspaceResult.data ?? []) {
    const userWorkspaces = workspacesByUser.get(workspace.user_id) ?? {
      active: new Set<AccountType>(),
      suspended: new Set<AccountType>(),
    };
    if (workspace.status === "active") {
      userWorkspaces.active.add(workspace.account_type);
    } else if (workspace.status === "suspended") {
      userWorkspaces.suspended.add(workspace.account_type);
    }
    workspacesByUser.set(workspace.user_id, userWorkspaces);
  }

  const entries = rows.map((profile): AdminAccountDirectoryEntry => {
    const userMemberships = membershipByUser.get(profile.id) ?? [];
    const activeMemberships = userMemberships.filter(
      (membership) => membership.status === "active",
    );
    const inactiveMembershipCount = userMemberships.length - activeMemberships.length;
    const hasCandidateProfile = candidateIds.has(profile.id);
    const activeCompanies = activeMemberships.map((membership) => ({
      id: membership.company_id,
      name: companyNames.get(membership.company_id) ?? membership.company_id,
    }));
    const workspaceRows = workspacesByUser.get(profile.id);
    const activeAccountTypes = [...(workspaceRows?.active ?? [])];
    const suspendedAccountTypes = [...(workspaceRows?.suspended ?? [])];

    return {
      id: profile.id,
      displayName: profile.display_name,
      email: emails.get(profile.id) ?? null,
      locale: profile.locale,
      status: profile.status,
      accountAudience:
        profile.account_audience === "candidate" || profile.account_audience === "employer"
          ? profile.account_audience
          : null,
      classification: classifyAccountWorkspaces(activeAccountTypes),
      activeAccountTypes,
      suspendedAccountTypes,
      hasCandidateProfile,
      activeCompanies,
      inactiveMembershipCount,
      createdAt: profile.created_at,
    };
  });

  return {
    entries,
    totalCount: count,
    page,
    pageSize: PAGE_SIZE,
    pageCount: Math.max(1, Math.ceil(count / PAGE_SIZE)),
    search,
  };
}
import "server-only";

import {
  classifyAccountWorkspaces,
  type AccountClassification,
} from "@/features/admin/account-classification";
import { getPlatformAdminMfaStatus } from "@/server/dal/user";
import { createSupabaseServiceClient } from "@/server/db/supabase-server";

const PAGE_SIZE = 25;
const MAX_PAGE = 100_000;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AdminAccountDirectoryEntry = {
  id: string;
  displayName: string;
  email: string | null;
  locale: string;
  status: string;
  accountAudience: "candidate" | "employer" | null;
  classification: AccountClassification;
  hasCandidateProfile: boolean;
  activeCompanies: { id: string; name: string }[];
  inactiveMembershipCount: number;
  createdAt: string;
};

export type AdminAccountDirectoryResult = {
  entries: AdminAccountDirectoryEntry[];
  totalCount: number;
  page: number;
  pageSize: number;
  pageCount: number;
  search: string;
};

function normalizeSearch(value: string): string {
  return value
    .replace(/[^\p{L}\p{N}\s@.+_-]/gu, "")
    .trim()
    .slice(0, 80);
}

function isMissingAuthUser(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { status?: unknown; code?: unknown };
  return candidate.status === 404 || candidate.code === "user_not_found";
}

/**
 * Reads account classifications only after a platform administrator has
 * completed AAL2. Auth admin email lookups and service-role reads are confined
 * to this server-only module.
 */
export async function getAdminAccountDirectory(input: {
  search?: string;
  page?: number;
} = {}): Promise<AdminAccountDirectoryResult> {
  const mfa = await getPlatformAdminMfaStatus();
  if (!mfa.aal2) {
    throw new Error("AAL2 is required to read the administrator account directory.");
  }

  const search = normalizeSearch(input.search ?? "");
  const requestedPage = Number.isSafeInteger(input.page) ? Number(input.page) : 1;
  const page = Math.min(Math.max(1, requestedPage), MAX_PAGE);
  const service = createSupabaseServiceClient();

  let profilesQuery = service
    .from("profiles")
    .select("id, display_name, locale, status, account_audience, created_at", {
      count: "exact",
    })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  profilesQuery = search
    ? UUID_PATTERN.test(search)
      ? profilesQuery.eq("id", search)
      : profilesQuery.ilike("display_name", `%${search}%`)
    : profilesQuery;

  const {
    data: profiles,
    error: profilesError,
    count,
  } = await profilesQuery.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  if (profilesError || count === null) {
    throw new Error("Administrator account records could not be loaded.", {
      cause: profilesError,
    });
  }

  const rows = profiles ?? [];
  if (rows.length === 0) {
    return {
      entries: [],
      totalCount: count,
      page,
      pageSize: PAGE_SIZE,
      pageCount: Math.max(1, Math.ceil(count / PAGE_SIZE)),
      search,
    };
  }

  const userIds = rows.map((row) => row.id);
  const [candidateResult, membershipResult, authResults] = await Promise.all([
    service
      .from("candidate_profiles")
      .select("user_id")
      .in("user_id", userIds),
    service
      .from("company_members")
      .select("user_id, company_id, status")
      .in("user_id", userIds),
    Promise.all(
      userIds.map(async (userId) => ({
        userId,
        result: await service.auth.admin.getUserById(userId),
      })),
    ),
  ]);

  if (candidateResult.error || membershipResult.error) {
    throw new Error("Account workspace evidence could not be loaded.", {
      cause: candidateResult.error ?? membershipResult.error,
    });
  }

  const memberships = membershipResult.data ?? [];
  const companyIds = [...new Set(memberships.map((membership) => membership.company_id))];
  const companyNames = new Map<string, string>();

  if (companyIds.length > 0) {
    const { data: companies, error: companiesError } = await service
      .from("companies")
      .select("id, name")
      .in("id", companyIds);

    if (companiesError) {
      throw new Error("Company names for account memberships could not be loaded.", {
        cause: companiesError,
      });
    }
    for (const company of companies ?? []) {
      companyNames.set(company.id, company.name);
    }
  }

  const emails = new Map<string, string | null>();
  for (const { userId, result } of authResults) {
    if (result.error) {
      if (isMissingAuthUser(result.error)) {
        emails.set(userId, null);
        continue;
      }
      throw new Error("User identity details could not be loaded from Auth.", {
        cause: result.error,
      });
    }
    emails.set(userId, result.data.user?.email ?? null);
  }

  const candidateIds = new Set((candidateResult.data ?? []).map((row) => row.user_id));
  const membershipByUser = new Map<
    string,
    Array<{ company_id: string; status: string }>
  >();

  for (const membership of memberships) {
    const userMemberships = membershipByUser.get(membership.user_id) ?? [];
    userMemberships.push({
      company_id: membership.company_id,
      status: membership.status,
    });
    membershipByUser.set(membership.user_id, userMemberships);
  }

  const entries = rows.map((profile): AdminAccountDirectoryEntry => {
    const userMemberships = membershipByUser.get(profile.id) ?? [];
    const activeMemberships = userMemberships.filter(
      (membership) => membership.status === "active",
    );
    const inactiveMembershipCount = userMemberships.length - activeMemberships.length;
    const hasCandidateProfile = candidateIds.has(profile.id);
    const activeCompanies = activeMemberships.map((membership) => ({
      id: membership.company_id,
      name: companyNames.get(membership.company_id) ?? membership.company_id,
    }));

    return {
      id: profile.id,
      displayName: profile.display_name,
      email: emails.get(profile.id) ?? null,
      locale: profile.locale,
      status: profile.status,
      accountAudience:
        profile.account_audience === "candidate" || profile.account_audience === "employer"
          ? profile.account_audience
          : null,
      classification: classifyAccountWorkspaces(
        hasCandidateProfile,
        activeMemberships.length,
      ),
      hasCandidateProfile,
      activeCompanies,
      inactiveMembershipCount,
      createdAt: profile.created_at,
    };
  });

  return {
    entries,
    totalCount: count,
    page,
    pageSize: PAGE_SIZE,
    pageCount: Math.max(1, Math.ceil(count / PAGE_SIZE)),
    search,
  };
}
