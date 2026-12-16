"use server";

import { createSupabaseServerClient } from "@/server/db/supabase-server";

export type CandidateJobEmailPreferenceResult =
  | { ok: true; enabled: boolean }
  | { ok: false; enabled: false };

function firstRow(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) {
    const row = value[0];
    return row && typeof row === "object" ? row as Record<string, unknown> : null;
  }
  return value && typeof value === "object"
    ? value as Record<string, unknown>
    : null;
}

/**
 * Read the independent email-announcement preference. The database RPC binds
 * the operation to auth.uid() and requires an active candidate workspace.
 * Push preferences are intentionally not consulted.
 */
export async function getCandidateJobEmailPreference(): Promise<CandidateJobEmailPreferenceResult> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { ok: false, enabled: false };

    const { data, error } = await supabase.rpc(
      "get_my_candidate_job_email_preference",
    );
    if (error) {
      console.error("Candidate job-email preference could not be loaded.", {
        code: error.code,
      });
      return { ok: false, enabled: false };
    }

    const row = firstRow(data);
    return { ok: true, enabled: row?.enabled === true };
  } catch (error) {
    console.error("Candidate job-email preference lookup failed.", {
      error: error instanceof Error ? error.name : "unknown_error",
    });
    return { ok: false, enabled: false };
  }
}

/**
 * Explicit opt-in/out action. The database writes a versioned consent event,
 * verifies candidate workspace ownership, and never accepts a user id.
 */
export async function setCandidateJobEmailPreference(
  enabled: boolean,
): Promise<CandidateJobEmailPreferenceResult> {
  if (typeof enabled !== "boolean") {
    return { ok: false, enabled: false };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { ok: false, enabled: false };

    const { data, error } = await supabase.rpc(
      "set_my_candidate_job_email_preference",
      { _enabled: enabled },
    );
    if (error) {
      console.error("Candidate job-email preference could not be saved.", {
        code: error.code,
      });
      return { ok: false, enabled: false };
    }

    const row = firstRow(data);
    if (!row || typeof row.enabled !== "boolean" || row.enabled !== enabled) {
      return { ok: false, enabled: false };
    }

    return { ok: true, enabled: row.enabled };
  } catch (error) {
    console.error("Candidate job-email preference update failed.", {
      error: error instanceof Error ? error.name : "unknown_error",
    });
    return { ok: false, enabled: false };
  }
}
