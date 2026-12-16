import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const nextConfig = readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8");
const packageJson = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as { dependencies: { next: string } };

function versionAtLeast(actual: string, required: [number, number, number]): boolean {
  const match = actual.match(/(\d+)\.(\d+)\.(\d+)/);
  assert.ok(match, "the Next.js dependency must pin a parseable version");
  const current = [Number(match[1]), Number(match[2]), Number(match[3])];

  for (let index = 0; index < required.length; index += 1) {
    if (current[index] > required[index]) return true;
    if (current[index] < required[index]) return false;
  }

  return true;
}

test("Vercel native Skew Protection uses a supported Next.js version without overriding its deployment ID", () => {
  assert.ok(
    versionAtLeast(packageJson.dependencies.next, [14, 1, 4]),
    "Vercel's built-in Next.js Skew Protection requires Next.js 14.1.4 or newer",
  );
  assert.doesNotMatch(
    nextConfig,
    /^\s*deploymentId\s*:/m,
    "do not replace Vercel's platform-managed deployment ID with a custom dpl_-prefixed value",
  );
});
