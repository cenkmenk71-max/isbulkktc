#!/usr/bin/env bash
set -Eeuo pipefail

# Supabase image pulls can take tens of seconds. A process may claim the local
# ports after the workflow's early cleanup but before the containers are
# created. Retry exactly once after removing only Supabase containers and
# releasing the full reserved local Supabase port range (54320-54327,
# including Inbucket on 54324).
args=("$@")

start_stack() {
  bun run db:start -- "${args[@]}"
}

if start_stack; then
  exit 0
fi

echo "::warning::Supabase did not start on the first attempt; cleaning its local containers and ports before one retry."

docker ps -a -q --filter "name=supabase_" | xargs -r docker rm -f || true
sudo fuser -k 54320/tcp 54321/tcp 54322/tcp 54323/tcp 54324/tcp 54325/tcp 54326/tcp 54327/tcp 2>/dev/null || true
sleep 2

start_stack
