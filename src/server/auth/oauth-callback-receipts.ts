import "server-only";

import { createSupabaseServiceClient } from "@/server/db/supabase-server";

export type OAuthCallbackFlow = "oauth" | "email" | "reset";
export type OAuthCallbackReceiptState =
  | "claimed"
  | "processing"
  | "completed"
  | "failed"
  | "blocked"
  | "missing_verifier";

type StoredReceiptState = Exclude<
  OAuthCallbackReceiptState,
  "claimed" | "missing_verifier"
>;

type ReceiptRow = {
  state: StoredReceiptState;
  updated_at: string;
  auth_flow: OAuthCallbackFlow;
  locale: "tr" | "en" | "ru" | "el" | "fa" | "de" | "he";
  audience: "candidate" | "employer";
};

const RECEIPT_TTL_MS = 24 * 60 * 60 * 1000;
const STALE_PROCESSING_MS = 2 * 60 * 1000;

async function readReceipt(
  supabase: ReturnType<typeof createSupabaseServiceClient>,
  flowId: string,
): Promise<ReceiptRow | null> {
  const { data, error } = await supabase
    .from("oauth_callback_receipts")
    .select("state, updated_at, auth_flow, locale, audience")
    .eq("flow_id", flowId)
    .maybeSingle();

  if (error) {
    throw new Error("OAuth callback receipt could not be read.", { cause: error });
  }

  return data as ReceiptRow | null;
}

/**
 * Atomically reserves a flow id before the one-time authorization code is
 * exchanged. Existing rows are checked before the verifier cookie so a valid
 * completed replay still works after Supabase has cleared that cookie.
 *
 * A caller may reserve a new flow only when its matching verifier cookie is
 * present. The receipt contains no authorization code, verifier, session,
 * access token, refresh token, e-mail, or user identifier.
 */
export async function claimOAuthCallbackReceipt(input: {
  flowId: string;
  flow: OAuthCallbackFlow;
  locale: "tr" | "en" | "ru" | "el" | "fa" | "de" | "he";
  audience: "candidate" | "employer";
  hasVerifierCookie: boolean;
}): Promise<OAuthCallbackReceiptState> {
  const supabase = createSupabaseServiceClient();
  const now = new Date();
  const nowIso = now.toISOString();

  const { error: cleanupError } = await supabase
    .from("oauth_callback_receipts")
    .delete()
    .lt("expires_at", nowIso);

  if (cleanupError) {
    throw new Error("Expired OAuth callback receipts could not be cleaned up.", {
      cause: cleanupError,
    });
  }

  const existing = await readReceipt(supabase, input.flowId);
  if (existing) {
    // The flow id is not an authorization grant. Bind its first reservation to
    // the callback's expected flow, locale and audience so a forged URL cannot
    // replay a receipt into a different auth path.
    if (
      existing.auth_flow !== input.flow ||
      existing.locale !== input.locale ||
      existing.audience !== input.audience
    ) {
      return "failed";
    }

    const updatedAt = Date.parse(existing.updated_at);
    if (
      existing.state === "processing" &&
      Number.isFinite(updatedAt) &&
      now.getTime() - updatedAt > STALE_PROCESSING_MS
    ) {
      const { error } = await supabase
        .from("oauth_callback_receipts")
        .update({
          state: "failed",
          updated_at: nowIso,
          expires_at: new Date(now.getTime() + RECEIPT_TTL_MS).toISOString(),
        })
        .eq("flow_id", input.flowId)
        .eq("state", "processing")
        .eq("updated_at", existing.updated_at);

      if (error) {
        throw new Error("A stale OAuth callback receipt could not be closed.", {
          cause: error,
        });
      }

      const latest = await readReceipt(supabase, input.flowId);
      return latest?.state ?? "failed";
    }

    return existing.state;
  }

  // A public flow id alone must not let an attacker reserve a real flow.
  if (!input.hasVerifierCookie) return "missing_verifier";

  const { error: insertError } = await supabase
    .from("oauth_callback_receipts")
    .insert({
      flow_id: input.flowId,
      auth_flow: input.flow,
      state: "processing",
      locale: input.locale,
      audience: input.audience,
      updated_at: nowIso,
      expires_at: new Date(now.getTime() + RECEIPT_TTL_MS).toISOString(),
    });

  if (!insertError) return "claimed";

  // Another callback may have inserted the same primary key after our read.
  if (insertError.code !== "23505") {
    throw new Error("OAuth callback flow could not be reserved.", {
      cause: insertError,
    });
  }

  const concurrent = await readReceipt(supabase, input.flowId);
  return concurrent?.state ?? "processing";
}

export async function waitForOAuthCallbackReceipt(
  flowId: string,
  timeoutMs = 8_000,
): Promise<StoredReceiptState> {
  const supabase = createSupabaseServiceClient();
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const receipt = await readReceipt(supabase, flowId);
    if (!receipt) return "failed";
    if (receipt.state !== "processing") return receipt.state;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  return "processing";
}

async function setReceiptState(
  flowId: string,
  state: "completed" | "failed" | "blocked",
): Promise<void> {
  const supabase = createSupabaseServiceClient();
  const now = new Date();

  const { error } = await supabase
    .from("oauth_callback_receipts")
    .update({
      state,
      updated_at: now.toISOString(),
      expires_at: new Date(now.getTime() + RECEIPT_TTL_MS).toISOString(),
    })
    .eq("flow_id", flowId);

  if (error) {
    throw new Error("OAuth callback receipt state could not be updated.", {
      cause: error,
    });
  }
}

export function completeOAuthCallbackReceipt(flowId: string): Promise<void> {
  return setReceiptState(flowId, "completed");
}

export function failOAuthCallbackReceipt(flowId: string): Promise<void> {
  return setReceiptState(flowId, "failed");
}


export function blockOAuthCallbackReceipt(flowId: string): Promise<void> {
  return setReceiptState(flowId, "blocked");
}
