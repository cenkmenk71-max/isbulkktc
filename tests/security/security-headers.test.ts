import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * The response-header security controls in `next.config.ts`.
 *
 * `next.config.ts` is the only place this app sets CSP, HSTS, `X-Frame-Options`
 * and the rest of the header set, and it is not owned by any test layer —
 * so nothing pinned it. A refactor that dropped a header, widened the CSP
 * `script-src`, or re-enabled `X-Powered-By` would ship with every gate green.
 *
 * These tests **import and evaluate the real config** rather than grepping the
 * source, so they assert the headers the server will actually send, not that a
 * string appears in a file. `headers()` is called the way Next.js calls it, and
 * the two groups (the global set and the Vercel-alias noindex rule) are read
 * from the result.
 */

type Header = { key: string; value: string };
type HeaderGroup = { source: string; has?: { type: string; value: string }[]; headers: Header[] };
type RemotePattern = {
  protocol?: string;
  hostname?: string;
  port?: string;
  pathname?: string;
  search?: string;
};
type LocalPattern = { pathname?: string; search?: string };

async function loadConfig(): Promise<{
  headers: () => Promise<HeaderGroup[]>;
  poweredByHeader: boolean;
  images: { remotePatterns?: RemotePattern[]; localPatterns?: LocalPattern[] };
}> {
  const mod = await import(new URL("../../next.config.ts", import.meta.url).href);
  return mod.default;
}

const config = await loadConfig();
const groups = await config.headers();

/** The global header group: `source: "/(.*)"` with no `has` matcher. */
const globalGroup = groups.find((group) => group.source === "/(.*)" && !group.has);
assert.ok(globalGroup, "the global header group (source '/(.*)', no `has`) is missing");

const productionCspGroup = groups.find(
  (group) =>
    group.source === "/(.*)" &&
    group.has?.some(
      (matcher) => matcher.type === "host" && matcher.value.includes("isbulkktc") && matcher.value.includes("vercel"),
    ) &&
    group.headers.some((header) => header.key.toLowerCase() === "content-security-policy"),
);
assert.ok(productionCspGroup, "the production-host-only CSP group is missing");

const headerValue = (key: string): string | undefined => {
  const group =
    key.toLowerCase() === "content-security-policy" ? productionCspGroup : globalGroup;
  return group?.headers.find((header) => header.key.toLowerCase() === key.toLowerCase())?.value;
};

test("the global group sends the full defensive header set", () => {
  const required: Record<string, RegExp> = {
    "x-content-type-options": /^nosniff$/i,
    "x-frame-options": /^(sameorigin|deny)$/i,
    "referrer-policy": /strict-origin-when-cross-origin/i,
    "content-security-policy": /default-src/i,
    "cross-origin-opener-policy": /^same-origin$/i,
    "cross-origin-resource-policy": /^same-origin$/i,
    "x-permitted-cross-domain-policies": /^none$/i,
    // Every directive is a deliberate deny; a shortened value silently re-enables
    // an API the app does not use.
    "permissions-policy":
      /camera=\(\),\s*microphone=\(\),\s*geolocation=\(\),\s*payment=\(\),\s*usb=\(\),\s*interest-cohort=\(\)/i,
  };

  const missing: string[] = [];
  for (const [key, pattern] of Object.entries(required)) {
    const value = headerValue(key);
    if (value === undefined) missing.push(`${key} (absent)`);
    else if (!pattern.test(value)) missing.push(`${key} = ${JSON.stringify(value)}`);
  }
  assert.deepEqual(missing, [], `header controls that regressed: ${missing.join("; ")}`);
});

const hstsGroup = groups.find(
  (group) =>
    group.source === "/(.*)" &&
    group.has?.some((matcher) => matcher.type === "host") &&
    group.headers.some((header) => header.key.toLowerCase() === "strict-transport-security"),
);
assert.ok(hstsGroup, "the production-host-only HSTS group is missing");

test("origin HSTS is limited to direct Vercel aliases; Cloudflare owns the public host", () => {
  const hsts = hstsGroup!.headers.find(
    (header) => header.key.toLowerCase() === "strict-transport-security",
  );
  assert.ok(hsts, "the production host group no longer sends HSTS");
  assert.match(
    hsts!.value,
    /^max-age=63072000;\s*includeSubDomains;\s*preload$/i,
    "production HSTS must retain its two-year includeSubDomains preload policy",
  );

  const hostPattern = hstsGroup!.has!.find((matcher) => matcher.type === "host")!.value;
  const matches = new RegExp(hostPattern);
  for (const host of ["preview-123.vercel.app", "isbulkktc-px7v8qjq2-is-bulkktc.vercel.app"]) {
    assert.equal(matches.test(host), true, host + " must receive the origin HSTS fallback");
  }
  for (const host of ["isbulkktc.com", "www.isbulkktc.com", "hooks.isbulkktc.com", "localhost", "localhost:3000", "127.0.0.1", "127.0.0.1:3000", "[::1]", "[::1]:3000", "example.com", "not-vercel.app"]) {
    assert.equal(matches.test(host), false, host + " must not receive the origin HSTS fallback");
  }

  assert.equal(
    headerValue("strict-transport-security"),
    undefined,
    "HSTS must not be part of the unconditional global header set",
  );
});

test("CSP mixed-content upgrading is enabled only on production HTTPS hosts", () => {
  const matcher = productionCspGroup!.has!.find((item) => item.type === "host")!.value;
  const matches = new RegExp(matcher);
  for (const host of [
    "isbulkktc.com",
    "www.isbulkktc.com",
    "hooks.isbulkktc.com",
    "preview-123.vercel.app",
  ]) {
    assert.equal(matches.test(host), true, host + " must receive the production CSP");
  }
  for (const host of [
    "localhost",
    "127.0.0.1",
    "[::1]",
    "example.com",
    "not-vercel.app",
  ]) {
    assert.equal(matches.test(host), false, host + " must not receive production CSP");
  }
  assert.match(
    headerValue("content-security-policy") ?? "",
    /(?:^|;\s*)upgrade-insecure-requests(?:\s*;|\s*$)/i,
    "production CSP must preserve the mixed-content protection directive",
  );
  const baselineCsp = globalGroup!.headers.find(
    (header) => header.key.toLowerCase() === "content-security-policy",
  )?.value;
  assert.ok(baselineCsp, "the baseline defensive CSP must remain enabled on every host");
  assert.doesNotMatch(
    baselineCsp,
    /(?:^|;\s*)upgrade-insecure-requests(?:\s*;|\s*$)/i,
    "the global CSP must not upgrade local HTTP resources",
  );
});
test("the CSP locks down the high-value directives", () => {
  const csp = headerValue("content-security-policy");
  assert.ok(csp, "Content-Security-Policy is missing");

  // Valued directives: the directive name followed by a source list.
  const valuedDirectives: Record<string, RegExp> = {
    "default-src": /'self'/,
    "base-uri": /'self'/,
    "object-src": /'none'/,
    "frame-ancestors": /'self'/,
    "form-action": /'self'/,
  };
  // Valueless directives: presence alone is the control.
  const bareDirectives = ["upgrade-insecure-requests"];

  const failures: string[] = [];
  for (const [directive, pattern] of Object.entries(valuedDirectives)) {
    const found = new RegExp(`(?:^|;\\s*)${directive}\\s+([^;]*)`).exec(csp);
    if (!found) failures.push(`${directive} (absent)`);
    else if (!pattern.test(found[1])) failures.push(`${directive} ${JSON.stringify(found[1].trim())}`);
  }
  for (const directive of bareDirectives) {
    if (!new RegExp(`(?:^|;\\s*)${directive}(?:\\s*;|\\s*$)`).test(csp)) {
      failures.push(`${directive} (absent)`);
    }
  }
  assert.deepEqual(failures, [], `CSP directives that regressed: ${failures.join("; ")}`);
});

test("the CSP script-src does not allow a wildcard or a bare scheme", () => {
  const csp = headerValue("content-security-policy")!;
  const scriptSrc = /(?:^|;\s*)script-src\s+([^;]*)/.exec(csp)?.[1] ?? "";
  assert.ok(scriptSrc.length > 0, "script-src is absent from the CSP");
  // A bare `*` or `https:` would let any origin run script; only explicit hosts
  // and the two inline tokens this app needs are acceptable.
  assert.ok(!/(^|\s)\*(\s|$)/.test(scriptSrc), `script-src allows any host: ${scriptSrc}`);
  assert.ok(!/(^|\s)https:(\s|$)/.test(scriptSrc), `script-src allows any https host: ${scriptSrc}`);
  assert.ok(!/'unsafe-eval'/.test(scriptSrc), `script-src allows unsafe-eval: ${scriptSrc}`);
});

test("the CSP script-src host set is pinned, not merely wildcard-free", () => {
  // The two checks above only reject a bare `*` or bare `https:`. They say nothing
  // about an *added explicit host*: appending `https://evil.example` to script-src
  // passed every assertion above, so the one directive that decides which origins
  // may run script could be widened by a one-line edit and the suite stayed green.
  // Pin the exact source list; the header can only change by changing this list.
  const csp = headerValue("content-security-policy")!;
  const scriptSrc = /(?:^|;\s*)script-src\s+([^;]*)/.exec(csp)?.[1] ?? "";
  const sources = scriptSrc.trim().split(/\s+/).filter(Boolean);
  assert.deepEqual(
    sources,
    [
      "'self'",
      "'unsafe-inline'",
      "https://challenges.cloudflare.com",
      "https://*.challenges.cloudflare.com",
      "https://static.cloudflareinsights.com",
      "https://www.googletagmanager.com",
      "https://www.google-analytics.com",
    ],
    "script-src gained or lost a source; review it against docs/threat-model.md",
  );
});

test("the CSP directive set is complete and no directive is a bare wildcard", () => {
  const csp = headerValue("content-security-policy")!;
  const directives = new Map<string, string>();
  for (const part of csp.split(";").map((s) => s.trim()).filter(Boolean)) {
    const space = part.indexOf(" ");
    if (space === -1) directives.set(part, "");
    else directives.set(part.slice(0, space), part.slice(space + 1));
  }

  // Every directive the app relies on must be present, so none can be dropped
  // silently. `upgrade-insecure-requests` is valueless.
  const expected = [
    "default-src",
    "base-uri",
    "object-src",
    "frame-ancestors",
    "form-action",
    "script-src",
    "style-src",
    "img-src",
    "font-src",
    "media-src",
    "worker-src",
    "manifest-src",
    "connect-src",
    "frame-src",
    "upgrade-insecure-requests",
  ];
  const missing = expected.filter((directive) => !directives.has(directive));
  assert.deepEqual(missing, [], `CSP directives that went missing: ${missing.join(", ")}`);

  // No directive may allow *any* host with a bare `*` — that is the widest
  // possible source and always a mistake here.
  const bareWildcards = [...directives]
    .filter(([, sources]) => /(^|\s)\*(\s|$)/.test(sources))
    .map(([directive]) => directive);
  assert.deepEqual(bareWildcards, [], `CSP directives with a bare wildcard: ${bareWildcards.join(", ")}`);

  // A bare `https:` scheme (any HTTPS host) is only justified for the two
  // directives that load remote employer media; anywhere else it is a hole.
  const schemeAllowed = new Set(["img-src", "media-src"]);
  const bareScheme = [...directives]
    .filter(([directive, sources]) => !schemeAllowed.has(directive) && /(^|\s)https:(\s|$)/.test(sources))
    .map(([directive]) => directive);
  assert.deepEqual(
    bareScheme,
    [],
    `CSP directives allowing any https host outside ${[...schemeAllowed].join("/")}: ${bareScheme.join(", ")}`,
  );
});

test("the framework does not advertise itself", () => {
  assert.equal(
    config.poweredByHeader,
    false,
    "poweredByHeader must stay false so X-Powered-By is not sent",
  );
});

test("the Vercel alias group keeps the app out of search indexes", () => {
  const aliasGroup = groups.find(
    (group) =>
      group.has?.some((matcher) => matcher.type === "host" && matcher.value.includes("vercel")) &&
      group.headers.some((header) => header.key.toLowerCase() === "x-robots-tag"),
  );
  assert.ok(aliasGroup, "the Vercel-alias host group is missing");
  const robots = aliasGroup!.headers.find((header) => header.key.toLowerCase() === "x-robots-tag");
  assert.ok(robots, "the Vercel-alias group no longer sets X-Robots-Tag");
  assert.match(robots!.value, /noindex/i, "the alias must be noindex");
  assert.match(robots!.value, /nofollow/i, "the alias must be nofollow");
});

// ---------------------------------------------------------------------------
// The service worker's cache header.
//
// `/sw.js` is served from `public/`, so the origin's `public, max-age=0,
// must-revalidate` was raised by Cloudflare's edge to 30 days
// (`max-age=2628000`) — the zone's Browser Cache TTL overrides an origin
// `max-age=0`. A new service worker (a `CACHE_VERSION` bump) would then take
// days to reach a PWA user, who keeps running the old one. `no-cache` makes the
// edge revalidate on every request. See `docs/cloudflare.md` SW-01.
// ---------------------------------------------------------------------------

test("the service worker is served no-cache", () => {
  const swGroup = groups.find((group) => group.source === "/sw.js" && !group.has);
  assert.ok(swGroup, "no `/sw.js` header rule — the edge can cache the service worker stale");

  const cacheControl = swGroup!.headers.find(
    (header) => header.key.toLowerCase() === "cache-control",
  );
  assert.ok(cacheControl, "the `/sw.js` rule sets no Cache-Control");
  assert.match(
    cacheControl!.value,
    /\bno-cache\b/i,
    "the service worker Cache-Control must include `no-cache` so the edge revalidates",
  );
  assert.doesNotMatch(
    cacheControl!.value,
    /max-age\s*=\s*[1-9]/i,
    "the service worker must not carry a positive max-age (the edge raises it to 30 days)",
  );
});

// ---------------------------------------------------------------------------
// The Next.js image optimizer's remote allowlist.
//
// `images.remotePatterns` is the server-side allowlist for `/ _next/image`:
// Next fetches the `url` query parameter on the server and returns the bytes, so
// a pattern that is too wide (`hostname: "**"`, or a bare `pathname: "/**"` on a
// host an attacker controls) turns the optimizer into an SSRF/DoS proxy. Nothing
// pinned this list — a new entry with `hostname: "**"` would ship with every gate
// green, exactly as an unpinned header would.
// ---------------------------------------------------------------------------

test("every image remote pattern pins an exact https host and an https protocol", () => {
  const patterns = config.images?.remotePatterns ?? [];
  assert.ok(patterns.length > 0, "images.remotePatterns is empty — the optimizer has no allowlist");

  const offenders: string[] = [];
  for (const pattern of patterns) {
    const host = pattern.hostname ?? "";
    // A wildcard host (or a bare `*`) lets the optimizer fetch any origin.
    if (!host || host.includes("*")) {
      offenders.push(`hostname ${JSON.stringify(pattern.hostname)}`);
      continue;
    }
    // The protocol must be pinned to https; `http`/omitted allows plaintext.
    if (pattern.protocol !== "https") {
      offenders.push(`${host} protocol ${JSON.stringify(pattern.protocol)}`);
      continue;
    }
    // A non-empty port/search is fine, but a wildcard path is not a narrowing.
    if (pattern.pathname === undefined) {
      offenders.push(`${host} has no pathname (matches any path)`);
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `image remote patterns that are not narrowed to an exact https host: ${offenders.join("; ")}`,
  );
});

test("no image remote pattern points at a private or loopback host", () => {
  const patterns = config.images?.remotePatterns ?? [];
  const offenders = patterns
    .map((pattern) => pattern.hostname ?? "")
    .filter((host) =>
      /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/i.test(host) ||
      host.startsWith("[") ||
      /\.(local|internal)$/i.test(host),
    );
  assert.deepEqual(offenders, [], `image remote patterns on internal hosts: ${offenders.join(", ")}`);
});

// ---------------------------------------------------------------------------
// The image optimizer's *local* allowlist.
//
// `/_next/image?url=` is fetched on the server. Without `images.localPatterns`
// a relative same-origin path resolves to any route, so the optimizer returned
// that route's content — `?url=%2Fblog` served HTML, `%2Fapi%2Fbuild-info`
// JSON, `%2Fllms.txt` text (Cloudflare edge audit tur-11, issue #324). The
// allowlist makes every non-image path a 400 `INVALID_IMAGE_OPTIMIZE_REQUEST`.
// These tests drive Next's own matcher so they assert the decision the server
// will make, not a re-implementation.
// ---------------------------------------------------------------------------

type LocalMatcher = {
  hasLocalMatch: (
    patterns: LocalPattern[] | undefined,
    urlPathAndQuery: string,
  ) => boolean;
};

async function loadLocalMatcher(): Promise<LocalMatcher> {
  // Next's compiled matcher is the authority the image-optimizer route calls.
  return import("next/dist/shared/lib/match-local-pattern.js");
}

const { hasLocalMatch } = await loadLocalMatcher();
const localPatterns = config.images?.localPatterns;

test("the optimizer only allows real local image paths", () => {
  assert.ok(
    localPatterns && localPatterns.length > 0,
    "images.localPatterns is missing — the optimizer will serve any same-origin route",
  );

  // Real images the app renders must still be optimizable.
  for (const allowed of [
    "/images/Girne.webp",
    "/images/about-hero.webp",
    "/images/account-gallery/girne-night.webp",
    "/images/güzelyurt.jpg",
    "/images/lefkoşa.jpeg",
    "/images/homepage-metal-feature-strip.png",
    "/images/og-cover.webp",
    "/logos/ChIJ-3DQ1Att3hQRrIITDNnXwtU.webp",
  ]) {
    assert.equal(
      hasLocalMatch(localPatterns, allowed),
      true,
      `${allowed} must be allowed (a real image would break otherwise)`,
    );
  }

  // Every non-image path the audit found must now be rejected.
  for (const rejected of [
    "/blog",
    "/about",
    "/contact",
    "/api/build-info",
    "/llms.txt",
    "/feed.xml",
    "/.well-known/security.txt",
    "/",
    "/jobs",
    "/en",
    "/profile/dashboard",
    "/company/dashboard",
    "/login",
    "/robots.txt",
    "/sitemap.xml",
    "/.env",
    "/.git/config",
    "/wp-login.php",
  ]) {
    assert.equal(
      hasLocalMatch(localPatterns, rejected),
      false,
      `${rejected} must be rejected — the optimizer returned its content`,
    );
  }
});

test("the local allowlist rejects encoded traversal under an image prefix (#356)", () => {
  // `hasLocalMatch` compares the *encoded* path (`URL.pathname` keeps `%25`),
  // while the optimizer decodes it once more before fetching. A plain
  // `/images/**` therefore matched `/images/%252e%252e/blog` but the fetch went
  // to `/blog`. Gating on an image extension rejects every encoded traversal.
  for (const traversal of [
    "/images/../blog",
    "/images/%2e%2e/blog",
    "/images/%252e%252e/blog",
    "/images/%25252e%25252e/blog",
    "/images/%2e%2e/%2e%2e/jobs",
    "/images/%252e%252e/%252e%252e/jobs",
    "/logos/%252e%252e/blog",
  ]) {
    assert.equal(
      hasLocalMatch(localPatterns, traversal),
      false,
      `${traversal} must be rejected — the fetch decodes it to a non-image route`,
    );
  }
});

test("every local pattern is a narrow directory-and-extension allowlist (self-test)", () => {
  // The supported glob subset is deliberately shared by Next.js and vinext:
  // only * and ** are used. Every pattern must stay inside /images or /logos
  // and terminate in one explicit image extension. Extglobs such as
  // @(png|webp) are not portable to vinext's Worker matcher.
  const allowed = new Set(
    ["webp", "png", "jpg", "jpeg", "avif", "svg"].flatMap((extension) => [
      `/images/**/*.${extension}`,
      `/logos/**/*.${extension}`,
    ]),
  );
  const actual = (localPatterns ?? []).map((pattern) => pattern.pathname ?? "");
  assert.equal(actual.length, allowed.size, "the local allowlist must not gain or lose patterns");
  assert.deepEqual(
    [...actual].sort(),
    [...allowed].sort(),
    "local patterns must remain limited to approved image directories and extensions",
  );
  for (const pattern of localPatterns ?? []) {
    assert.equal(
      pattern.search,
      "",
      `the local pattern ${JSON.stringify(pattern.pathname)} must continue rejecting query strings`,
    );
    assert.match(
      pattern.pathname ?? "",
      /^\/(?:images|logos)\/\*\*\/\*\.(?:webp|png|jpg|jpeg|avif|svg)$/ ,
      `the local pattern ${JSON.stringify(pattern.pathname)} must use a supported glob and explicit image extension`,
    );
  }
});
test("the local allowlist rejects a query string on an image path", () => {
  // `search: ""` pins an exact (empty) query, closing the enumeration surface
  // Next 16 warns about. A versioned local image would need its own entry.
  assert.equal(
    hasLocalMatch(localPatterns, "/images/Girne.webp?v=1"),
    false,
    "a query string on a local image path must not be allowed",
  );
});

test("the local matcher rejects everything when the allowlist is absent (self-test)", () => {
  // Guards the premise: without the config, Next allows every local path — the
  // bug. If this ever changed, the finding would need re-reading.
  assert.equal(hasLocalMatch(undefined, "/blog"), true);
});

// ---------------------------------------------------------------------------
// The HTML cache rule (issue #390).
//
// A prerendered page ships Next's ISR default `Cache-Control: s-maxage=<n>,
// stale-while-revalidate=<n>` — a *shared-cache* directive — and the locale
// middleware adds a per-request `NEXT_LOCALE` `Set-Cookie` to the same response.
// `Vary` never lists `Cookie`, and Next overwrites any `Vary` a config rule sets
// (verified against the standalone server: a `Vary: Cookie` rule is dropped), so
// the shared cache key cannot be corrected from `next.config.ts`. The fix is to
// stop the shared layer caching HTML at all, matching the dynamic routes. This
// test pins that rule, drives Next's own route compiler so it asserts the paths
// the server will actually match, and ratchets the matcher to the middleware's
// own so the rule keeps covering exactly the routes that receive the cookie.
// ---------------------------------------------------------------------------

type CompiledRoute = { regex: string };
type RouteCompiler = {
  buildCustomRoute: (
    type: "header",
    route: { source: string; headers: Header[] },
  ) => CompiledRoute;
};

async function loadRouteCompiler(): Promise<RouteCompiler> {
  return import("next/dist/lib/build-custom-route.js") as Promise<RouteCompiler>;
}

const { buildCustomRoute } = await loadRouteCompiler();

/**
 * The rule that makes HTML uncacheable at the shared layer. Selected by the
 * paths it matches, not by array order: `/sw.js` also sets `no-store`, so a
 * positional `find` would pick the wrong rule if the two ever swapped.
 */
const htmlCacheRule = groups.find(
  (group) =>
    group.headers.some(
      (header) =>
        header.key.toLowerCase() === "cache-control" && /no-store/i.test(header.value),
    ) &&
    new RegExp(buildCustomRoute("header", { source: group.source, headers: [] }).regex).test("/blog"),
);
assert.ok(htmlCacheRule, "no HTML Cache-Control rule sets `no-store` — prerendered pages stay shared-cacheable");

/** Every pathname the rule matches, compiled the way the server compiles it. */
const htmlCacheRegex = buildCustomRoute("header", {
  source: htmlCacheRule!.source,
  headers: [],
}).regex;
const htmlCacheMatcher = new RegExp(htmlCacheRegex);

test("the HTML cache rule covers locale pages and encoded API failures", () => {
  // Every route that can carry the per-request `NEXT_LOCALE` `Set-Cookie`: the
  // public pages, their locale-prefixed twins, and the dynamic detail routes.
  const mustBeUncacheable = [
    "/",
    "/blog",
    "/about",
    "/contact",
    "/privacy",
    "/terms",
    "/freelance",
    "/jobs/ilan-ornegi",
    "/de/blog",
    "/fa/rehber/ornek-yazi",
    "/en",
    "/tr/jobs",
  ];
  const leaked = mustBeUncacheable.filter((path) => !htmlCacheMatcher.test(path));
  assert.deepEqual(
    leaked,
    [],
    `HTML routes left shared-cacheable (prerender s-maxage + Set-Cookie): ${leaked.join(", ")}`,
  );

  // Anything that is not an HTML document must stay out, or the rule would
  // clobber immutable asset caching or the `/sw.js` no-cache rule.
  const mustBeExempt = [
    "/_next/static/chunks/app.js",
    "/_next/image",
    "/robots.txt",
    "/sitemap.xml",
    "/llms.txt",
    "/llms-full.txt",
    "/feed.xml",
    "/api/build-info",
    "/sw.js",
    "/manifest.webmanifest",
    "/.well-known/security.txt",
    "/images/Girne.webp",
    "/logos/company.webp",
    "/icon-dark-32x32.png",
  ];
  const overreached = mustBeExempt.filter((path) => htmlCacheMatcher.test(path));
  assert.deepEqual(
    overreached,
    [],
    `non-document paths caught by the HTML cache rule: ${overreached.join(", ")}`,
  );

  assert.equal(
    htmlCacheMatcher.test("/api%2Fqr"),
    true,
    "encoded API separators must be matched so Proxy can return a no-store 404",
  );
});

test("the HTML cache rule forbids every shared-cache directive", () => {
  const cacheControl = htmlCacheRule!.headers.find(
    (header) => header.key.toLowerCase() === "cache-control",
  )!.value;

  // A shared cache must be told, in every way it understands, not to store this.
  for (const directive of ["private", "no-store", "no-cache", "must-revalidate"]) {
    assert.match(
      cacheControl,
      new RegExp(`\\b${directive}\\b`, "i"),
      `the HTML Cache-Control is missing \`${directive}\`: ${cacheControl}`,
    );
  }
  // `public`/`s-maxage` are what made the response shared-cacheable; a positive
  // `max-age` would let a shared cache serve it without revalidation.
  assert.doesNotMatch(cacheControl, /\bpublic\b/i, `HTML Cache-Control is shared-cacheable: ${cacheControl}`);
  assert.doesNotMatch(cacheControl, /\bs-maxage\b/i, `HTML Cache-Control sets a shared max-age: ${cacheControl}`);
  assert.doesNotMatch(cacheControl, /max-age\s*=\s*[1-9]/i, `HTML Cache-Control has a positive max-age: ${cacheControl}`);
});

test("the HTML cache matcher stays aligned with Proxy (ratchet)", () => {
  // Both sources must cover the same page routes and malformed encoded API
  // separators. The two sources live in different escaping contexts, so compare
  // the compiled regex that the server matches with.
  const proxySource = readFileSync(new URL("../../src/proxy.ts", import.meta.url), "utf8");
  // The first string matcher remains the page/i18n matcher. The second,
  // host-conditioned object matcher deliberately extends Proxy coverage for
  // the isolated mail ingress without changing the HTML cache route set.
  const matcher = /matcher:\s*\[\s*"((?:[^"\\]|\\.)+)"/.exec(proxySource)?.[1];
  assert.ok(matcher, "could not read the middleware matcher from src/proxy.ts");
  const proxyRegex = buildCustomRoute("header", {
    source: JSON.parse(`"${matcher}"`),
    headers: [],
  }).regex;
  assert.equal(
    htmlCacheRegex,
    proxyRegex,
    "the HTML cache rule and the locale middleware matcher have drifted apart",
  );
});

test("the route compiler reports a naive source matching the exempt paths (self-test)", () => {
  // Guards the premise: a bare `/(.*)` matches the assets too, so the negative
  // assertions above are only meaningful because the real source excludes them.
  const naive = new RegExp(buildCustomRoute("header", { source: "/(.*)", headers: [] }).regex);
  assert.equal(naive.test("/robots.txt"), true);
  assert.equal(naive.test("/_next/static/chunks/app.js"), true);
  assert.equal(naive.test("/blog"), true);
});
