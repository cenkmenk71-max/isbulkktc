import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

/**
 * Session-cookie hardening for the Supabase auth cookie.
 *
 * The whole app authenticates through one cookie pair set by `@supabase/ssr`
 * (`createServerClient` in `src/proxy.ts` and `src/server/db/supabase-server.ts`).
 * That library's default cookie options are `{ path: "/", sameSite: "lax",
 * httpOnly: false, maxAge: 400 days }` and it never sets `Secure` (verified in
 * `node_modules/@supabase/ssr/dist/main/utils/constants.js` for the installed
 * version). Both call sites pass no `cookieOptions` override, so the session
 * cookie inherits those defaults.
 *
 * Why `httpOnly: false` is safe to drop here: nothing in the browser reads the
 * session cookie. There is no `createBrowserClient` (the app talks to Supabase
 * only from server code), and the only `document.cookie` writes are for the
 * consent flag, which is a separate cookie. So the cookie can be `HttpOnly`
 * without breaking any client flow — and an `HttpOnly` cookie cannot be read by
 * injected JavaScript, which removes a straightforward XSS→session-theft path.
 *
 * The missing `Secure` flag is the narrower gap: in production the origin is
 * HTTPS-only (HSTS `includeSubDomains; preload`), so the cookie is not exposed
 * on the wire today, but the flag is defence in depth and required by several
 * audits. Local HTTP dev needs `secure` conditional on `NODE_ENV`, exactly like
 * the OAuth-intent cookie in `src/features/identity/actions.ts`.
 *
 * Owner: the auth layer (`src/features/identity/**`, "oturum akışı … güvenlik"). The
 * call sites live in `src/proxy.ts` and `src/server/db/supabase-server.ts`,
 * which the ownership table does not assign to any module; the session-lifecycle
 * authority is the auth layer, so the handoff goes there. See `docs/threat-model.md`.
 */

const srcDir = new URL("../../src/", import.meta.url);

function walk(directory: URL): string[] {
  const entries = readdirSync(directory);
  const files: string[] = [];
  for (const entry of entries) {
    const path = new URL(entry, directory);
    if (statSync(path).isDirectory()) files.push(...walk(new URL(`${entry}/`, directory)));
    else if (/\.(ts|tsx)$/.test(entry)) files.push(fileURLToPath(path));
  }
  return files;
}

const sourceFiles = walk(srcDir);

function relative(path: string): string {
  const normalised = path.replace(/\\/g, "/");
  return normalised.slice(normalised.indexOf("/src/") + 1);
}

function read(path: string): string {
  return readFileSync(path, "utf8");
}

// ---------------------------------------------------------------------------
// 1. Nothing in the browser needs the session cookie, so `HttpOnly` is safe.
//    This is the premise that makes finding #1 a real fix rather than a break.
// ---------------------------------------------------------------------------

test("no client module creates a browser Supabase client", () => {
  const offenders = sourceFiles
    .filter((path) => /createBrowserClient/.test(read(path)))
    .map(relative);
  assert.deepEqual(
    offenders,
    [],
    `a browser Supabase client would need the session cookie to stay readable: ${offenders.join(", ")}`,
  );
});

// ---------------------------------------------------------------------------
// 2. The proxy verifies the session instead of trusting the cookie.
//    `getClaims()` re-validates the JWT signature; `getSession()` reads the
//    cookie without re-checking it (Supabase's own SSR guide says never to trust
//    it in server code). This is a positive control worth pinning.
// ---------------------------------------------------------------------------

test("the proxy verifies claims rather than trusting the raw session", () => {
  const proxyPath = sourceFiles.find((path) =>
    path.replace(/\\/g, "/").endsWith("/src/proxy.ts"),
  );
  assert.ok(proxyPath, "the Proxy source must be discovered");
  const proxy = read(proxyPath);
  assert.match(proxy, /auth\.getClaims\(\)/, "the proxy must verify the token with getClaims()");
  assert.ok(
    !/auth\.getSession\(\)/.test(proxy),
    "the proxy must not read the unverified session with getSession()",
  );
});

// ---------------------------------------------------------------------------
// 3. The session cookie is hardened.
//
//    the auth layer shipped the fix (#201): both `createServerClient` call sites now
//    pass `cookieOptions: { httpOnly: true, secure: process.env.NODE_ENV ===
//    "production" }`. The check below used to carry a `todo` while the gap was
//    open; it is a gate now, so a regression re-opening the cookie fails CI.
// ---------------------------------------------------------------------------

/**
 * Every module that creates a Supabase server client with
 * `createServerClient(...)` — **discovered**, not listed by hand.
 *
 * The earlier version hard-coded `["src/proxy.ts",
 * "src/server/db/supabase-server.ts"]`. That is a false-negative by
 * construction: a third `createServerClient` call site — a new proxy, a route
 * helper, a copied client — would never be inspected, so a session cookie
 * written with `@supabase/ssr`'s defaults (`httpOnly: false`, no `Secure`)
 * shipped green. Discovery by the call shape closes that hole; the self-test
 * below proves the predicate sees it and that a probe call site is found.
 */
function sessionClientFiles(): string[] {
  return sourceFiles
    .filter((path) => isCreateServerClientCall(read(path)))
    .map(relative)
    .sort();
}

/**
 * True for a real `createServerClient` *call*. The generic form
 * `createServerClient<Database>(…)` is what both call sites use, so the type
 * argument is allowed between the name and the paren. The import line
 * (`import { createServerClient } from …`) has neither a type argument nor a
 * `(`, so it does not match.
 */
function isCreateServerClientCall(source: string): boolean {
  return /\bcreateServerClient\s*(?:<[^>]*>)?\s*\(/.test(source);
}

/**
 * The flags have to reach the Supabase client that writes the session cookie.
 * The only reason to set `cookieOptions` in such a module is to harden it, so
 * the whole file is inspected. (An earlier version matched
 * `/createServerClient<[\s\S]*?\);/`, which captured only the client's `setAll`
 * callback body — the flags live in the third argument, so the match would have
 * reported a false negative even after the fix landed.)
 *
 * `sameSite` is checked too: `@supabase/ssr` defaults it to `"lax"` (see
 * `node_modules/@supabase/ssr/dist/main/utils/constants.js`), which is what keeps
 * the session cookie from riding a cross-site request. Weakening it to `"none"`
 * removes that CSRF defence and re-enables cross-site cookie sending, and the
 * earlier version of this check did not look at it — so `sameSite: "none"` passed
 * every gate. It is now part of the contract.
 */
function isHardened(source: string): {
  httpOnly: boolean;
  secure: boolean;
  sameSite: boolean;
} {
  const options = source.match(/cookieOptions\s*:\s*\{([\s\S]*?)\}/);
  const block = options ? options[1] : "";
  return {
    httpOnly: /httpOnly\s*:\s*true/.test(block),
    secure:
      /secure\s*:\s*(true|process\.env\.NODE_ENV\s*===\s*["']production["'])/.test(
        block,
      ),
    // `lax` or `strict` keep the cookie off cross-site requests; `none` (or an
    // absent value) does not.
    sameSite: /sameSite\s*:\s*["'](?:lax|strict)["']/.test(block),
  };
}

test("every Supabase server-client call site is discovered (self-test)", () => {
  // Guards the guard: a call site the predicate cannot see is a session cookie
  // whose flags are never checked. The two reviewed sites must always be found.
  const discovered = sessionClientFiles();
  for (const expected of ["src/proxy.ts", "src/server/db/supabase-server.ts"]) {
    assert.ok(
      discovered.includes(expected),
      `${expected} was not discovered by the createServerClient scan: ${discovered.join(", ")}`,
    );
  }
  // The import alone is not a call site.
  assert.equal(
    isCreateServerClientCall('import { createServerClient } from "@supabase/ssr";'),
    false,
  );
  // The generic call form — the one both real sites use — is seen.
  assert.equal(isCreateServerClientCall("createServerClient<Database>(url, key, {})"), true);
});

test("the Supabase session cookie is HttpOnly, Secure and SameSite", () => {
  const offenders: string[] = [];
  for (const file of sessionClientFiles()) {
    const source = read(fileURLToPath(new URL(`../../${file}`, import.meta.url)));
    const { httpOnly, secure, sameSite } = isHardened(source);
    if (!httpOnly || !secure || !sameSite) {
      offenders.push(`${file} [httpOnly:${httpOnly} secure:${secure} sameSite:${sameSite}]`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `session cookies without HttpOnly/Secure/SameSite: ${offenders.join(", ")}`,
  );
});

test("the cookie-flag check detects a hardened call site (self-test)", () => {
  // Guards the guard: if `isHardened` ever regresses to inspecting the wrong
  // substring, the gate above would pass for the wrong reason. This proves it
  // recognises a correctly hardened block and rejects a half-hardened one.
  assert.deepEqual(
    isHardened("cookieOptions: { sameSite: 'lax', httpOnly: true, secure: true }"),
    { httpOnly: true, secure: true, sameSite: true },
  );
  assert.deepEqual(
    isHardened(
      "cookieOptions: { sameSite: 'strict', httpOnly: true, secure: process.env.NODE_ENV === 'production' }",
    ),
    { httpOnly: true, secure: true, sameSite: true },
  );
  assert.deepEqual(isHardened("cookieOptions: { httpOnly: false }"), {
    httpOnly: false,
    secure: false,
    sameSite: false,
  });
  // `sameSite: "none"` is not a hardened value, even with HttpOnly/Secure set.
  assert.deepEqual(
    isHardened("cookieOptions: { sameSite: 'none', httpOnly: true, secure: true }"),
    { httpOnly: true, secure: true, sameSite: false },
  );
});

// ---------------------------------------------------------------------------
// 4. The OAuth sign-up intent cookie carries the same flags.
//
// It is set from a server action (`startOAuthSignIn`) on the same response as the
// session, and it carries the locale/audience the callback trusts. It is not the
// session cookie, so the `createServerClient` check above does not see it; a
// regression that dropped `httpOnly` or `sameSite` here would leave a cookie the
// callback reads unprotected.
// ---------------------------------------------------------------------------

test("the OAuth sign-up intent cookie is HttpOnly, Secure and SameSite", () => {
  const source = read(
    fileURLToPath(new URL("../../src/features/identity/actions.ts", import.meta.url)),
  );
  const setCall = source.match(
    /cookieStore\.set\(\s*oauthSignupIntentCookieName[\s\S]*?\{([\s\S]*?)\}\s*,?\s*\);/,
  );
  assert.ok(setCall, "the OAuth sign-up intent cookie is no longer set explicitly");
  const block = setCall![1];
  assert.match(block, /httpOnly\s*:\s*true/, "the intent cookie must be HttpOnly");
  assert.match(
    block,
    /sameSite\s*:\s*["'](?:lax|strict)["']/,
    "the intent cookie must keep a SameSite of lax or strict",
  );
  assert.match(
    block,
    /secure\s*:\s*(true|process\.env\.NODE_ENV\s*===\s*["']production["'])/,
    "the intent cookie must set Secure in production",
  );
});


test("the Supabase SSR client is memoized within a request, never shared across requests", () => {
  const source = readFileSync(
    new URL("../../src/server/db/supabase-server.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /import\s*\{\s*cache\s*\}\s*from\s*["']react["']/);
  assert.match(source, /getRequestSupabaseServerClient\s*=\s*cache\(/);
  assert.match(
    source,
    /getRequestSupabaseServerClient\(\s*Boolean\(options\?\.experimental\?\.appendPkceFlowIdToRedirects\),?\s*\)/,
  );
});
