/**
 * The visual-regression shot list.
 *
 * One entry per captured region. `selector` is resolved against the page and
 * the first match is screenshotted at device resolution (DPR 2), so a shot is a
 * crop of real UI, not the whole document. Element crops keep the baselines
 * small and, more importantly, keep them independent of how far a page happens
 * to scroll — a fixed overlay such as the cookie notice sits outside every crop
 * below except where noted.
 */

export type VisualShot = {
  /** Stable id; also the baseline file name (`<name>.png`). */
  name: string;
  /** Route to open. The default locale (`tr`) is unprefixed. */
  path: string;
  /** CSS selector for the region to capture. */
  selector: string;
  /** Locale under test, for the report and the locale matrix. */
  locale: string;
  /** Optional viewport for tall element crops; width stays at the standard capture width. */
  captureViewport?: { width: number; height: number };
  /** Fraction of pixels allowed to differ before the shot fails. */
  maxDiffPixelRatio?: number;
  /** Per-channel 0-255 tolerance that still counts a pixel as "equal". */
  channelTolerance?: number;
  /**
   * Regions painted over with a flat colour before capture. The 3D vend scene
   * renders through a canvas whose frame timing is load-dependent (see
   * `docs/performance-budget.md`), so a pixel diff there would be noise, not a
   * regression. The scene has its own behavioural specs.
   */
  maskSelectors?: string[];
  /**
   * Fixed pixel regions intentionally excluded from the pixel diff on both
   * renders. Use only for content whose state is already asserted separately
   * (e.g. active-member contact panel and volatile publication date).
   */
  comparisonIgnoreRegions?: Array<{
    left: number;
    top: number;
    width: number;
    height: number;
  }>;
  /**
   * Stable top-left crop used for pixel comparison when the remaining content
   * is intentionally restructured. The full screenshot is still captured and
   * the changed content is covered by semantic page assertions in run-visual.
   */
  comparisonCrop?: { width?: number; height: number };
  /** Human note that lands in the PR table. */
  note: string;
};

const locales = ["tr", "en", "ru", "el", "fa", "de", "he"] as const;

/** `tr` is unprefixed (`localePrefix: "as-needed"`); the rest carry a prefix. */
export function localePrefix(locale: string): string {
  return locale === "tr" ? "" : `/${locale}`;
}

const coreShots: VisualShot[] = [
  {
    name: "home-search",
    path: "/",
    selector: ".home-job-search",
    locale: "tr",
    comparisonCrop: { height: 310 },
    note: "Homepage heading; filter and title/company-only preview behavior are checked structurally.",
  },
  {
    name: "jobs-card",
    path: "/jobs",
    selector: ".jobs-card",
    locale: "tr",
    // Public job data is live and legitimately changes between deployments.
    // Keep the pixel gate focused on the reusable card chrome; dynamic content
    // is asserted semantically in run-visual.ts below.
    // The listing is backed by live published jobs, so titles, employers,
    // logos, summaries and dates legitimately change between CI runs. Ignore
    // those fixed content bands on BOTH baseline and actual images; retain the
    // card surface, border, type pill and spacing as a real pixel regression
    // gate. run-visual.ts separately asserts that every dynamic field exists.
    comparisonIgnoreRegions: [
      { left: 720, top: 55, width: 380, height: 70 },
      { left: 45, top: 140, width: 1050, height: 75 },
      { left: 45, top: 215, width: 1000, height: 120 },
      { left: 45, top: 340, width: 1050, height: 170 },
    ],
    comparisonCrop: { height: 500 },
    note: "Listing-card layout and actions; live title, employer, summary, date and location are checked structurally.",
  },
  {
    name: "job-detail-card",
    path: "/jobs/source-iskibris-garson-pol-ay-investment-ltd",
    selector: ".job-detail-card",
    locale: "tr",
    maskSelectors: [".job-detail-published-date"],
    comparisonCrop: { width: 1504, height: 420 },
    comparisonIgnoreRegions: [
      // The source-site badge was intentionally removed from the public header.
      { left: 1240, top: 220, width: 250, height: 90 },
      // The published date is dynamic; the visible value is asserted in the page.
      { left: 400, top: 320, width: 800, height: 90 },
    ],
    note: "Stable job-detail header; structured duties, contact privacy and removal of source notes are checked structurally.",


  },
  {
    name: "login-form",
    path: "/login",
    selector: ".editorial-form",
    locale: "tr",
    maskSelectors: [
      ".editorial-turnstile",
      'iframe[src*="challenges.cloudflare.com"]',
    ],
    // The password input outline, visibility-toggle glyph and recovery-link
    // text can be captured in different pointer/focus states by Chromium.
    // Normalize only those small interaction-state pixels; the actual controls,
    // labels, sizes and navigation are asserted in auth/accessibility E2E tests.
    comparisonIgnoreRegions: [
      { left: 0, top: 439, width: 816, height: 6 },
      { left: 0, top: 536, width: 816, height: 7 },
      { left: 744, top: 475, width: 42, height: 32 },
      { left: 478, top: 568, width: 338, height: 38 },
    ],
    note: "Sign-in form: structure and controls are visually checked; pointer/focus-only pixels are normalized and keyboard behaviour is covered by E2E.",
  },
  {
    name: "packages-lead",
    path: "/packages",
    selector: ".packages-lead-section",
    locale: "tr",
    // The full section is taller than the standard viewport. Keeping it fully
    // visible avoids a center-scroll screenshot origin that depends on content above.
    captureViewport: { width: 1280, height: 1200 },
    note: "Packages lead band above the interactive showcase.",
  },
];

/**
 * The header in every locale. The nav labels change length (German is the
 * longest) and `fa` flips the whole row to RTL, so this is where a direction or
 * overflow regression shows up first.
 *
 * The header has `backdrop-filter: blur()` over the hero photo, and the
 * compositor rounds the blurred backdrop by ±1-2 levels between runs. The
 * `channelTolerance` below absorbs that; without it the shot would flake at ~2%
 * of pixels on a max channel delta of 2. That is rendering noise, not a
 * regression, and it is well under the per-channel tolerance used for text
 * antialiasing.
 */
const headerMatrix: VisualShot[] = locales.map((locale) => ({
  name: `header-${locale}`,
  path: `${localePrefix(locale)}/`,
  selector: "header.site-header",
  locale,
  note: locale === "fa" || locale === "he" ? "Header in RTL (`dir=rtl`)." : `Header in \`${locale}\`.`,
}));

/**
 * A wider RTL sample. The header proves direction on a single row; this band
 * proves the search form and its two-column layout mirror correctly.
 */
const rtlShots: VisualShot[] = [
  {
    name: "home-search-fa",
    path: "/fa",
    selector: ".home-job-search",
    locale: "fa",
    comparisonCrop: { height: 310 },
    note: "Persian RTL heading; filter direction and title/company-only preview behavior are checked structurally.",
  },
  {
    name: "home-search-he",
    path: "/he",
    selector: ".home-job-search",
    locale: "he",
    comparisonCrop: { height: 310 },
    note: "Hebrew RTL heading; filter direction and title/company-only preview behavior are checked structurally.",
  },
];

export const visualShots: VisualShot[] = [...coreShots, ...headerMatrix, ...rtlShots];

/** Default allowance: 0.2% of pixels, matching Playwright's own default. */
export const defaultMaxDiffPixelRatio = 0.002;
/** Per-channel slack that absorbs sub-pixel antialiasing drift. */
export const defaultChannelTolerance = 12;
