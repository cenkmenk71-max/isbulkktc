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

build_environment="${BUILD_ENVIRONMENT:-staging}"
if [[ "$build_environment" == "production" && "${CF_DRY_RUN:-0}" != "1" ]]; then
  if [[ "${CF_ALLOW_PRODUCTION_DEPLOY:-0}" != "1" ]]; then
    echo "Production deploy is blocked. Set CF_ALLOW_PRODUCTION_DEPLOY=1 only after the release gates and rollback checks are approved." >&2
    exit 1
  fi
  if [[ "${APP_URL:-}" != "https://isbulkktc.com" || "${NEXT_PUBLIC_APP_URL:-}" != "https://isbulkktc.com" ]]; then
    echo "Production deploy requires APP_URL and NEXT_PUBLIC_APP_URL to equal https://isbulkktc.com." >&2
    exit 1
  fi
  bash scripts/cloudflare/validate-production-secrets.sh
fi

# The Cloudflare config selects separate Worker names and isolated KV key prefixes
# by BUILD_ENVIRONMENT. The KV namespace is provisioned only on a real deploy;
# --dry-run remains read-only. No R2 bucket or Durable Object is required.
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

# Always pass the secrets file, including an empty {} file. Cloudflare's
# cf deploy keeps existing secret_text bindings only when --secrets-file is
# supplied; omitting it can silently drop secrets added directly to the Worker.
# Values absent from this file are preserved from the previous Worker version.
args=(deploy --prebuilt --secrets-file "$secret_file")
if [[ "${CF_DRY_RUN:-0}" == "1" ]]; then
  args+=(--dry-run)
fi

node_modules/.bin/cf "${args[@]}"
