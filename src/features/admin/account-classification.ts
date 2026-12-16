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
