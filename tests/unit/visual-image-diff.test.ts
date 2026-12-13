import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import sharp from "sharp";
import { diffRgba, renderDiff, type RawImage } from "../visual/support/image-diff";
import { visualShots } from "../visual/support/shots";
const visualRunner = readFileSync(new URL("../visual/run-visual.ts", import.meta.url), "utf8");

/**
 * The visual layer's diff engine is the one part that decides pass/fail, so it
 * is exercised here in the fast unit gate. The browser-driven runner in
 * `tests/visual/**` is a required CI gate; this file protects the
 * threshold arithmetic in the fast gate, independent of that run.
 */

/** A fixed RGBA raster, built directly so the test never needs an image codec. */
function solid(
  width: number,
  height: number,
  rgba: [number, number, number, number],
): RawImage {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgba[0];
    data[i + 1] = rgba[1];
    data[i + 2] = rgba[2];
    data[i + 3] = rgba[3];
  }
  return { data, width, height, channels: 4 };
}

test("identical rasters report zero changed pixels", () => {
  const image = solid(10, 10, [12, 34, 56, 255]);
  const result = diffRgba(image, image, 0);
  assert.equal(result.diffPixels, 0);
  assert.equal(result.ratio, 0);
  assert.equal(result.totalPixels, 100);
});

test("a per-channel delta within tolerance is not counted", () => {
  const baseline = solid(10, 10, [100, 100, 100, 255]);
  const actual = solid(10, 10, [108, 100, 100, 255]);
  const result = diffRgba(actual, baseline, 12);
  assert.equal(result.diffPixels, 0, "8 < 12 must be ignored");
});

test("a per-channel delta beyond tolerance is counted", () => {
  const baseline = solid(10, 10, [100, 100, 100, 255]);
  const actual = solid(10, 10, [113, 100, 100, 255]);
  const result = diffRgba(actual, baseline, 12);
  assert.equal(result.diffPixels, 100, "13 > 12 must count every pixel");
  assert.equal(result.ratio, 1);
});

test("alpha-only differences count when they exceed tolerance", () => {
  const baseline = solid(4, 4, [0, 0, 0, 255]);
  const actual = solid(4, 4, [0, 0, 0, 200]);
  const result = diffRgba(actual, baseline, 12);
  assert.equal(result.diffPixels, 16);
});

test("the ratio is the fraction of changed pixels", () => {
  // 4x1: two pixels move, two stay.
  const baseline = solid(4, 1, [0, 0, 0, 255]);
  const actual = solid(4, 1, [0, 0, 0, 255]);
  actual.data[0] = 255; // pixel 0 red channel
  actual.data[4] = 255; // pixel 1 red channel
  const result = diffRgba(actual, baseline, 0);
  assert.equal(result.diffPixels, 2);
  assert.equal(result.ratio, 0.5);
});

test("a dimension change is a hard failure, not a small diff", () => {
  const baseline = solid(10, 10, [0, 0, 0, 255]);
  const actual = solid(10, 11, [0, 0, 0, 255]);
  assert.throws(
    () => diffRgba(actual, baseline, 12),
    /image dimensions differ: actual 10x11 vs baseline 10x10/,
  );
});

test("the diff image marks every pixel diffRgba counts, alpha included", async () => {
  // `renderDiff` is what a reviewer looks at on a failure, so it must agree
  // with the number printed beside it. It once tested RGB only, while
  // `diffRgba` counted alpha as well: an alpha-only regression was reported as
  // changed pixels but left dimmed in the diff image, so the artifact
  // contradicted the count. Both now share the same four-channel test.
  const baseline = solid(2, 1, [10, 20, 30, 255]);
  const actual = solid(2, 1, [10, 20, 30, 200]);

  const counted = diffRgba(actual, baseline, 12);
  assert.equal(counted.diffPixels, 2, "an alpha-only change counts");

  const png = await renderDiff(actual, baseline, 12);
  const { data, info } = await sharp(png)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 2);
  assert.equal(info.height, 1);
  for (let i = 0; i < data.length; i += 4) {
    assert.deepEqual(
      [data[i], data[i + 1], data[i + 2], data[i + 3]],
      [255, 0, 0, 255],
      "every counted pixel must be painted red",
    );
  }
});

test("the diff image dims pixels that are within tolerance", async () => {
  const baseline = solid(1, 1, [200, 200, 200, 255]);
  const actual = solid(1, 1, [205, 200, 200, 255]);

  assert.equal(diffRgba(actual, baseline, 12).diffPixels, 0);

  const png = await renderDiff(actual, baseline, 12);
  const { data } = await sharp(png)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  // 200 * 0.35 = 70, dimmed rather than red.
  assert.deepEqual([data[0], data[1], data[2]], [70, 70, 70]);
});

test("login visual shot masks the provider-owned Turnstile test iframe", () => {
  const loginShot = visualShots.find((shot) => shot.name === "login-form");
  assert.ok(loginShot, "login-form shot must exist");
  assert.ok(loginShot.maskSelectors?.includes(".editorial-turnstile"));
  assert.ok(loginShot.maskSelectors?.includes('iframe[src*="challenges.cloudflare.com"]'));
});


test("visual capture preserves Turnstile resources while masking provider-owned UI", () => {
  assert.equal(
    visualRunner.includes('context.route("https://challenges.cloudflare.com/**"'),
    false,
    "visual capture must not block Turnstile resources or change the page layout",
  );
  assert.equal(
    visualRunner.includes('route.abort("blockedbyclient")'),
    false,
    "visual capture must preserve the real provider widget lifecycle",
  );
  assert.ok(
    visualRunner.includes("mask: masks"),
    "provider-rendered UI must use Playwright's screenshot mask API",
  );
  assert.ok(
    visualRunner.includes('maskColor: "#fbf8f3"'),
    "masked provider UI must blend with the page surface",
  );
  assert.ok(
    visualRunner.includes("page.locator(selector)"),
    "masks must target rendered provider elements and iframes",
  );
  assert.ok(
    visualRunner.includes('.support-widget { visibility: hidden !important; }'),
    "the fixed support widget must be hidden before capture so it cannot obscure target content",
  );

  const jobDetailShot = visualShots.find((shot) => shot.name === "job-detail-card");
  assert.ok(jobDetailShot?.maskSelectors?.includes(".job-detail-facts > span:last-child"),
    "the now()-relative seeded publication date must be masked without hiding other job facts");

  const loginShot = visualShots.find((shot) => shot.name === "login-form");
  assert.ok(loginShot?.maskSelectors?.includes(".editorial-turnstile"));
  assert.ok(loginShot?.maskSelectors?.includes('iframe[src*="challenges.cloudflare.com"]'));

  const authE2E = readFileSync(new URL("../e2e/auth-flows.spec.ts", import.meta.url), "utf8");
  assert.ok(authE2E.includes("setLocalTurnstileToken"));
});
