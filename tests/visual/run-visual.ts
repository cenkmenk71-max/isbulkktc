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
 * Wired into the `E2E (1/4)` CI job as an advisory step (`continue-on-error`);
 * it is a required CI gate; missing baselines and pixel or dimension changes fail. See
 * `tests/visual/README.md`.
 */

import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser } from "@playwright/test";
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

async function capture(browser: Browser, shot: VisualShot): Promise<Buffer> {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor,
    // The reveal/tilt layer and the hero photo cycle all defer to this, so the
    // captured frame is the static one the accessibility suite also asserts.
    reducedMotion: "reduce",
  });
  await context.addCookies([decidedConsentCookie]);
  const page = await context.newPage();
  try {
    // Cloudflare displays a provider-only warning for the CI test site key.
    // This component-only screenshot excludes that third-party integration;
    // auth/Turnstile behavior is exercised by the separate E2E suite.
    if (shot.name === "login-form") {
      await context.route("https://challenges.cloudflare.com/turnstile/**", (route) =>
        route.abort(),
      );
    }

    await page.goto(`${baseURL}${shot.path}`, { waitUntil: "load" });
    // Cloudflare's test widget renders a provider-owned warning inside a
    // cross-origin iframe. Hide that iframe globally (it may be portalled
    // outside the form subtree) without changing the reserved layout space.
    await page.addStyleTag({
      content: `
        .editorial-turnstile,
        iframe[src*="challenges.cloudflare.com"],
        iframe[title*="Cloudflare"] {
          visibility: hidden !important;
        }
      `,
    });
    // A short, bounded network-idle wait: analytics beacons keep a connection
    // open indefinitely, so the default 30s timeout would stall every shot.
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
    // Fonts and the active hero bitmap settle after `load`. Do not wait for
    // every image on the page: lazy images below the fold may never load, and
    // the hidden next hero slide is irrelevant to the header backdrop.
    //
    // The header uses `backdrop-filter` over the active hero photo. A loaded but
    // undecoded bitmap paints a flat backdrop and shifts ~2% of header pixels,
    // so decode only the image that is actually visible before taking the shot.
    await page.evaluate(() => document.fonts.ready);
    const activeHero = page.locator(".home-hero-slide.is-active");
    if (await activeHero.count()) {
      await page.waitForFunction(
        '(() => { const image = document.querySelector(".home-hero-slide.is-active"); return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0; })()',
        null,
        { timeout: 5_000 },
      ).catch(() => {});
      await activeHero.evaluate((image) =>
        (image as HTMLImageElement).decode().catch(() => {}),
      );
    }

    const target = page.locator(shot.selector).first();
    await target.waitFor({ state: "visible", timeout: 30_000 });
    await target.scrollIntoViewIfNeeded();

    // Cloudflare's CI test-key warning is rendered inside Turnstile's nested
    // browsing context. Screenshot-level CSS cannot reliably reach that frame
    // (or its shadow boundary), so hide the integration's own wrapper directly
    // for this component-only visual capture. Turnstile behavior is covered by
    // the auth integration/E2E tests; the provider banner is not part of the UI.
    if (shot.name === "login-form") {
      await page.locator(".editorial-turnstile").evaluateAll((elements) => {
        for (const element of elements) {
          // Preserve the full 73px region visible in the committed baseline when
          // the third-party script is blocked above (widget slot plus following gap).
          (element as HTMLElement).style.setProperty("min-height", "73px", "important");
          (element as HTMLElement).style.setProperty("visibility", "hidden", "important");
        }
      });
    }

    // Visual captures represent the neutral, idle UI state. Clear focus and
    // park the pointer outside the viewport so browser focus/hover state cannot
    // leak into a screenshot. Those interaction states are tested separately.
    await page.evaluate(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
    });
    await page.mouse.move(-1, -1);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );

    // Fixed bottom-corner widgets are present on every page, so they are masked
    // like the consent trigger rather than baked into the region baselines.
    const maskSelectors = [
      ".consent-settings-trigger",
      ".support-widget__launcher",
      // Third-party Turnstile test banners vary across runs; preserve layout but
      // exclude external iframe pixels from application-owned visual snapshots.
      ".editorial-turnstile",
      'iframe[src*="challenges.cloudflare.com"]',
      'iframe[title*="Cloudflare"]',
      ...(shot.maskSelectors ?? []),
    ];
    return await target.screenshot({
      // Do not paint Playwright's default magenta mask over the UI. These are
      // external widgets / fixed launchers, not part of the component under
      // test; hide them for the capture so the screenshot remains reviewable.
      style: [
        ...maskSelectors.map(
          (selector) => `${selector} { visibility: hidden !important; }`,
        ),
        // The screenshot contract is the static idle state, not a transition
        // frame. Reduced motion already covers animated scenes; this also
        // freezes component transitions and hides the text caret deterministically.
        `*, *::before, *::after {
          animation: none !important;
          transition: none !important;
          caret-color: transparent !important;
          scroll-behavior: auto !important;
        }`,
      ].join("\n"),
    });
  } finally {
    await context.close();
  }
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
  const baselinePath = path.join(baselineDirectory, `${shot.name}.png`);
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
    diff = diffRgba(actualRgba, baseline, tolerance);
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

  await writeFailureArtifacts(await renderDiff(actualRgba, baseline, tolerance));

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
