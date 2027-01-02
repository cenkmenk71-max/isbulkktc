#!/usr/bin/env bash
set -Eeuo pipefail

# Supabase startup pulls several images from public registries. CI can receive
# transient registry throttling while Database, E2E and Cloudflare audit jobs
# start local stacks concurrently. Retry with bounded exponential backoff, and
# release only Supabase containers plus the documented reserved port block.
args=("$@")
max_attempts=3
backoff_seconds=15

start_stack() {
  bun run db:start -- "${args[@]}"
}

for ((attempt = 1; attempt <= max_attempts; attempt++)); do
  if start_stack; then
    exit 0
  fi

  if ((attempt == max_attempts)); then
    echo "::error::Supabase did not start after ${max_attempts} attempts." >&2
    exit 1
  fi

  echo "::warning::Supabase startup failed (attempt ${attempt}/${max_attempts}); cleaning its containers and ports, then retrying after ${backoff_seconds}s."
  docker ps -a -q --filter "name=supabase_" | xargs -r docker rm -f || true
  sudo fuser -k 54320/tcp 54321/tcp 54322/tcp 54323/tcp 54324/tcp 54325/tcp 54326/tcp 54327/tcp 2>/dev/null || true
  sleep "$backoff_seconds"
  backoff_seconds=$((backoff_seconds * 2))
done
