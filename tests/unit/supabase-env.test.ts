import assert from "node:assert/strict";
import test from "node:test";

import { getSupabaseAnonKey, getSupabaseUrl } from "../../src/server/db/supabase-env";

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.test-signature`;
}

const validAnonJwt = makeJwt({ iss: "supabase", role: "anon" });

test("Supabase URL is read from the configured absolute HTTP(S) URL", () => {
  assert.equal(
    getSupabaseUrl({ NEXT_PUBLIC_SUPABASE_URL: " https://example.supabase.co " }),
    "https://example.supabase.co",
  );
});

test("missing Supabase URL fails instead of falling back to localhost", () => {
  assert.throws(
    () => getSupabaseUrl({}),
    /NEXT_PUBLIC_SUPABASE_URL/,
  );
});

test("non-HTTP Supabase URLs are rejected", () => {
  assert.throws(
    () => getSupabaseUrl({ NEXT_PUBLIC_SUPABASE_URL: "file:///tmp/supabase" }),
    /HTTP\(S\)/,
  );
});

test("Supabase anon key resolver accepts a JWT whose role is anon", () => {
  assert.equal(
    getSupabaseAnonKey({ NEXT_PUBLIC_SUPABASE_ANON_KEY: validAnonJwt }),
    validAnonJwt,
  );
});

test("modern publishable key is not used as an Authorization bearer JWT", () => {
  assert.throws(
    () =>
      getSupabaseAnonKey({
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_example",
      }),
    /NEXT_PUBLIC_SUPABASE_ANON_KEY/,
  );
});

test("service-role JWT cannot be placed in a NEXT_PUBLIC anon variable", () => {
  assert.throws(
    () =>
      getSupabaseAnonKey({
        NEXT_PUBLIC_SUPABASE_ANON_KEY: makeJwt({ iss: "supabase", role: "service_role" }),
      }),
    /anon role/,
  );
});

test("malformed or placeholder values are rejected", () => {
  assert.throws(
    () => getSupabaseAnonKey({ NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key" }),
    /legacy JWT-based anon key/,
  );
});
