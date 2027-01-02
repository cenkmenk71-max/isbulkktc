const QA_SUPABASE_URL = "https://ihvbtzadkvchgafzaoqm.supabase.co";
const QA_APP_URL = "https://isbulkktc-qa.muhammedali-kahraman.workers.dev";
const PRODUCTION_SUPABASE_URL = "https://uwmhquvzbilbfzdrlxmb.supabase.co";
const PRODUCTION_APP_URL = "https://isbulkktc.com";
const LOCAL_SUPABASE_URL = "http://127.0.0.1:54321";
const LOCAL_PREVIEW_URL = "http://127.0.0.1:4173";

const stagingForbiddenSecrets = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "CRON_SECRET",
  "NOTIFICATION_CRON_SECRET",
  "CANDIDATE_JOB_ANNOUNCEMENTS_CRON_SECRET",
  "PUSH_CRON_SECRET",
  "RESEND_API_KEY",
  "RESEND_WEBHOOK_SECRET",
  "ENGAGEMENT_CRON_SECRET",
  "MARKETING_CRON_SECRET",
  "ENGAGEMENT_UNSUBSCRIBE_SECRET",
  "SUPPORT_AI_API_KEY",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "VAPID_PRIVATE_KEY",
  "META_WHATSAPP_ACCESS_TOKEN",
  "META_WHATSAPP_APP_SECRET",
  "META_WHATSAPP_VERIFY_TOKEN",
];

const localAuditOnlySecrets = new Set([
  "SUPABASE_SERVICE_ROLE_KEY",
  "PUSH_CRON_SECRET",
  "VAPID_PRIVATE_KEY",
]);

function reject(message) {
  console.error(`Cloudflare build environment rejected: ${message}`);
  process.exit(1);
}

function requireExact(name, expected) {
  if (process.env[name] !== expected) {
    reject(`${name} must target the approved ${process.env.BUILD_ENVIRONMENT} environment.`);
  }
}

function hasValue(name) {
  return typeof process.env[name] === "string" && process.env[name].trim().length > 0;
}

const environment = process.env.BUILD_ENVIRONMENT;
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const appUrl = process.env.APP_URL ?? "";
const publicAppUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
const auditMode = process.env.ISBULKKTC_CLOUDFLARE_AUDIT === "1";

if (environment === "production") {
  if (auditMode || process.env.ISBULKKTC_CLOUDFLARE_E2E === "1") {
    reject("local audit flags are not allowed in a Production build.");
  }
  requireExact("NEXT_PUBLIC_SUPABASE_URL", PRODUCTION_SUPABASE_URL);
  requireExact("APP_URL", PRODUCTION_APP_URL);
  requireExact("NEXT_PUBLIC_APP_URL", PRODUCTION_APP_URL);
  console.log("Cloudflare Production build target verified.");
  process.exit(0);
}

if (environment !== "staging") {
  reject("BUILD_ENVIRONMENT must be exactly 'staging' or 'production'.");
}

if (supabaseUrl === QA_SUPABASE_URL) {
  if (auditMode || process.env.ISBULKKTC_CLOUDFLARE_E2E === "1") {
    reject("local audit flags cannot be used with the remote QA Supabase project.");
  }
  requireExact("APP_URL", QA_APP_URL);
  requireExact("NEXT_PUBLIC_APP_URL", QA_APP_URL);
  for (const name of stagingForbiddenSecrets) {
    if (hasValue(name)) reject(`${name} is forbidden in a remote QA Worker build.`);
  }
  console.log("Cloudflare QA target and Production-secret boundary verified.");
  process.exit(0);
}

if (supabaseUrl !== LOCAL_SUPABASE_URL) {
  reject("a staging build must use the isolated QA Supabase project or the local audit Supabase instance.");
}
if (!auditMode) {
  reject("the local Supabase target is permitted only with ISBULKKTC_CLOUDFLARE_AUDIT=1.");
}
requireExact("APP_URL", LOCAL_PREVIEW_URL);
requireExact("NEXT_PUBLIC_APP_URL", LOCAL_PREVIEW_URL);
if (process.env.ISBULKKTC_CLOUDFLARE_E2E === "1" && !auditMode) {
  reject("the local Worker E2E profile requires the explicit audit flag.");
}
for (const name of stagingForbiddenSecrets) {
  if (hasValue(name) && !localAuditOnlySecrets.has(name)) {
    reject(`${name} is not permitted in the local Worker audit environment.`);
  }
}
console.log("Isolated local Worker audit target and ephemeral test-secret allowlist verified.");
