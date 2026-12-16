import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import type { AccountType, PlatformRole } from "@/types/database";
import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
} from "@/server/db/supabase-server";
import { redirectLocalized } from "@/i18n/redirect";
import { getLocalePrefix, isAppLocale, type AppLocale } from "@/i18n/routing";
import { isCorruptedSupabaseAuthError } from "@/server/auth/supabase-guards";
import { readSignInMethods } from "@/features/identity/oauth-providers";
import {
  resolveAuthDestination,
} from "@/features/identity/auth-routing";
import type { AccountAudience } from "@/features/identity/schemas";
import {
  candidateProfileSchema,
  type CandidateProfileWorkspaceValues,
} from "@/features/candidates/schemas";

export type UserAccountWorkspaces = {
  active: AccountType[];
  suspended: AccountType[];
};

export type CurrentUserDTO = {
  id: string;
  email: string | null;
  displayName: string;
  locale: AppLocale;
  status: "active" | "suspended" | "closed";
  accountAudience: AccountAudience | null;
  /**
   * Provider-sourced identity claims (Google/LinkedIn), written by the auth
   * trigger and `sync_oauth_profile`. Read-only for the user — the columns are
   * not in the `authenticated` UPDATE grant — so they are surfaced as profile
   * defaults rather than editable fields.
   */
  avatarUrl: string | null;
  givenName: string | null;
  familyName: string | null;
  /**
   * The providers linked to this account, in the order GoTrue reports them
   * (`app_metadata.providers`, falling back to the single `provider`). Surfaced
   * so the account panel can say *how* the visitor signs in instead of leaving
   * them to guess — an account created through Google has no password, and one
   * created with an e-mail address has no social identity.
   */
  signInMethods: string[];
  /**
   * Whether the address is verified. GoTrue sets `email_confirmed_at` for a
   * confirmed mailbox; an OAuth identity is confirmed the moment the provider
   * vouches for it. The account panel uses this to explain why a contact
   * address can (or cannot) be shared with an employer.
   */
  emailConfirmed: boolean;
};

function isMissingOrUnauthenticatedAuthError(error: unknown): boolean {
  if (!error) return false;
  if (isCorruptedSupabaseAuthError(error)) return true;
  if (typeof error === "object" && error !== null) {
    const err = error as { name?: unknown; message?: unknown; cause?: unknown };
    if (err.name === "AuthSessionMissingError") return true;
    if (typeof err.message === "string") {
      const msg = err.message.toLowerCase();
      if (
        msg.includes("auth session missing") ||
        msg.includes("session missing") ||
        msg.includes("jwt") ||
        msg.includes("token") ||
        msg.includes("fetch failed") ||
        msg.includes("enotfound") ||
        msg.includes("network")
      ) {
        return true;
      }
    }
    if (err.cause && isMissingOrUnauthenticatedAuthError(err.cause)) {
      return true;
    }
  }
  return false;
}

function isMissingAccountWorkspaceTable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; message?: unknown };
  if (candidate.code === "PGRST205" || candidate.code === "42P01") return true;
  return typeof candidate.message === "string" &&
    /user_account_types.*(schema cache|does not exist|not found)/i.test(candidate.message);
}

function isMissingAccountWorkspaceRpc(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; message?: unknown };
  if (candidate.code === "PGRST202" || candidate.code === "42883") return true;
  return typeof candidate.message === "string" &&
    /activate_user_account_type.*(schema cache|does not exist|not found)/i.test(candidate.message);
}

/**
 * Returns a candidate account's active contact/application entitlement.
 * A persisted candidate account mode and candidate profile are both required.
 */
export const getUserAccountWorkspaces = cache(async (): Promise<UserAccountWorkspaces> => {
  const user = await getCurrentUser();
  if (!user || user.status !== "active") {
    return { active: [], suspended: [] };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("user_account_types")
    .select("account_type, status")
    .eq("user_id", user.id);

  if (error) {
    if (isMissingAccountWorkspaceTable(error)) {
      // Production rollout is staged behind the verified Supabase migration.
      // Until that table exists, preserve the established single-workspace
      // account mode; never infer a second workspace from company membership.
      return {
        active: user.accountAudience ? [user.accountAudience] : [],
        suspended: [],
      };
    }
    throw new Error("The account workspaces could not be verified.", {
      cause: error,
    });
  }

  const active = new Set<AccountType>();
  const suspended = new Set<AccountType>();
  for (const row of data ?? []) {
    if (row.status === "active") active.add(row.account_type);
    if (row.status === "suspended") suspended.add(row.account_type);
  }

  return {
    active: [...active],
    suspended: [...suspended],
  };
});

export const getActiveCandidateContact = cache(async (): Promise<{
  email: string | null;
  emailConfirmed: boolean;
} | null> => {
  const user = await getCurrentUser();
  if (
    !user ||
    user.status !== "active" ||
    user.accountAudience !== "candidate"
  ) return null;

  const workspaces = await getUserAccountWorkspaces();
  if (!workspaces.active.includes("candidate")) return null;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("candidate_profiles")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    throw new Error("Candidate application access could not be verified.", {
      cause: error,
    });
  }
  if (!data) return null;

  return {
    email: user.email,
    emailConfirmed: user.emailConfirmed,
  };
});

/**
 * Public employer contacts are visible only when the active session is in the
 * explicitly selected candidate mode and has an active candidate profile.
 * Company membership alone never grants access to another employer's contacts:
 * a dual-role user in employer mode remains blocked, while candidate mode is
 * evaluated independently of their access to their own company workspace.
 */
export const getActiveCandidateViewerContact = cache(async (): Promise<{
  email: string | null;
  emailConfirmed: boolean;
} | null> => {
  const candidate = await getActiveCandidateContact();
  if (!candidate) return null;

  const user = await getCurrentUser();
  if (
    !user ||
    user.status !== "active" ||
    user.accountAudience !== "candidate"
  ) {
    return null;
  }

  // The active account mode is selected explicitly at sign-in. A dual-role
  // user can be a candidate on one session and an employer on another; the
  // employer's company membership must not override an explicit candidate mode.
  return candidate;
});

/**
 * Persists the explicitly selected account mode after successful authentication.
 * The identity is always obtained from the server-verified session. Users with
 * both workspaces may choose either mode at sign-in; the selection controls
 * public employer-contact visibility for the authenticated session.
 */
export async function persistAccountAudienceForCurrentUser(
  requestedAudience: AccountAudience,
): Promise<AccountAudience> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error("The authenticated account could not be verified.", {
      cause: authError,
    });
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("status")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || profile?.status !== "active") {
    throw new Error("An active profile is required to persist account mode.", {
      cause: profileError,
    });
  }

  const { error: activationError } = await supabase.rpc(
    "activate_user_account_type",
    { _account_type: requestedAudience },
  );

  if (activationError) {
    if (!isMissingAccountWorkspaceRpc(activationError)) {
      throw new Error("The account workspace could not be activated or selected.", {
        cause: activationError,
      });
    }

    // Compatibility bridge for production deployments that are ahead of the
    // database migration. It keeps the legacy single-workspace experience
    // intact, but does not grant a second workspace or company membership.
    const serviceClient = createSupabaseServiceClient();
    const { data: updatedProfile, error: updateError } = await serviceClient
      .from("profiles")
      .update({ account_audience: requestedAudience })
      .eq("id", user.id)
      .select("account_audience")
      .maybeSingle();

    if (updateError || updatedProfile?.account_audience !== requestedAudience) {
      throw new Error("The legacy account mode could not be persisted.", {
        cause: updateError,
      });
    }
  }

  return requestedAudience;
}

/**
 * Creates the minimal candidate marker for a user who has explicitly entered
 * through the candidate registration/sign-in flow. The row is idempotent and
 * its owner is always derived from the verified server session. A dual-role
 * user may have both candidate and employer memberships; the active account
 * mode is what determines public contact visibility.
 */
export async function ensureCandidateProfileForCurrentUser(): Promise<void> {
  const user = await getCurrentUser();
  if (
    !user ||
    user.status !== "active" ||
    user.accountAudience !== "candidate"
  ) {
    throw new Error("An active candidate account is required.");
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("candidate_profiles")
    .upsert(
      { user_id: user.id },
      { onConflict: "user_id", ignoreDuplicates: true },
    );

  if (error) {
    throw new Error("The candidate profile could not be initialized.", {
      cause: error,
    });
  }
}

export const getCurrentUser = cache(
  async (): Promise<CurrentUserDTO | null> => {
    const supabase = await createSupabaseServerClient();
    let user:
      | Awaited<ReturnType<typeof supabase.auth.getUser>>["data"]["user"]
      | null = null;
    let authError:
      | Awaited<ReturnType<typeof supabase.auth.getUser>>["error"]
      | null = null;

    try {
      const result = await supabase.auth.getUser();
      user = result.data.user;
      authError = result.error;
    } catch (error) {
      if (isMissingOrUnauthenticatedAuthError(error)) {
        return null;
      }

      console.warn("Supabase auth session check failed; treating as unauthenticated.", error);
      return null;
    }

    if (authError) {
      if (isMissingOrUnauthenticatedAuthError(authError)) {
        return null;
      }

      console.warn("The session could not be verified; treating as unauthenticated.", authError);
      return null;
    }

    if (!user) return null;

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select(
        "id, display_name, locale, status, account_audience, avatar_url, given_name, family_name",
      )
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      throw new Error("The signed-in profile could not be loaded.", {
        cause: profileError,
      });
    }

    if (!profile) {
      throw new Error(
        "A signed-in user is missing the required profile record.",
      );
    }

    if (
      profile.status !== "active" &&
      profile.status !== "suspended" &&
      profile.status !== "closed"
    ) {
      throw new Error(
        "The signed-in profile has an unsupported account status.",
      );
    }
    if (!isAppLocale(profile.locale)) {
      throw new Error("The signed-in profile has an unsupported locale.");
    }

    return {
      id: profile.id,
      email: user.email ?? null,
      displayName: profile.display_name,
      locale: profile.locale,
      status: profile.status,
      accountAudience:
        profile.account_audience === "candidate" ||
        profile.account_audience === "employer"
          ? profile.account_audience
          : null,
      avatarUrl: profile.avatar_url,
      givenName: profile.given_name,
      familyName: profile.family_name,
      signInMethods: readSignInMethods(user.app_metadata),
      emailConfirmed: Boolean(user.email_confirmed_at),
    };
  },
);

export async function getSignedInAuthDestination(
  fallbackAudience: AccountAudience,
  locale: AppLocale,
): Promise<string | null> {
  const user = await getCurrentUser();
  if (!user) return null;

  const workspaces = await getUserAccountWorkspaces();
  const selectedAudience =
    user.accountAudience && workspaces.active.includes(user.accountAudience)
      ? user.accountAudience
      : workspaces.active.includes(fallbackAudience)
        ? fallbackAudience
        : workspaces.active[0];

  return selectedAudience
    ? resolveAuthDestination(selectedAudience, locale)
    : null;
}

export const requireAuthenticatedUser = cache(
  async (options?: { audience?: "employer" | "candidate" }): Promise<CurrentUserDTO> => {
    const user = await getCurrentUser();

    if (!user) {
      const path = options?.audience ? `/login?audience=${options.audience}` : "/login";
      return redirectLocalized(path);
    }
    if (user.status !== "active") {
      redirect(`${getLocalePrefix(user.locale)}/login?error=account`);
    }

    if (!options?.audience) return user;

    const workspaces = await getUserAccountWorkspaces();
    const requestedAudience = options.audience;
    const selectedAudience =
      user.accountAudience && workspaces.active.includes(user.accountAudience)
        ? user.accountAudience
        : null;

    if (!workspaces.active.includes(requestedAudience)) {
      if (selectedAudience) {
        redirect(resolveAuthDestination(selectedAudience, user.locale));
      }
      redirectLocalized(`/register?audience=${requestedAudience}&error=workspace`);
    }

    if (selectedAudience && selectedAudience !== requestedAudience) {
      redirect(resolveAuthDestination(selectedAudience, user.locale));
    }

    if (!selectedAudience) {
      const effectiveAudience = await persistAccountAudienceForCurrentUser(requestedAudience);
      return { ...user, accountAudience: effectiveAudience };
    }

    return user;
  },
);

export async function getCandidateWorkspace(): Promise<{
  user: CurrentUserDTO;
  profile: CandidateProfileWorkspaceValues;
}> {
  const user = await requireAuthenticatedUser({ audience: "candidate" });
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("candidate_profiles")
    .select(
      "headline, location, skills, experience, education, languages, certifications, summary, links, phone, job_type_preference, workplace_mode_preference, availability, visibility",
    )
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    throw new Error("The candidate profile could not be loaded.", {
      cause: error,
    });
  }

  const profile = candidateProfileSchema.safeParse({
    phone: data?.phone ?? "",
    jobTypePreference: data?.job_type_preference?.[0] ?? "",
    workplaceModePreference: data?.workplace_mode_preference?.[0] ?? "",
    availability: data?.availability ?? "",
    headline: data?.headline ?? "",
    location: data?.location ?? "",
    skillsText: (data?.skills ?? []).join("\n"),
    experience: data?.experience ?? [],
    education: data?.education ?? [],
    languages: data?.languages ?? [],
    certifications: data?.certifications ?? [],
    summary: data?.summary ?? "",
    // Raw CV text is transient and is deliberately never read from the database.
    cvFullText: null,
    links: data?.links ?? [],
  });

  if (!profile.success) {
    throw new Error("The candidate profile contains invalid stored data.", {
      cause: profile.error,
    });
  }

  return {
    user,
    profile: {
      phone: profile.data.phone,
      jobTypePreference: profile.data.jobTypePreference,
      workplaceModePreference: profile.data.workplaceModePreference,
      availability: profile.data.availability,
      headline: profile.data.headline,
      location: profile.data.location,
      skills: profile.data.skillsText,
      experience: profile.data.experience,
      education: profile.data.education,
      languages: profile.data.languages,
      certifications: profile.data.certifications,
      summary: profile.data.summary,
      cvFullText: profile.data.cvFullText ?? null,
      links: profile.data.links,
      visibility: data?.visibility === "public" ? "public" : "private",
    },
  };
}

/**
 * Thrown when a signed-in, active user lacks the requested platform role.
 * Page components catch this to render an explicit "admin permission required"
 * warning instead of silently redirecting to the home page.
 */
export class AdminRoleRequiredError extends Error {
  constructor() {
    super("Platform administrator role is required.");
    this.name = "AdminRoleRequiredError";
  }
}

export async function requirePlatformRole(
  role: PlatformRole,
): Promise<CurrentUserDTO> {
  const user = await requireAuthenticatedUser();
  if (!(await hasAssignedPlatformRole(role))) throw new AdminRoleRequiredError();

  const supabase = await createSupabaseServerClient();
  const { data: hasRole, error } = await supabase.rpc("has_platform_role", {
    _role: role,
  });

  if (error) {
    throw new Error("The required platform permission could not be verified.", {
      cause: error,
    });
  }

  if (!hasRole) {
    redirect(`${getLocalePrefix(user.locale)}/admin/packages?mfa=required`);
  }

  return user;
}

export async function hasAssignedPlatformRole(
  role: PlatformRole,
): Promise<boolean> {
  const user = await getCurrentUser();
  if (!user || user.status !== "active") return false;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id)
    .eq("role", role)
    .maybeSingle();

  if (error) {
    throw new Error("The assigned platform role could not be verified.", {
      cause: error,
    });
  }
  return data !== null;
}

export async function getPlatformAdminMfaStatus(): Promise<{
  user: CurrentUserDTO;
  aal2: boolean;
  verifiedTotpFactorId: string | null;
}> {
  const user = await requireAuthenticatedUser();
  if (!(await hasAssignedPlatformRole("platform_admin"))) return redirectLocalized("/");

  const supabase = await createSupabaseServerClient();
  const [
    { data: assurance, error: assuranceError },
    { data: factors, error: factorsError },
  ] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);

  if (assuranceError) {
    throw new Error(
      "The administrator assurance level could not be verified.",
      {
        cause: assuranceError,
      },
    );
  }
  if (factorsError) {
    throw new Error("The administrator MFA factors could not be loaded.", {
      cause: factorsError,
    });
  }

  return {
    user,
    aal2: assurance.currentLevel === "aal2",
    verifiedTotpFactorId:
      factors.totp.find((factor) => factor.status === "verified")?.id ?? null,
  };
}
