import "server-only";

import type { AccountType, Json } from "@/types/database";
import { createSupabaseServerClient } from "@/server/db/supabase-server";

export type AccountTypeEvidence = {
  account_type: AccountType;
  source: string;
  created_at: string;
};

export type AccountTypeDirectoryItem = {
  user_id: string;
  email: string | null;
  email_confirmed: boolean;
  display_name: string;
  locale: string;
  account_status: string;
  registered_at: string;
  account_types: AccountType[];
  registration_evidence: AccountTypeEvidence[];
  has_candidate_profile: boolean;
  active_company_memberships: number;
  active_owned_companies: number;
  classification: "candidate_only" | "employer_only" | "both" | "unclassified";
};

export type AccountTypeDirectoryFilter =
  | "all"
  | "candidate_only"
  | "employer_only"
  | "both"
  | "unclassified";

export type AccountTypeDirectoryResult = {
  items: AccountTypeDirectoryItem[];
  total_count: number;
  summary: {
    candidate_only: number;
    employer_only: number;
    both: number;
    unclassified: number;
    total: number;
  };
};

export async function getMyAccountTypeEvidence(): Promise<AccountTypeEvidence[]> {
  const supabase = await createSupabaseServerClient();
  const {
    data,
    error,
  } = await supabase
    .from("user_account_types")
    .select("account_type, source, created_at")
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error("The signed-in user's workspace evidence could not be loaded.", {
      cause: error,
    });
  }

  return (data ?? []) as AccountTypeEvidence[];
}

export async function getAdminAccountTypeDirectory(input: {
  search: string;
  filter: AccountTypeDirectoryFilter;
  limit: number;
  offset: number;
}): Promise<AccountTypeDirectoryResult> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_list_user_account_types", {
    _search: input.search,
    _filter: input.filter,
    _limit: input.limit,
    _offset: input.offset,
  });

  if (error) {
    console.error("Admin account type directory could not be loaded.", {
      code: error.code,
    });
    throw new Error("The admin account directory could not be loaded.", {
      cause: error,
    });
  }

  return data as Json as unknown as AccountTypeDirectoryResult;
}
