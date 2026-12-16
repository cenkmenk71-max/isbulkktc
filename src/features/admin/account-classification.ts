import type { AccountType } from "@/types/database";

export type AccountClassification =
  | "candidate"
  | "employer"
  | "both"
  | "unclassified";

/**
 * Classification is based on explicit persistent workspace registration.
 * A company membership remains a separate resource permission and is not
 * required for someone to be classified as an employer.
 */
export function classifyAccountWorkspaces(
  activeAccountTypes: readonly AccountType[],
): AccountClassification {
  const hasCandidateWorkspace = activeAccountTypes.includes("candidate");
  const hasEmployerWorkspace = activeAccountTypes.includes("employer");

  if (hasCandidateWorkspace && hasEmployerWorkspace) return "both";
  if (hasCandidateWorkspace) return "candidate";
  if (hasEmployerWorkspace) return "employer";
  return "unclassified";
}
export type AccountClassification =
  | "candidate"
  | "employer"
  | "both"
  | "unclassified";

/**
 * Classification comes from canonical workspace records, never from the
 * last selected account mode. A candidate profile is candidate evidence;
 * an active company membership is employer evidence.
 */
export function classifyAccountWorkspaces(
  hasCandidateProfile: boolean,
  activeCompanyMembershipCount: number,
): AccountClassification {
  const hasEmployerWorkspace = activeCompanyMembershipCount > 0;
  if (hasCandidateProfile && hasEmployerWorkspace) return "both";
  if (hasCandidateProfile) return "candidate";
  if (hasEmployerWorkspace) return "employer";
  return "unclassified";
}
