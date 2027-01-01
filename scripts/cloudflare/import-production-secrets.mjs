#!/usr/bin/env node
/**
 * Safely import the İşBul KKTC Production secret allowlist to Cloudflare.
 *
 * The source .env file and CLOUDFLARE_API_TOKEN remain on the operator's
 * trusted machine. Secret values are sent directly to Cloudflare's bulk
 * secrets endpoint and are never printed, committed, or uploaded to ChatGPT.
 *
 * Usage:
 *   node scripts/cloudflare/import-production-secrets.mjs <vercel-production-env-file>
 *   node scripts/cloudflare/import-production-secrets.mjs <file> --apply
 *
 * Dry-run is the default. The Worker name and account are intentionally fixed.
 */
import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { pathToFileURL } from "node:url";

export const PRODUCTION_SUPABASE_REF = "uwmhquvzbilbfzdrlxmb";
export const CLOUDFLARE_ACCOUNT_ID = "3c5da834cbce438ed52c44ae6aade4cf";
export const WORKER_NAME = "isbulkktc";

export const REQUIRED_SECRETS = Object.freeze([
  "SUPABASE_SERVICE_ROLE_KEY",
  "CRON_SECRET",
  "ENGAGEMENT_CRON_SECRET",
  "MARKETING_CRON_SECRET",
  "RESEND_API_KEY",
  "RESEND_WEBHOOK_SECRET",
]);

export const OPTIONAL_SECRETS = Object.freeze([
  "SUPPORT_AI_API_KEY",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "PUSH_CRON_SECRET",
  "NOTIFICATION_CRON_SECRET",
  "CANDIDATE_JOB_ANNOUNCEMENTS_CRON_SECRET",
  "ENGAGEMENT_UNSUBSCRIBE_SECRET",
  "VAPID_PRIVATE_KEY",
]);

const ALL_SECRET_NAMES = Object.freeze([
  ...REQUIRED_SECRETS,
  ...OPTIONAL_SECRETS,
]);

function parseSupabaseServiceRoleKey(value) {
  if (/^sb_secret_[A-Za-z0-9_-]+$/.test(value)) {
    return { format: "secret-key", role: null, ref: null };
  }

  const parts = value.split(".");
  if (
    parts.length !== 3 ||
    !/^eyJ[A-Za-z0-9_-]+$/.test(parts[0]) ||
    !/^[A-Za-z0-9_-]+$/.test(parts[1])
  ) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY has an unsupported Supabase key format.",
    );
  }

  let claims;
  try {
    claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not a valid JWT payload.");
  }

  if (claims.role !== "service_role") {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY does not contain the service_role claim.",
    );
  }

  return {
    format: "legacy-jwt",
    role: claims.role,
    ref: typeof claims.ref === "string" ? claims.ref : null,
  };
}

/**
 * Validate and select only approved Production secrets.
 * No non-secret variables or unrelated .env entries are returned.
 */
export function buildProductionSecretPayload(env) {
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  if (typeof supabaseUrl !== "string" || !supabaseUrl) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is missing from the source env file.");
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(supabaseUrl);
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is not a valid URL.");
  }

  const expectedHost = `${PRODUCTION_SUPABASE_REF}.supabase.co`;
  if (
    parsedUrl.protocol !== "https:" ||
    parsedUrl.hostname !== expectedHost ||
    parsedUrl.pathname !== "/" ||
    parsedUrl.search ||
    parsedUrl.hash
  ) {
    throw new Error(
      `Source env is not pinned to the İşBul Production Supabase ref ${PRODUCTION_SUPABASE_REF}.`,
    );
  }

  const missing = REQUIRED_SECRETS.filter(
    (name) => typeof env[name] !== "string" || env[name].length === 0,
  );
  if (missing.length) {
    throw new Error(
      `Required Production secrets are missing: ${missing.join(", ")}.`,
    );
  }

  const supabaseKey = parseSupabaseServiceRoleKey(
    env.SUPABASE_SERVICE_ROLE_KEY,
  );
  if (supabaseKey.ref && supabaseKey.ref !== PRODUCTION_SUPABASE_REF) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY belongs to a different Supabase project ref.",
    );
  }

  if (!/^re_[A-Za-z0-9_-]+$/.test(env.RESEND_API_KEY)) {
    throw new Error("RESEND_API_KEY does not match the expected Resend key format.");
  }
  if (!/^whsec_[A-Za-z0-9_-]+$/.test(env.RESEND_WEBHOOK_SECRET)) {
    throw new Error(
      "RESEND_WEBHOOK_SECRET does not match the expected Svix/Resend format.",
    );
  }

  const vapidPublic = env.VAPID_PUBLIC_KEY ?? "";
  const vapidPrivate = env.VAPID_PRIVATE_KEY ?? "";
  if (Boolean(vapidPublic) !== Boolean(vapidPrivate)) {
    throw new Error(
      "VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be supplied together or both omitted.",
    );
  }

  const secrets = {};
  for (const name of ALL_SECRET_NAMES) {
    const value = env[name];
    if (typeof value === "string" && value.length > 0) {
      secrets[name] = {
        name,
        type: "secret_text",
        text: value,
      };
    }
  }

  return {
    secrets,
    names: Object.keys(secrets),
    requiredCount: REQUIRED_SECRETS.length,
    optionalCount: Object.keys(secrets).filter(
      (name) => OPTIONAL_SECRETS.includes(name),
    ).length,
    vapidConfigured: Boolean(vapidPublic && vapidPrivate),
    supabaseKeyFormat: supabaseKey.format,
  };
}

async function cloudflareRequest(path, token, init = {}) {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4${path}`,
    {
      ...init,
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    },
  );

  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(`Cloudflare API returned HTTP ${response.status} with a non-JSON response.`);
  }

  if (!response.ok || body.success !== true) {
    const errors = Array.isArray(body.errors)
      ? body.errors.map((item) => `${item.code ?? "API"}: ${item.message ?? "request failed"}`)
      : [];
    throw new Error(
      `Cloudflare API rejected the request (HTTP ${response.status}): ${errors.join("; ") || "unspecified API error"}.`,
    );
  }

  return body.result;
}

export async function uploadProductionSecrets({
  secrets,
  token,
  fetchSecrets = cloudflareRequest,
}) {
  if (typeof token !== "string" || token.length === 0) {
    throw new Error("CLOUDFLARE_API_TOKEN is required for --apply.");
  }

  const basePath = `/accounts/${CLOUDFLARE_ACCOUNT_ID}/workers/scripts/${WORKER_NAME}/secrets`;
  // Verify target Worker access before changing anything.
  await fetchSecrets(basePath, token);

  const result = await fetchSecrets(`${basePath}-bulk`, token, {
    method: "PATCH",
    headers: { "Content-Type": "application/merge-patch+json" },
    body: JSON.stringify({ secrets }),
  });
  const returnedNames = new Set(
    Object.keys(result ?? {}),
  );

  // Read only secret metadata after upload. The API must not return values here.
  const listed = await fetchSecrets(basePath, token);
  const listedNames = new Set(
    Array.isArray(listed) ? listed.map((item) => item.name) : [],
  );
  const missing = Object.keys(secrets).filter(
    (name) => !returnedNames.has(name) && !listedNames.has(name),
  );
  if (missing.length) {
    throw new Error(
      `Cloudflare did not confirm these secret bindings: ${missing.join(", ")}.`,
    );
  }

  return Object.keys(secrets);
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const fromProcess = args.includes("--from-process");
  const file = args.find((arg) => !arg.startsWith("--"));
  if (!fromProcess && !file) {
    throw new Error(
      "Usage: node scripts/cloudflare/import-production-secrets.mjs --from-process [--apply] OR <env-file> [--apply]",
    );
  }
  if (fromProcess && file) {
    throw new Error("Use either --from-process or an env file, not both.");
  }

  // --from-process is the preferred mode with vercel env run: values are
  // passed straight into this process and are never written to a plaintext file.
  const env = fromProcess
    ? process.env
    : parseEnv(await readFile(file, "utf8"));
  const payload = buildProductionSecretPayload(env);

  if (!apply) {
    console.log(
      [
        `Dry-run passed for Worker ${WORKER_NAME}.`,
        `Required bindings present: ${payload.requiredCount}.`,
        `Optional bindings present: ${payload.optionalCount}.`,
        `VAPID pair: ${payload.vapidConfigured ? "complete" : "not supplied"}.`,
        `Bindings selected: ${payload.names.join(", ")}.`,
        "No values were printed and no Cloudflare change was made.",
        "Add --apply only after reviewing the target and required bindings.",
      ].join("\n"),
    );
    return;
  }

  const token = process.env.CLOUDFLARE_API_TOKEN;
  const uploaded = await uploadProductionSecrets({
    secrets: payload.secrets,
    token,
  });
  console.log(
    `Verified ${uploaded.length} Production secret bindings on Worker ${WORKER_NAME}: ${uploaded.join(", ")}. No values were printed.`,
  );
}

const entrypoint = process.argv[1]
  ? pathToFileURL(process.argv[1]).href
  : null;
if (entrypoint === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Production secret import failed.");
    process.exitCode = 1;
  });
}
