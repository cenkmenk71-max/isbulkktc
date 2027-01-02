import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = async path => readFile(new URL(path, root), "utf8");

test("Cloudflare data caching uses Workers KV only, never R2 or a response CDN cache", async () => {
  const vite = await read("vite.config.ts");
  const config = await read("cloudflare.config.ts");
  assert.match(vite, /kvDataAdapter\(/);
  assert.match(vite, /cache:\s*\{\s*data:/s);
  assert.doesNotMatch(vite, /responseStoreAdapter|workersCacheCdnAdapter/);
  assert.match(config, /VINEXT_KV_CACHE:\s*bindings\.kv\(\)/);
  assert.doesNotMatch(config, /responseStore|createWorkersResponseStore|r2_bucket|Durable Object/i);
});

test("Worker Free CPU budget is explicitly capped at 10ms", async () => {
  const config = await read("cloudflare.config.ts");
  assert.match(config, /limits:\s*\{\s*cpuMs:\s*10\s*\}/);
});

test("session-bearing HTML remains private and is never made edge-cacheable", async () => {
  const next = await read("next.config.ts");
  assert.match(next, /private, no-cache, no-store, max-age=0, must-revalidate/);
});

test("deployment helpers contain no R2 bucket or Durable Object cache provisioning", async () => {
  const files = await Promise.all([
    read("scripts/cloudflare/deploy.sh"),
    read(".github/workflows/cloudflare-vinext-audit.yml"),
  ]);
  const source = files.join("\n");
  assert.doesNotMatch(source, /isbulkktc-next-cache|isbulkktc-qa-cache|createWorkersResponseStore|CACHE_BODIES|CACHE_METADATA/);
  assert.match(source, /VINEXT_KV_CACHE/);
});
