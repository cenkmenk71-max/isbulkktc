import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

import {
  defaultChannelTolerance,
  defaultMaxDiffPixelRatio,
  localePrefix,
  visualShots,
} from "../visual/support/shots";

/**
 * The shot list and the committed baselines are two hand-maintained sets that
 * have to agree, and nothing checked that they did. The browser runner that
 * would notice is CI-**advisory** (`continue-on-error` in `ci.yml`), so a shot
 * added without a baseline — or a baseline left behind after a shot is renamed —
 * was invisible to every gate that can fail a merge. That is the same silent
 * drift the visual layer exists to catch, one level up.
 *
 * These assertions run in the fast unit gate, so the two sets cannot diverge
 * without a red check. The rules are the ones the runner assumes:
 *   - every shot resolves to a baseline file, and every baseline to a shot;
 *   - names are unique (the name is the baseline file name);
 *   - the route matches the locale (`tr` is unprefixed, the rest carry a prefix);
 *   - the thresholds may only stay or shrink, never widen to silence a change.
 */

const baselinesDirectory = new URL("../visual/baselines/", import.meta.url);
const locales = ["tr", "en", "ru", "el", "fa", "de", "he"];

function baselineNames(): string[] {
  return readdirSync(baselinesDirectory)
    .filter((file) => /\.(png|webp)$/.test(file))
    .map((file) => file.replace(/\.(png|webp)$/, ""))
    .sort();
}

test("every shot has a committed baseline in its declared format and every baseline a shot", () => {
  const shots = visualShots.map((shot) => shot.name).sort();
  const baselines = baselineNames();
  const files = readdirSync(baselinesDirectory);

  const withoutBaseline = shots.filter((name) => !baselines.includes(name));
  const orphaned = baselines.filter((name) => !shots.includes(name));
  const wrongFormat = visualShots
    .filter((shot) => !files.includes(`${shot.name}.${shot.baselineFormat ?? "png"}`))
    .map((shot) => `${shot.name}.${shot.baselineFormat ?? "png"}`);

  assert.deepEqual(
    withoutBaseline,
    [],
    `shots with no baseline at tests/visual/baselines/: ${withoutBaseline.join(", ")}`,
  );
  assert.deepEqual(
    orphaned,
    [],
    `baselines with no shot in support/shots.ts (rename or delete them): ${orphaned.join(", ")}`,
  );
  assert.deepEqual(
    wrongFormat,
    [],
    `shots with no baseline in their declared encoding: ${wrongFormat.join(", ")}`,
  );
});

test("shot names are unique, because the name is the baseline file name", () => {
  const names = visualShots.map((shot) => shot.name);
  const duplicates = names.filter((name, index) => names.indexOf(name) !== index);
  assert.deepEqual(duplicates, [], `duplicate shot names: ${duplicates.join(", ")}`);
});

test("the login shot masks the Turnstile widget and its provider-owned iframe", () => {
  const loginShot = visualShots.find((shot) => shot.name === "login-form");

  assert.ok(loginShot, "the login form must remain in the visual matrix");
  assert.ok(
    loginShot.maskSelectors?.includes(".editorial-turnstile"),
    "the app-owned Turnstile wrapper must be hidden for component-only capture",
  );
  assert.ok(
    loginShot.maskSelectors?.includes('iframe[src*="challenges.cloudflare.com"]'),
    "the provider-owned iframe must also be hidden when it escapes the wrapper",
  );
});

test("visual capture masks provider-rendered Turnstile UI without blocking the iframe", () => {
  const runner = readFileSync(new URL("../visual/run-visual.ts", import.meta.url), "utf8");
  assert.match(runner, /mask:\s*masks/);
  assert.match(runner, /maskColor:\s*"#fbf8f3"/);
  assert.match(runner, /page\.locator\(selector\)/);
  assert.doesNotMatch(runner, /route\.abort\(["']blockedbyclient["']\)/);
  assert.doesNotMatch(runner, /context\.route\(["']https:\/\/challenges\.cloudflare\.com/);
});

test("every shot is complete and its locale is one the site ships", () => {
  for (const shot of visualShots) {
    assert.ok(shot.name.trim(), "a shot needs a name");
    assert.ok(shot.selector.trim(), `${shot.name} needs a selector`);
    assert.ok(shot.note.trim(), `${shot.name} needs a note for the PR table`);
    assert.ok(
      locales.includes(shot.locale),
      `${shot.name} has locale "${shot.locale}", which is not a shipped locale`,
    );
  }
});

test("a shot's route carries exactly its locale's prefix", () => {
  for (const shot of visualShots) {
    const prefix = localePrefix(shot.locale);
    assert.ok(shot.path.startsWith("/"), `${shot.name} path must be absolute: ${shot.path}`);

    if (prefix === "") {
      // The default locale is unprefixed: it must not accidentally carry a prefix.
      assert.equal(
        /^\/(en|ru|el|fa|de)(\/|$)/.test(shot.path),
        false,
        `${shot.name} is the default locale but its path is prefixed: ${shot.path}`,
      );
    } else {
      assert.ok(
        shot.path === prefix || shot.path.startsWith(`${prefix}/`),
        `${shot.name} (${shot.locale}) path "${shot.path}" does not start with "${prefix}"`,
      );
    }
  }
});

test("the diff thresholds may only stay or shrink, never widen", () => {
  // A ratchet, not a snapshot: widening either value is how a real regression is
  // silenced, so the ceiling is the documented default. Lowering it is fine.
  assert.ok(
    defaultMaxDiffPixelRatio <= 0.002,
    `defaultMaxDiffPixelRatio widened to ${defaultMaxDiffPixelRatio}; fix the render instead`,
  );
  assert.ok(
    defaultChannelTolerance <= 12,
    `defaultChannelTolerance widened to ${defaultChannelTolerance}; fix the render instead`,
  );

  // No shot may widen either threshold to accommodate a visual change.
  // Differences must be corrected in the render or captured in a reviewed
  // baseline; a large allowance is not a substitute for pixel evidence.
  for (const shot of visualShots) {
    assert.ok(
      (shot.maxDiffPixelRatio ?? defaultMaxDiffPixelRatio) <= defaultMaxDiffPixelRatio,
      `${shot.name} widens maxDiffPixelRatio to ${shot.maxDiffPixelRatio}`,
    );
    assert.ok(
      (shot.channelTolerance ?? defaultChannelTolerance) <= defaultChannelTolerance,
      `${shot.name} widens channelTolerance to ${shot.channelTolerance}`,
    );
  }
});


test("job-detail visual fixture keeps an absolute published date across seed regeneration", () => {
  const visualSlug = "source-iskibris-garson-pol-ay-investment-ltd";
  const fixedDate = "2026-12-11T00:00:00.000Z";
  const seedSql = readFileSync(
    new URL("../../supabase/seed-source-jobs.sql", import.meta.url),
    "utf8",
  );
  const generator = readFileSync(
    new URL("../../scripts/generate-source-job-seed.ts", import.meta.url),
    "utf8",
  );

  const slugPosition = seedSql.indexOf(`'${visualSlug}'`);
  assert.notEqual(slugPosition, -1, "the visual route's seed job must exist");
  const rowStart = seedSql.lastIndexOf("  (", slugPosition);
  const rowEnd = seedSql.indexOf("\n  )", slugPosition);
  assert.ok(rowStart >= 0 && rowEnd > rowStart, "the visual job tuple must be readable");
  const visualJobRow = seedSql.slice(rowStart, rowEnd);

  assert.ok(
    visualJobRow.includes(`'${fixedDate}'::timestamptz`),
    "the published timestamp must match the stable visual baseline date",
  );
  assert.doesNotMatch(
    visualJobRow,
    /pg_catalog\\.now\\(\\)\\s*-\\s*interval/,
    "the visual fixture must not use a relative publication date",
  );

  assert.ok(
    generator.includes(`const VISUAL_JOB_SLUG = "${visualSlug}";`),
    "the generator must identify the visual fixture",
  );
  assert.ok(
    generator.includes(`const VISUAL_JOB_PUBLISHED_AT = "${fixedDate}";`),
    "the generator must keep the same absolute timestamp",
  );
  assert.ok(
    generator.includes("jobPublishedAtExpression(job)"),
    "the generated SQL must use the stable visual timestamp helper",
  );
  assert.ok(
    generator.includes("published_at: jobPublishedAtValue(job)"),
    "the optional seed push must use the same stable timestamp",
  );
});
