#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

if [[ ! -d .cloudflare/output/v1 ]]; then
  echo "Cloudflare Build Output is missing. Run scripts/cloudflare/build.sh first." >&2
  exit 1
fi

if [[ ! -x node_modules/.bin/cf ]]; then
  echo "The pinned Cloudflare CLI is missing. Run scripts/cloudflare/install-tools.sh first." >&2
  exit 1
fi

# This Worker must never be attached to production hostnames or routes.
# Cloudflare config deliberately publishes only isbulkktc-qa on workers.dev.
secret_file="$(mktemp "$ROOT_DIR/.cf-deploy-secrets.XXXXXX.json")"
cleanup() {
  rm -f "$secret_file"
}
trap cleanup EXIT

node --input-type=module - "$secret_file" <<'NODE'
import { writeFile } from "node:fs/promises";

const [, , path] = process.argv;
const names = [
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
const secrets = {};
for (const name of names) {
  const value = process.env[name];
  if (typeof value === "string" && value.length > 0) {
    secrets[name] = value;
  }
}
await writeFile(path, JSON.stringify(secrets), { mode: 0o600 });
NODE

secret_count="$(node --input-type=module - "$secret_file" <<'NODE'
import { readFile } from "node:fs/promises";
const [, , path] = process.argv;
const values = JSON.parse(await readFile(path, "utf8"));
process.stdout.write(String(Object.keys(values).length));
NODE
)"

args=(deploy --prebuilt)
if [[ "${CF_DRY_RUN:-0}" == "1" ]]; then
  args+=(--dry-run)
fi
if [[ "$secret_count" -gt 0 ]]; then
  args+=(--secrets-file "$secret_file")
fi

node_modules/.bin/cf "${args[@]}"
