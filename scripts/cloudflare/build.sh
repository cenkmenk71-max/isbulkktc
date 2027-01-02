#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

: "${NEXT_PUBLIC_SUPABASE_URL:?NEXT_PUBLIC_SUPABASE_URL is required for the Worker build}"
: "${NEXT_PUBLIC_SUPABASE_ANON_KEY:?NEXT_PUBLIC_SUPABASE_ANON_KEY is required for the Worker build}"

export ISBULKKTC_CLOUDFLARE_WORKER_BUILD=1
# Cloudflare Workers Build runners expose cache ancestors whose ownership/mode
# fails SWC's native-addon cache validation. This is limited to this isolated
# build container; SWC still verifies the addon payload and cache contents.
# Never set this in the deployed Worker runtime.
export SWC_NATIVE_BINDING_CACHE_SKIP_SECURITY_CHECK=1
export APP_URL="${APP_URL:-https://isbulkktc-qa.muhammedali-kahraman.workers.dev}"
export NEXT_PUBLIC_APP_URL="${NEXT_PUBLIC_APP_URL:-$APP_URL}"
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:-$NEXT_PUBLIC_SUPABASE_ANON_KEY}"
export BUILD_COMMIT_SHA="${WORKERS_CI_COMMIT_SHA:-${GITHUB_SHA:-${BUILD_COMMIT_SHA:-local}}}"
export BUILD_ENVIRONMENT="${BUILD_ENVIRONMENT:-${WORKERS_CI_BRANCH:-staging}}"

# Validate environment identity and secret separation before installing tools
# or compiling any server bundle. QA builds are never allowed to inherit
# Production-only credentials; only the explicitly marked local audit build
# may use the disposable local Supabase service key and generated push test keys.
node scripts/cloudflare/validate-build-environment.mjs

if [[ ! -x node_modules/.bin/vite || ! -x node_modules/.bin/cf ]]; then
  bash scripts/cloudflare/install-tools.sh
fi

bun run build:vinext
