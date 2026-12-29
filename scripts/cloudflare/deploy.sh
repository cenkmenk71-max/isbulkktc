#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

if [[ ! -d .cloudflare/output/v1 ]]; then
  echo "Cloudflare Build Output is missing. Run scripts/cloudflare/build.sh first." >&2
  exit 1
fi

if [[ ! -x node_modules/.bin/cf ]]; then
  echo "The pinned Cloudflare CLI is missing. Run scripts/cloudflare/build.sh first." >&2
  exit 1
fi

# cf reads secret values from a local JSON file. Build secrets are injected
# by Workers Builds, copied into a mode-0600 temporary file, and never logged
# or committed. Files are removed even when deployment fails.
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
  "PUSH_CRON_SECRET",
  "RESEND_API_KEY",
  "VAPID_PRIVATE_KEY",
  "WHATSAPP_ACCESS_TOKEN",
  "WHATSAPP_APP_SECRET",
  "TURNSTILE_SECRET_KEY",
  "STRIPE_SECRET_KEY",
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

if [[ "$secret_count" -gt 0 ]]; then
  node_modules/.bin/cf deploy --prebuilt --secrets-file "$secret_file"
else
  node_modules/.bin/cf deploy --prebuilt
fi
