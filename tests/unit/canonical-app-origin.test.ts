import assert from "node:assert/strict";
import test from "node:test";

import { resolveProductionCanonicalRedirect } from "../../src/server/config/canonical-app-origin";

const canonicalOrigin = "https://isbulkktc.com";

test("production requests already on the canonical origin are not redirected", () => {
  assert.equal(
    resolveProductionCanonicalRedirect(
      new URL("https://isbulkktc.com/login?next=%2Fprofile"),
      canonicalOrigin,
      "production",
    ),
    null,
  );
});

test("production deployment aliases redirect to the canonical origin and preserve the full callback query", () => {
  const request = new URL(
    "https://isbulkktc-prod.vercel.app/en/auth/callback?flow=oauth&code=synthetic-code&sb_flow_id=505e96d1e1a6debd9cdd3e80cf443a0b",
  );

  const redirect = resolveProductionCanonicalRedirect(
    request,
    canonicalOrigin,
    "production",
  );

  assert.ok(redirect);
  assert.equal(
    redirect.toString(),
    "https://isbulkktc.com/en/auth/callback?flow=oauth&code=synthetic-code&sb_flow_id=505e96d1e1a6debd9cdd3e80cf443a0b",
  );
});

test("non-production Vercel deployments retain their own origin", () => {
  assert.equal(
    resolveProductionCanonicalRedirect(
      new URL("https://isbulkktc-preview.vercel.app/login"),
      canonicalOrigin,
      "preview",
    ),
    null,
  );
  assert.equal(
    resolveProductionCanonicalRedirect(
      new URL("http://localhost:3000/login"),
      undefined,
      undefined,
    ),
    null,
  );
});

test("production host routing fails closed when the canonical origin is missing or unsafe", () => {
  assert.throws(
    () =>
      resolveProductionCanonicalRedirect(
        new URL("https://isbulkktc-prod.vercel.app/login"),
        undefined,
        "production",
      ),
    /NEXT_PUBLIC_APP_URL/,
  );

  for (const invalidOrigin of [
    "http://isbulkktc.com",
    "https://user:password@isbulkktc.com",
    "https://isbulkktc.com/unexpected-path",
    "https://isbulkktc.com?redirect=elsewhere",
    "not-a-url",
  ]) {
    assert.throws(
      () =>
        resolveProductionCanonicalRedirect(
          new URL("https://isbulkktc-prod.vercel.app/login"),
          invalidOrigin,
          "production",
        ),
      /NEXT_PUBLIC_APP_URL/,
      `should reject ${invalidOrigin}`,
    );
  }
});

test("canonical redirects never reinterpret a double-slash path as a hostname", () => {
  const redirect = resolveProductionCanonicalRedirect(
    new URL("https://attacker.example//attacker.example/path?continue=%2Fadmin"),
    canonicalOrigin,
    "production",
  );

  assert.ok(redirect);
  assert.equal(redirect.origin, canonicalOrigin);
  assert.equal(redirect.pathname, "//attacker.example/path");
  assert.equal(redirect.search, "?continue=%2Fadmin");
});

test("canonical redirects never reflect an attacker-controlled request hostname", () => {
  const redirect = resolveProductionCanonicalRedirect(
    new URL("https://attacker.example/login?continue=%2Fadmin"),
    canonicalOrigin,
    "production",
  );

  assert.equal(redirect?.origin, canonicalOrigin);
  assert.equal(redirect?.pathname, "/login");
  assert.equal(redirect?.search, "?continue=%2Fadmin");
});
