#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

: "${NEXT_PUBLIC_SUPABASE_URL:?NEXT_PUBLIC_SUPABASE_URL is required for the Worker build}"
: "${NEXT_PUBLIC_SUPABASE_ANON_KEY:?NEXT_PUBLIC_SUPABASE_ANON_KEY is required for the Worker build}"

export ISBULKKTC_CLOUDFLARE_WORKER_BUILD=1
export APP_URL="${APP_URL:-https://isbulkktc-qa.muhammedali-kahraman.workers.dev}"
export NEXT_PUBLIC_APP_URL="${NEXT_PUBLIC_APP_URL:-$APP_URL}"
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:-$NEXT_PUBLIC_SUPABASE_ANON_KEY}"
export BUILD_COMMIT_SHA="${WORKERS_CI_COMMIT_SHA:-${GITHUB_SHA:-${BUILD_COMMIT_SHA:-local}}}"
export BUILD_ENVIRONMENT="${BUILD_ENVIRONMENT:-${WORKERS_CI_BRANCH:-staging}}"

# The main application stays locked by bun.lock. Cloudflare-only tooling is
# installed without writing package.json, bun.lock, or package-lock.json.
bun install --frozen-lockfile
npm install   --no-save   --no-package-lock   --legacy-peer-deps   --no-audit   --no-fund   vinext@1.4.9   react-server-dom-webpack@19.3.1   @vinext/cloudflare@1.5.1   vite@8.4.6   @vitejs/plugin-react@6.4.0   @vitejs/plugin-rsc@0.5.41   @cloudflare/vite-plugin@2.2.3   vite-css-modules@1.16.1   postcss@8.5.35   cf@1.4.0

test -x node_modules/.bin/vite
test -x node_modules/.bin/cf

bun run build:vinext
