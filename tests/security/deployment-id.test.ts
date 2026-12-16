import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const nextConfig = readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8");

test("Next.js client assets and Server Actions carry the deployment's own version id", () => {
  assert.match(
    nextConfig,
    /deploymentId:\s*process\.env\.VERCEL_DEPLOYMENT_ID\s*\?\?\s*process\.env\.NEXT_DEPLOYMENT_ID/,
  );
});
