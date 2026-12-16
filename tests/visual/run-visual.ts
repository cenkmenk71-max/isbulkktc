/**
 * Visual-regression runner.
 *
 * Captures the regions in `support/shots.ts` at device resolution and diffs the
 * raw pixels against the committed baselines with `sharp`. This is the method
 * `AGENTS.md` prescribes for a "no visual change" claim: a Playwright
 * `locator.screenshot` at `deviceScaleFactor: 2`, compared buffer-to-buffer, so
 * the result is a pixel count rather than an opinion.
 *
 * Usage:
 *   tsx tests/visual/run-visual.ts              # verify against baselines
 *   tsx tests/visual/run-visual.ts --update     # (re)write the baselines
 *
 * The target is `PLAYWRIGHT_BASE_URL` (default http://localhost:3000). It must
 * be a running production build: the dev overlay is a fixed element that lands
 * inside tall crops and is not part of the shipped UI.
 *
 * Wired into the `E2E (1/4)` CI job as a required release gate; missing baselines
 * and pixel or dimension changes fail. See `tests/visual/README.md`.
 */

import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";
import {
  defaultChannelTolerance,
  defaultMaxDiffPixelRatio,
  type VisualShot,
  visualShots,
} from "./support/shots";
import {
  diffRgba,
  readBaseline,
  renderDiff,
  toRgba,
  writeBaseline,
  writeArtifact,
} from "./support/image-diff";

const here = path.dirname(fileURLToPath(import.meta.url));
const baselineDirectory = path.join(here, "baselines");
const artifactDirectory = path.join(process.cwd(), "test-results", "visual");

const update = process.argv.includes("--update");
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const viewport = { width: 1280, height: 900 };
const deviceScaleFactor = 2;

// A visitor who has already answered the cookie notice. The notice itself is a
// fixed overlay with its own E2E spec; keeping it out of these crops removes a
// bottom-of-viewport element from regions that scroll past it. The small
// "settings" trigger that remains is masked in the screenshot.
const decidedConsentCookie = {
  name: "ib_consent",
  value: "0:0",
  url: baseURL,
};

async function assertShotContent(page: Page, shot: VisualShot): Promise<void> {
  const redFlags = [
    /gizliliği gözeten önizlemelerde/i,
    /kaynak ilanda/i,
    /resm[iî] iletişim sayfasıyla eşleş/i,
    /telefonla başvur/i,
    /harici kaynak/i,
  ];
  const visibleText = await page.locator("body").innerText();
  const redFlag = redFlags.find((pattern) => pattern.test(visibleText));
  if (redFlag) {
    throw new Error("public page contains internal or awkward copy: " + redFlag);
  }

  if (shot.name.startsWith("home-search")) {
    const search = page.locator(".home-job-search");
    if ((await search.locator("input").count()) < 1 || (await search.locator("select").count()) < 2) {
      throw new Error("homepage search controls are incomplete");
    }
    const previews = search.locator(".home-job-preview");
    const previewCount = await previews.count();
    for (let index = 0; index < previewCount; index += 1) {
      const preview = previews.nth(index);
      const title = (await preview.locator("h4").innerText()).trim();
      const company = (await preview.locator(".home-job-preview-company").innerText()).trim();
      if (!title || !company) {
        throw new Error("homepage preview must contain a job title and company name");
      }
      if ((await preview.locator("p").count()) !== 1) {
        throw new Error("homepage preview contains copy beyond the company name");
      }
    }
    if ((await search.locator(".home-job-preview-summary, .home-job-preview-facts").count()) > 0) {
      throw new Error("homepage preview exposes job summary or extra facts");
    }
    if (shot.locale === "fa" || shot.locale === "he") {
      const direction = await search.evaluate((element) => getComputedStyle(element).direction);
      if (direction !== "rtl") throw new Error("expected RTL search layout for " + shot.locale + ", received " + direction);
    }
  }

  if (shot.name === "jobs-card") {
    const card = page.locator(".jobs-card").first();
    if (!(await card.isVisible())) throw new Error("job card is not visible");
    const visibleType = await card.locator(".jobs-card-topline .jobs-card-type").count();
    const duplicateType = await card.locator(".jobs-card-facts .jobs-card-type").count();
    if (visibleType > 1 || duplicateType > 0) {
      throw new Error("job type is duplicated in the listing card");
    }
    if ((await card.locator(".jobs-card-facts").count()) !== 1) {
      throw new Error("job card facts are missing");
    }
    const title = (await card.locator("h3 a").innerText()).trim();
    const employer = (await card.locator(".jobs-company-link").innerText()).trim();
    const detailsHref = await card.locator(".jobs-details-link").getAttribute("href");
    if (!title || !employer || !detailsHref?.startsWith("/jobs/")) {
      throw new Error("job card must expose a real title, employer and internal details link");
    }
    const facts = (await card.locator(".jobs-card-facts").innerText()).trim();
    if (!facts) {
      throw new Error("job card must expose a location or workplace-mode fact");
    }
  }

  if (shot.name === "job-detail-card") {
    const card = page.locator(".job-detail-card");
    if (!(await card.isVisible())) throw new Error("job detail card is not visible");
    if ((await card.locator(".job-detail-badge").count()) > 0) {
      throw new Error("source-site metadata is visible on the public job detail");
    }
    if ((await card.locator(".job-detail-section--bullets").count()) < 2) {
      throw new Error("job duties and qualifications are not rendered as separate sections");
    }
    if ((await card.locator(".job-detail-list-item").count()) < 1) {
      throw new Error("structured job sections do not contain visible list items");
    }
    const sourceLinks = card.locator(".job-detail-source-link");
    for (let index = 0; index < (await sourceLinks.count()); index += 1) {
      const sourceLink = sourceLinks.nth(index);
      if ((await sourceLink.innerText()).trim()) {
        throw new Error("source links must remain icon-only without explanatory copy");
      }
      if (!(await sourceLink.getAttribute("aria-label"))) {
        throw new Error("icon-only source links need an accessible label");
      }
    }
    const lines = await card.locator(".job-detail-list-item").allInnerTexts();
    const normalized = lines.map((line) =>
      line.replace(/\s+/g, " ").trim().replace(/[.!?…]+$/, "").toLocaleLowerCase("tr"),
    );
    if (new Set(normalized).size !== normalized.length) {
      throw new Error("the public job detail repeats an identical list item");
    }
  }
}

function cropRgba(
  image: Awaited<ReturnType<typeof toRgba>>,
  crop: VisualShot["comparisonCrop"],
): Awaited<ReturnType<typeof toRgba>> {
  if (!crop) return image;
  const width = Math.min(image.width, crop.width ?? image.width);
  const height = Math.min(image.height, crop.height);
  const rowBytes = width * 4;
  const data = Buffer.alloc(rowBytes * height);
  for (let row = 0; row < height; row += 1) {
    const start = row * image.width * 4;
    image.data.copy(data, row * rowBytes, start, start + rowBytes);
  }
  return { width, height, channels: 4, data };
}

async function capture(browser: Browser, shot: VisualShot): Promise<Buffer> {
  const context = await browser.newContext({
    viewport: shot.captureViewport ?? viewport,
    deviceScaleFactor,
    // The reveal/tilt layer and the hero photo cycle all defer to this, so the
    // captured frame is the static one the accessibility suite also asserts.
    reducedMotion: "reduce",
  });
  await context.addCookies([decidedConsentCookie]);
  const page = await context.newPage();
  try {
    await page.goto(`${baseURL}${shot.path}`, { waitUntil: "load" });
    // A short, bounded network-idle wait: analytics beacons keep a connection
    // open indefinitely, so the default 30s timeout would stall every shot.
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
    // Fonts and images settle after `load`; without this the first capture of a
    // run can differ from the second by a glyph width. The image wait is bounded:
    // below-the-fold lazy images never fire `load`, so awaiting them all would
    // hang. The regions captured here are above or near the fold, so a short cap
    // is enough for their images to decode.
    //
    // `img.decode()` matters as much as `load`: the header uses `backdrop-filter`
    // over the hero photo, so a photo that has loaded but not decoded paints a
    // flat backdrop and moves ~2% of the header's pixels. Awaiting decode pins
    // the bitmap before the screenshot.
    await page.evaluate(async () => {
      const ready = Array.from(document.images).map(async (image) => {
        if (!image.complete) {
          await new Promise<void>((resolve) => {
            image.addEventListener("load", () => resolve(), { once: true });
            image.addEventListener("error", () => resolve(), { once: true });
          });
        }
        if (image.complete && image.naturalWidth > 0) {
          await image.decode().catch(() => {});
        }
      });
      await Promise.race([
        Promise.all([document.fonts.ready, ...ready]),
        new Promise<void>((resolve) => setTimeout(resolve, 3_000)),
      ]);
    });

    const target = page.locator(shot.selector).first();
    await target.waitFor({ state: "visible", timeout: 30_000 });
    await assertShotContent(page, shot);
    if (shot.captureViewport) {
      // The section now fits in the declared viewport. Pin its top edge at
      // viewport y=0 so changes above it cannot shift glyphs onto half pixels.
      const documentTop = await target.evaluate(
        (element) => element.getBoundingClientRect().top + window.scrollY,
      );
      await page.evaluate(
        (top) => window.scrollTo({ top, behavior: "instant" }),
        documentTop,
      );
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve()),
            ),
          ),
      );
      const geometry = await target.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return {
          top: rect.top,
          bottom: rect.bottom,
          viewportHeight: window.innerHeight,
        };
      });
      if (geometry.bottom - geometry.top > geometry.viewportHeight) {
        throw new Error(
          `capture viewport is too short for ${shot.name}: ${JSON.stringify(geometry)}`,
        );
      }

      // The page's preceding content can leave this section at a fractional
      // CSS-pixel origin even after scrollTo(documentTop): Chromium quantizes
      // the scroll position to layout units. Text antialiasing then changes
      // across the entire crop. Translate only the captured section by the
      // exact residual so its top edge lands at viewport y=0. This is a
      // screenshot-context adjustment; it does not touch application CSS or
      // the layout of any other element.
      const correction = -geometry.top;
      if (Math.abs(correction) > 0.001) {
        await target.evaluate((element, offset) => {
          // Relative positioning shifts paint without creating a transformed layer.
          element.style.position = "relative";
          element.style.top = offset + "px";
        }, correction);
      }
      const alignedGeometry = await target.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return {
          top: rect.top,
          bottom: rect.bottom,
          viewportHeight: window.innerHeight,
        };
      });
      if (
        Math.abs(alignedGeometry.top) > 0.01 ||
        alignedGeometry.bottom > alignedGeometry.viewportHeight
      ) {
        throw new Error(
          `capture origin could not be aligned for ${shot.name}: ${JSON.stringify(alignedGeometry)}`,
        );
      }
      console.log(
        `[visual-capture] ${shot.name}: originY=${alignedGeometry.top}, height=${alignedGeometry.bottom - alignedGeometry.top}, viewportHeight=${alignedGeometry.viewportHeight}, correctionY=${correction}`,
      );
    } else {
      await target.scrollIntoViewIfNeeded();
    }

    // The consent and support launchers are fixed page overlays. Hide them
    // exactly as in the approved baseline capture; do not let them overlap a
    // tall element crop or introduce a mask rectangle into unrelated UI.
    // Provider-owned Turnstile content is masked at the screenshot layer:
    // this hides its pixels without blocking or changing the iframe lifecycle.
    const maskSelectors = [...(shot.maskSelectors ?? [])];
    // Capture the resting UI, not a transient focus state left by browser
    // navigation or third-party scripts. Focus visibility remains covered by
    // the dedicated keyboard and accessibility tests.
    await page.evaluate(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
    });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const masks = maskSelectors.map((selector) => page.locator(selector));
    return await target.screenshot({
      mask: masks,
      maskColor: "#fbf8f3",
      style: ".consent-settings-trigger, .support-widget__launcher { visibility: hidden !important; }",
    });
  } finally {
    await context.close();
  }
}

function applyComparisonIgnoreRegions(
  image: Awaited<ReturnType<typeof toRgba>>,
  regions: VisualShot["comparisonIgnoreRegions"],
): Awaited<ReturnType<typeof toRgba>> {
  if (!regions?.length) return image;
  const data = Buffer.from(image.data);
  const mask = [251, 248, 243, 255] as const;

  for (const region of regions) {
    const left = Math.max(0, Math.floor(region.left));
    const top = Math.max(0, Math.floor(region.top));
    const right = Math.min(image.width, Math.ceil(region.left + region.width));
    const bottom = Math.min(image.height, Math.ceil(region.top + region.height));
    for (let y = top; y < bottom; y += 1) {
      for (let x = left; x < right; x += 1) {
        const offset = (y * image.width + x) * 4;
        data[offset] = mask[0];
        data[offset + 1] = mask[1];
        data[offset + 2] = mask[2];
        data[offset + 3] = mask[3];
      }
    }
  }

  return { ...image, data };
}

type Outcome = {
  shot: VisualShot;
  status: "pass" | "fail" | "created" | "missing";
  ratio?: number;
  diffPixels?: number;
  totalPixels?: number;
  detail?: string;
};

async function runShot(browser: Browser, shot: VisualShot): Promise<Outcome> {
  const baselineExtension = "png";
  const baselinePath = path.join(baselineDirectory, `${shot.name}.${baselineExtension}`);
  const actual = await capture(browser, shot);

  if (update) {
    await writeBaseline(baselinePath, actual);
    return { shot, status: "created" };
  }

  let baseline;
  try {
    baseline = await readBaseline(baselinePath);
  } catch {
    await writeArtifact(path.join(artifactDirectory, `${shot.name}.actual.png`), actual);
    return {
      shot,
      status: "missing",
      detail: `no baseline at tests/visual/baselines/${shot.name}.png — run with --update`,
    };
  }

  const actualRgba = await toRgba(actual);
  const tolerance = shot.channelTolerance ?? defaultChannelTolerance;
  const allowance = shot.maxDiffPixelRatio ?? defaultMaxDiffPixelRatio;
  const comparisonActual = applyComparisonIgnoreRegions(
    actualRgba,
    shot.comparisonIgnoreRegions,
  );
  const comparisonBaseline = applyComparisonIgnoreRegions(
    baseline,
    shot.comparisonIgnoreRegions,
  );
  const stableActual = cropRgba(comparisonActual, shot.comparisonCrop);
  const stableBaseline = cropRgba(comparisonBaseline, shot.comparisonCrop);

  // Written on every failure so a reviewer can compare actual vs baseline vs
  // diff without re-running the suite.
  const writeFailureArtifacts = async (diffPng?: Buffer) => {
    await Promise.all([
      writeArtifact(path.join(artifactDirectory, `${shot.name}.actual.png`), actual),
      writeArtifact(
        path.join(artifactDirectory, `${shot.name}.baseline.png`),
        await sharp(baseline.data, {
          raw: { width: baseline.width, height: baseline.height, channels: 4 },
        })
          .png()
          .toBuffer(),
      ),
      ...(diffPng
        ? [writeArtifact(path.join(artifactDirectory, `${shot.name}.diff.png`), diffPng)]
        : []),
    ]);
  };

  let diff;
  try {
    diff = diffRgba(stableActual, stableBaseline, tolerance);
  } catch (error) {
    // A changed capture size is a real layout regression, not harmless noise.
    // Never resize a screenshot to make it comparable: doing so can conceal
    // clipped content, altered spacing, or a broken responsive breakpoint.
    await writeFailureArtifacts();
    return {
      shot,
      status: "fail",
      detail: error instanceof Error ? error.message : String(error),
    };
  }

  if (diff.ratio <= allowance) {
    return {
      shot,
      status: "pass",
      ratio: diff.ratio,
      diffPixels: diff.diffPixels,
      totalPixels: diff.totalPixels,
    };
  }

  await writeFailureArtifacts(
    await renderDiff(stableActual, stableBaseline, tolerance),
  );

  return {
    shot,
    status: "fail",
    ratio: diff.ratio,
    diffPixels: diff.diffPixels,
    totalPixels: diff.totalPixels,
    detail: `${diff.diffPixels}/${diff.totalPixels} px (${(diff.ratio * 100).toFixed(3)}%) > ${(allowance * 100).toFixed(3)}%`,
  };
}

function printReport(outcomes: Outcome[]): void {
  console.log("");
  console.log(`Visual regression — ${baseURL} @ ${viewport.width}x${viewport.height} DPR${deviceScaleFactor}`);
  console.log(
    `mode: ${update ? "update (baselines written)" : "verify"} — ${outcomes.length} shots`,
  );
  console.log("");
  console.log(
    `${"shot".padEnd(20)}${"locale".padEnd(8)}${"result".padEnd(9)}diff`,
  );
  for (const outcome of outcomes) {
    const diff =
      outcome.ratio === undefined
        ? (outcome.detail ?? "")
        : `${(outcome.ratio * 100).toFixed(3)}% (${outcome.diffPixels}px)`;
    console.log(
      `${outcome.shot.name.padEnd(20)}${outcome.shot.locale.padEnd(8)}${outcome.status.padEnd(9)}${diff}`,
    );
  }
  console.log("");
}

async function main(): Promise<void> {
  await mkdir(baselineDirectory, { recursive: true });

  const browser = await chromium.launch({
    channel: "chrome",
    args: [
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
    ],
  });

  const outcomes: Outcome[] = [];
  try {
    for (const shot of visualShots) {
      try {
        outcomes.push(await runShot(browser, shot));
      } catch (error) {
        outcomes.push({
          shot,
          status: "fail",
          detail: error instanceof Error ? error.message.split("\n")[0] : String(error),
        });
      }
    }
  } finally {
    await browser.close();
  }

  printReport(outcomes);

  const failures = outcomes.filter(
    (outcome) => outcome.status === "fail" || outcome.status === "missing",
  );
  if (failures.length > 0) {
    console.log(
      `FAIL — ${failures.length}/${outcomes.length} shots changed. Artifacts in test-results/visual/.`,
    );
    process.exitCode = 1;
    return;
  }
  console.log(`PASS — ${outcomes.length}/${outcomes.length} shots match their baselines.`);
}

await main();
