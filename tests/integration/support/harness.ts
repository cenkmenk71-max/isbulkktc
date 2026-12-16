/**
 * Integration-test harness: the external boundary, faked; everything above it, real.
 *
 * The layer this file supports sits between `tests/unit/**` (pure functions) and
 * `tests/e2e/**` (a browser). It exercises the *real* server action, the *real*
 * data-access layer, the *real* Zod schemas and the *real* authorization helpers,
 * and replaces only the process edges they cannot run without:
 *
 *   - `server-only` is a marker package that throws on import; here it is a no-op
 *     (there is no bundler to select its `react-server` export);
 *   - `next/headers`, `next/cache` and `next/navigation` need a live Next.js
 *     request context, so they are replaced with recorders;
 *   - `@/server/db/supabase-server` is the network edge (PostgREST + GoTrue);
 *     a fake client stands in for it, and every call is recorded;
 *   - `@/server/email/mailer` is the Resend edge, likewise recorded.
 *
 * Everything else — `getCurrentUser`, `requirePlatformRole`, `isJobCompanyMember`,
 * the action bodies, the schemas — runs as written. That is what makes a failure
 * here meaningful: a missing authorization check, a wrong table, a swallowed
 * error all show up because the code between the action and the fake edge is the
 * production code.
 *
 * Requires Node's experimental module mocking, which the `node:test` runner only
 * exposes behind a flag. The layer therefore runs through `bun run
 * test:integration`, which passes it, and is a gate in the `static` CI job.
 */

import { mock } from "node:test";

// ---------------------------------------------------------------------------
// Recorded boundary calls
// ---------------------------------------------------------------------------

export type SupabaseCall =
  | { kind: "from"; table: string; ops: string[] }
  | {
      kind: "rpc";
      name: string;
      args: Record<string, unknown>;
      /**
       * Request headers set on the builder via `setHeader` before it settled.
       * The app path sets `x-client-ip` on the anonymous-write RPCs so the DB
       * throttle can key on the visitor address (#206); recording it on the same
       * entry as `args` lets a test assert *where* the address was sent.
       */
      headers?: Record<string, string>;
    }
  | { kind: "auth"; method: string; userId?: string };

export type MailCall = { template: string; payload: Record<string, unknown> };

/**
 * One promotional digest send, as the engagement-digest route issued it. Recorded
 * separately from `MailCall` because its contract is richer than a template name:
 * the *recipient*, the *unsubscribe link* and the *idempotency campaign id* are
 * the things that must be right, and a generic payload recorder would hide them.
 */
export type EngagementMailCall = {
  to: string;
  locale: string | null | undefined;
  name?: string | null;
  jobs: { title: string; company: string; url?: string; logoUrl?: string | null }[];
  unsubscribeUrl: string;
  campaignId: string;
};

/**
 * One acquisition-campaign send, as the campaign route issued it. Kept separate
 * from `EngagementMailCall` because the contract is narrower: no featured jobs,
 * but the same signed opt-out link and per-recipient idempotency id.
 */
export type MarketingMailCall = {
  to: string;
  locale: string | null | undefined;
  unsubscribeUrl: string;
  campaignId: string;
};

export type Recorded = {
  supabase: SupabaseCall[];
  mail: MailCall[];
  engagementMail: EngagementMailCall[];
  marketingMail: MarketingMailCall[];
  revalidated: string[];
  revalidatedTags: string[];
  redirects: string[];
};

/** A `redirect()` never returns; it unwinds the action. Tests catch this. */
export class RedirectSignal extends Error {
  constructor(readonly destination: string) {
    super(`REDIRECT:${destination}`);
    this.name = "RedirectSignal";
  }
}

export function isRedirect(error: unknown): error is RedirectSignal {
  return error instanceof RedirectSignal;
}

// ---------------------------------------------------------------------------
// Fake Supabase (the network edge)
// ---------------------------------------------------------------------------

type QueryResult = {
  data?: unknown;
  error?: unknown;
  count?: number | null;
};

export type TableOutcome = QueryResult | ((ops: string[]) => QueryResult);
export type RpcOutcome = QueryResult | ((args: Record<string, unknown>) => QueryResult);

export type FakeSupabaseScript = {
  /** Result for `from(table)`. Missing table -> `{ data: null, error: null }`. */
  tables?: Record<string, TableOutcome>;
  /** Result for `rpc(name, args)`. Missing rpc -> `{ data: null, error: null }`. */
  rpcs?: Record<string, RpcOutcome>;
  /** `auth.getUser()` result; `undefined` means "no session". */
  user?: unknown;
  /** Auth methods (`signInWithPassword`, …) return this `error` when set. */
  authError?: { code?: string; message?: string } | null;
  /** Simulate a transport exception from the privileged delete endpoint. */
  adminDeleteThrows?: boolean;
  /** Simulate a thrown session lookup, not just an auth error response. */
  getUserThrows?: boolean;
  /** Current Supabase MFA assurance level for privileged-action tests. */
  assuranceLevel?: "aal1" | "aal2";
  /** Assurance level returned after a successful MFA challenge in action tests. */
  assuranceLevelAfterMfa?: "aal1" | "aal2";
  /** Optional subject override to exercise the fail-closed claim binding. */
  claimsSubject?: string;
};

type SupabaseBuilder = ReturnType<FakeSupabase["from"]>;

export class FakeSupabase {
  readonly script: FakeSupabaseScript;
  storage: { from: (bucket: string) => SupabaseBuilder };

  constructor(script: FakeSupabaseScript = {}) {
    this.script = script;
    this.storage = { from: (bucket: string) => this.from(bucket) };
  }

  from(table: string) {
    const ops: string[] = [];
    const call: SupabaseCall = { kind: "from", table, ops };
    recorded.supabase.push(call);
    let result: QueryResult = { data: null, error: null };

    const settle = (): QueryResult => {
      const outcome = this.script.tables?.[table];
      if (typeof outcome === "function") return outcome(ops);
      return outcome ?? { data: null, error: null };
    };

    const builder = {
      select: (columns?: string, options?: unknown) => {
        ops.push(`select:${columns ?? "*"}${options ? `:${JSON.stringify(options)}` : ""}`);
        return builder;
      },
      insert: (values?: unknown) => {
        ops.push(`insert:${JSON.stringify(values)}`);
        return builder;
      },
      update: (values?: unknown) => {
        ops.push(`update:${JSON.stringify(values)}`);
        return builder;
      },
      upsert: (values?: unknown, options?: unknown) => {
        ops.push(`upsert:${JSON.stringify(values)}:${JSON.stringify(options ?? {})}`);
        return builder;
      },
      delete: () => {
        ops.push("delete");
        return builder;
      },
      eq: (column: string, value: unknown) => {
        ops.push(`eq:${column}=${JSON.stringify(value)}`);
        return builder;
      },
      ilike: (column: string, pattern: string) => {
        ops.push(`ilike:${column}=${JSON.stringify(pattern)}`);
        return builder;
      },
      in: (column: string, values: unknown) => {
        ops.push(`in:${column}=${JSON.stringify(values)}`);
        return builder;
      },
      order: (column: string, options?: unknown) => {
        ops.push(`order:${column}${options ? `:${JSON.stringify(options)}` : ""}`);
        return builder;
      },
      limit: (count: number) => {
        ops.push(`limit:${count}`);
        return builder;
      },
      filter: (column: string, operator: string, value: unknown) => {
        ops.push(`filter:${column}${operator}${JSON.stringify(value)}`);
        return builder;
      },
      or: (filters: string) => {
        ops.push(`or:${filters}`);
        return builder;
      },
      maybeSingle: () => Promise.resolve(settle()),
      single: () => Promise.resolve(settle()),
      // Some call sites await the builder itself (`await …insert({…})`), so the
      // fake has to be thenable exactly like the PostgREST builder is.
      then: <TResult1 = QueryResult, TResult2 = never>(
        onFulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
        onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
      ) => {
        result = settle();
        return Promise.resolve(result).then(onFulfilled, onRejected);
      },
      upload: (_path: string, _file: unknown, _options?: unknown) => {
        ops.push(`upload:${JSON.stringify(_path)}`);
        return Promise.resolve(settle());
      },
      download: (_path: string) => {
        ops.push(`download:${JSON.stringify(_path)}`);
        return Promise.resolve(settle());
      },
      remove: (paths: string[]) => {
        ops.push(`remove:${JSON.stringify(paths)}`);
        return Promise.resolve(settle());
      },
    };

    return builder;
  }

  rpc(name: string, args: Record<string, unknown> = {}) {
    const call: Extract<SupabaseCall, { kind: "rpc" }> = { kind: "rpc", name, args };
    recorded.supabase.push(call);
    const outcome = this.script.rpcs?.[name];

    // The real `supabase.rpc(...)` returns a `PostgrestBuilder`: a thenable with
    // a chainable `setHeader`. The app path calls `.rpc(...).setHeader(
    // "x-client-ip", …)` (#206), and a plain `Promise` has no `setHeader` — so
    // the fake must reproduce the builder surface or the real code dies here.
    // Header writes are recorded on the same entry so a test can assert both
    // that the header was sent and what value it carried.
    const builder = {
      setHeader: (headerName: string, value: string) => {
        call.headers = { ...call.headers, [headerName]: value };
        return builder;
      },
      then: <TResult1 = QueryResult, TResult2 = never>(
        onFulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
        onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
      ) => {
        const result: QueryResult =
          typeof outcome === "function" ? outcome(args) : outcome ?? { data: null, error: null };
        return Promise.resolve(result).then(onFulfilled, onRejected);
      },
    };

    return builder;
  }

  auth = {
    getUser: async () => {
      recorded.supabase.push({ kind: "auth", method: "getUser" });
      if (this.script.getUserThrows) throw new Error("simulated auth transport failure");
      return this.script.user
        ? { data: { user: this.script.user }, error: null }
        : { data: { user: null }, error: null };
    },
    getClaims: async () => {
      recorded.supabase.push({ kind: "auth", method: "getClaims" });
      const currentUser =
        typeof this.script.user === "object" && this.script.user !== null
          ? (this.script.user as { id?: unknown })
          : null;
      return {
        data: {
          claims: {
            sub: this.script.claimsSubject ?? currentUser?.id,
            aal: this.script.assuranceLevel ?? "aal1",
          },
        },
        error: this.script.authError ?? null,
      };
    },
    signInWithPassword: async () => {
      recorded.supabase.push({ kind: "auth", method: "signInWithPassword" });
      return { data: { user: null, session: null }, error: this.script.authError ?? null };
    },
    signUp: async () => {
      recorded.supabase.push({ kind: "auth", method: "signUp" });
      return { data: { user: null, session: null }, error: this.script.authError ?? null };
    },
    resend: async (credentials: { email?: string; options?: Record<string, unknown> } = {}) => {
      recorded.supabase.push({ kind: "auth", method: "resend" });
      authCalls.resend = {
        email: credentials.email ?? "",
        options: credentials.options ?? {},
      };
      return { data: null, error: this.script.authError ?? null };
    },
    resetPasswordForEmail: async (
      email: string,
      options: Record<string, unknown> = {},
    ) => {
      recorded.supabase.push({ kind: "auth", method: "resetPasswordForEmail" });
      authCalls.resetPasswordForEmail = { email, options };
      return { data: null, error: this.script.authError ?? null };
    },
    updateUser: async () => {
      recorded.supabase.push({ kind: "auth", method: "updateUser" });
      return { data: { user: null }, error: this.script.authError ?? null };
    },
    signOut: async () => {
      recorded.supabase.push({ kind: "auth", method: "signOut" });
      return { error: this.script.authError ?? null };
    },
    signInWithOAuth: async () => {
      recorded.supabase.push({ kind: "auth", method: "signInWithOAuth" });
      return {
        data: { url: "https://example.invalid/oauth" },
        error: this.script.authError ?? null,
      };
    },
    admin: {
      deleteUser: async (userId: string) => {
        recorded.supabase.push({
          kind: "auth",
          method: "admin.deleteUser",
          userId,
        });
        if (this.script.adminDeleteThrows) {
          throw new Error("simulated admin transport failure");
        }
        return {
          data: { user: null },
          error: this.script.authError ?? null,
        };
      },
    },
    mfa: {
      getAuthenticatorAssuranceLevel: async () => ({
        data: {
          currentLevel: this.script.assuranceLevel ?? "aal1",
          nextLevel: this.script.assuranceLevel ?? "aal2",
        },
        error: null,
      }),
      listFactors: async () => ({ data: { totp: [], all: [] }, error: null }),
      challenge: async () => ({
        data: { id: "00000000-0000-4000-8000-000000000001" },
        error: null,
      }),
      challengeAndVerify: async () => {
        recorded.supabase.push({ kind: "auth", method: "mfa.challengeAndVerify" });
        this.script.assuranceLevel =
          this.script.assuranceLevelAfterMfa ?? "aal2";
        return { data: { user: this.script.user }, error: this.script.authError ?? null };
      },
    },
  };
}

// ---------------------------------------------------------------------------
// The mutable boundary the tests drive
// ---------------------------------------------------------------------------

export const recorded: Recorded = {
  supabase: [],
  mail: [],
  engagementMail: [],
  marketingMail: [],
  revalidated: [],
  revalidatedTags: [],
  redirects: [],
};

/**
 * The arguments the auth methods were called with, for the two flows whose
 * observable behaviour is the *link they email* rather than a row they write:
 * a password reset and a confirmation resend. The recorder above proves a method
 * was reached; this proves it was asked to send the recipient somewhere specific.
 */
export const authCalls: {
  resetPasswordForEmail: { email: string; options: Record<string, unknown> } | null;
  resend: { email: string; options: Record<string, unknown> } | null;
} = {
  resetPasswordForEmail: null,
  resend: null,
};

// Reassigned by `resetBoundary`/`setRequestHeaders` below and read by the module
// mocks, so the boundary always sees the current value. Kept private: tests drive
// them through those functions and assert on `recorded`.
let fakeSupabase = new FakeSupabase();
// The `service_role` client the cron/unsubscribe routes reach for. `null` by
// default, matching a deployment without the service key — a test that needs it
// passes a script to `resetBoundary`'s second argument.
let fakeServiceSupabase: FakeSupabase | null = null;
let requestHeaders = new Headers();

export function resetBoundary(
  script: FakeSupabaseScript = {},
  serviceScript: FakeSupabaseScript | null = null,
): FakeSupabase {
  recorded.supabase.length = 0;
  recorded.mail.length = 0;
  recorded.engagementMail.length = 0;
  recorded.marketingMail.length = 0;
  recorded.revalidated.length = 0;
  recorded.revalidatedTags.length = 0;
  recorded.redirects.length = 0;
  authCalls.resetPasswordForEmail = null;
  authCalls.resend = null;
  mailFailures.clear();
  requestHeaders = new Headers();
  if (serviceScript) {
    script.user = script.user ?? serviceScript.user;
    script.tables = { ...script.tables, ...serviceScript.tables };
    script.rpcs = { ...script.rpcs, ...serviceScript.rpcs };
  }
  fakeSupabase = new FakeSupabase(script);
  fakeServiceSupabase = serviceScript ? new FakeSupabase(serviceScript) : null;
  return fakeSupabase;
}

export function setRequestHeaders(headers: Record<string, string>): void {
  requestHeaders = new Headers(headers);
}

/**
 * The auth methods called on the fake GoTrue client, in order. Lets a test prove
 * a credential change actually reached `updateUser` (or that it did not) — the
 * value-only assertion cannot tell "the password was changed" from "the action
 * returned success without touching the password".
 */
export function authMethods(): string[] {
  return recorded.supabase
    .filter((call): call is Extract<SupabaseCall, { kind: "auth" }> => call.kind === "auth")
    .map((call) => call.method);
}

/**
 * Templates whose send must fail, so a test can prove the caller treats mail as
 * best-effort. `"*"` makes every template fail.
 *
 * The transactional templates *throw* on failure (their callers wrap them in a
 * `try`); the promotional families instead *return `false`*, because that is how
 * the real mailer reports a Resend rejection — the SDK returns the error rather
 * than throwing, so a caller that advances state reads the return value.
 */
export const mailFailures = new Set<string>();

function simulatedFailure(template: string): boolean {
  return mailFailures.has("*") || mailFailures.has(template);
}

function recordMail(template: string, payload: Record<string, unknown>): void {
  if (simulatedFailure(template)) {
    throw new Error(`Simulated ${template} mail failure`);
  }
  recorded.mail.push({ template, payload });
}

// ---------------------------------------------------------------------------
// Module mocks — registered once, before any target module is imported
// ---------------------------------------------------------------------------

export function installBoundaryMocks(): void {
  mock.module("server-only", { exports: {} });
  mock.module("next/headers", {
    exports: {
      cookies: async () => ({ getAll: () => [], set: () => {}, delete: () => {} }),
      headers: async () => requestHeaders,
    },
  });

  mock.module("next/cache", {
    exports: {
      revalidatePath: (path: string) => {
        recorded.revalidated.push(path);
      },
      revalidateTag: (tag: string) => {
        recorded.revalidatedTags.push(tag);
      },
      unstable_cache: <T>(fn: T) => fn,
    },
  });

  mock.module("next/navigation", {
    exports: {
      redirect: (destination: string): never => {
        recorded.redirects.push(destination);
        throw new RedirectSignal(destination);
      },
    },
  });

  mock.module("next-intl/server", {
    exports: { getLocale: async () => "tr" },
  });
  mock.module("@/server/db/supabase-server", {
    exports: {
      createSupabaseServerClient: async () => {
        recorded.supabase.push({ kind: "auth", method: "createClient" });
        return fakeSupabase;
      },
      createSupabasePublicClient: () => fakeSupabase,
      // `null` unless a test opted in, so the "not configured" 503 paths stay
      // reachable; a route that runs with it must go through the same recorder.
      createSupabaseServiceClient: () => fakeServiceSupabase,
    },
  });

  // The Resend edge. The real mailer degrades to a no-op without an API key, but
  // a recorder lets a test assert *that* a receipt was attempted, and lets it
  // force a failure to prove the caller treats mail as best-effort.
  mock.module("@/server/email/mailer", {
    exports: {
      sendFeedbackEmails: async (payload: Record<string, unknown>) => recordMail("feedback", payload),
      sendSalesLeadEmails: async (payload: Record<string, unknown>) => recordMail("sales", payload),
      sendResumeReceivedEmail: async (payload: Record<string, unknown>) => recordMail("resume", payload),
      sendWelcomeEmail: async (payload: Record<string, unknown>) => recordMail("welcome", payload),
      sendJobPublishedEmail: async (payload: Record<string, unknown>) => recordMail("jobPublished", payload),
      sendJobPublishedAdminEmail: async (payload: Record<string, unknown>) => recordMail("jobPublishedAdmin", payload),
      sendCompanyProfileVerifiedEmails: async (payload: Record<string, unknown>) => recordMail("companyProfileVerified", payload),
      sendPackageActivatedEmail: async (payload: Record<string, unknown>) => recordMail("packageActivated", payload),
      sendEngagementEmail: async (input: EngagementMailCall) => {
        if (simulatedFailure("engagement")) return false;
        recorded.engagementMail.push(input);
        return true;
      },
      sendMarketingEmail: async (input: MarketingMailCall) => {
        if (simulatedFailure("marketing")) return false;
        recorded.marketingMail.push(input);
        return true;
      },
      getFeedbackInbox: () => null,
    },
  });
}

// ---------------------------------------------------------------------------
// Real-user factories
// ---------------------------------------------------------------------------

export type FakeUser = {
  id: string;
  email: string | null;
  email_confirmed_at: string | null;
  app_metadata: Record<string, unknown>;
};

export function fakeAuthUser(overrides: Partial<FakeUser> = {}): FakeUser {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    email: "candidate@example.invalid",
    email_confirmed_at: "2026-01-01T00:00:00.000Z",
    app_metadata: { provider: "email", providers: ["email"] },
    ...overrides,
  };
}

/** The row shape `getCurrentUser` selects from `public.profiles`. */
export function fakeProfileRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    display_name: "Ada Lovelace",
    locale: "tr",
    status: "active",
    account_audience: "candidate",
    avatar_url: null,
    given_name: null,
    family_name: null,
    ...overrides,
  };
}
