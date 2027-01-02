#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

# Never resolve or rewrite the application's bun.lock during Cloudflare setup.
bun install --frozen-lockfile

# Cloudflare-only toolchain. Pin every tool so a new release cannot silently
# change the Worker bundle or the framework adapter during deployment.
npm install \
  --no-save \
  --no-package-lock \
  --legacy-peer-deps \
  --no-audit \
  --no-fund \
  vinext@1.4.9 \
  react-server-dom-webpack@19.3.1 \
  @vinext/cloudflare@1.5.1 \
  vite@8.4.6 \
  @vitejs/plugin-react@6.4.0 \
  @vitejs/plugin-rsc@0.5.41 \
  @cloudflare/vite-plugin@2.2.3 \
  vite-css-modules@1.16.1 \
  postcss@8.5.35 \
  cf@1.4.0

test -x node_modules/.bin/vite
test -x node_modules/.bin/cf
