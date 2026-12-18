import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

/**
 * Source-level invariants over the SQL migrations.
 *
 * The pgTAP suite (`supabase/tests/database/`) is the authority on runtime
 * behaviour, but it needs Docker and a booted local stack, so it only runs in
 * the `database` CI job. These checks read the same migration text and fail in
 * the fast `static` job when a *new* migration drops one of the repository's
 * standing security invariants:
 *
 *  1. every `public` table enables RLS in the same file that creates it;
 *  2. every `security definer` function pins `search_path` (empty string);
 *  3. every `grant execute ... to anon/authenticated` is paired with a
 *     `revoke all ... from public, anon, authenticated` first — the exact
 *     failure mode that leaked `list_engagement_recipients`;
 *  4. every `admin_*` RPC re-checks the platform-admin role in its own body;
 *  5. the pgTAP privilege ratchet's whitelist stays in step with the grants
 *     the migrations actually hand out.
 *
 * These are grep-level checks by design: they cannot prove behaviour, and they
 * are not a substitute for the pgTAP suite. They exist so the invariant is
 * enforced on the second a migration lands rather than only after a Docker
 * stack has booted.
 */

const migrationsDir = new URL("../../supabase/migrations/", import.meta.url);

function migrationFiles(): { name: string; sql: string }[] {
  return readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, sql: readFileSync(new URL(name, migrationsDir), "utf8") }));
}

const files = migrationFiles();
const allSql = files.map((f) => f.sql).join("\n");

// ---------------------------------------------------------------------------
// 1. RLS is enabled wherever a public table is created.
// ---------------------------------------------------------------------------

/**
 * Matches every `create table public.<name>` in a migration, across the
 * qualifiers Postgres accepts before `table`:
 *
 *   - `create table` / `create table if not exists`
 *   - `create unlogged table` (a durable table, still needs RLS + revoke)
 *   - `create temporary table` / `create temp table` / `create global temporary table`
 *
 * `[A-Za-z0-9_]+` captures a digit-suffixed name whole (`audit_log2`, which an
 * earlier `[a-z_]+` truncated to `audit_log`), and the optional quotes capture a
 * quoted identifier (`public."Audit_Log"`). The optional qualifier group is what
 * the earlier pattern missed: `create unlogged table public.x` created a table
 * this suite never saw, so its RLS and revoke were never checked.
 */
const createdTablePattern =
  /create\s+(?:global\s+temporary\s+|temporary\s+|temp\s+|unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?public\."?([A-Za-z0-9_]+)"?/gi;

test("every public table enables row level security", () => {
  const offenders: string[] = [];

  for (const { name, sql } of files) {
    const created = [...sql.matchAll(createdTablePattern)].map((m) => m[1]);
    for (const table of created) {
      const enabled = new RegExp(
        `alter\\s+table\\s+public\\.\\s*"?${table}"?\\s+enable\\s+row\\s+level\\s+security`,
        "i",
      ).test(sql);
      if (!enabled) offenders.push(`${name}: public.${table}`);
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `tables created without RLS in the same migration: ${offenders.join(", ")}`,
  );
});

test("the RLS table matcher handles digits, quoting and create qualifiers (self-test)", () => {
  // Guards the guard: a create-table form the regex cannot see is a table whose
  // missing RLS is never reported.
  const captured = (sql: string) => [...sql.matchAll(createdTablePattern)].map((m) => m[1]);
  assert.deepEqual(captured("create table public.audit_log2 (id int);"), ["audit_log2"]);
  assert.deepEqual(captured('create table public."Audit_Log" (id int);'), ["Audit_Log"]);
  assert.deepEqual(captured("create table if not exists public.t9 (id int);"), ["t9"]);
  // The qualifier forms must be seen too, or a table could ship with no RLS.
  assert.deepEqual(captured("create unlogged table public.probe (id int);"), ["probe"]);
  assert.deepEqual(captured("create temporary table public.probe (id int);"), ["probe"]);
  assert.deepEqual(captured("create temp table public.probe (id int);"), ["probe"]);
  assert.deepEqual(captured("create global temporary table public.probe (id int);"), ["probe"]);
});

// ---------------------------------------------------------------------------
// 1b. Every public table is revoked from the client roles.
//
// RLS is the row-level gate; the table-level gate is the `revoke`. Supabase's
// `pg_default_acl` hands every new `public` table to `anon`/`authenticated`, and
// `revoke ... from public` does not remove those explicit per-role entries — the
// same mechanism that leaked `list_engagement_recipients` for functions
// (AGENTS.md). The function half of this is ratcheted by
// `function_privileges.test.sql`; the table half had no guard at all, so a new
// migration could `create table public.x` and forget the revoke while this suite
// (and the threat model's "every table is revoked" claim) stayed green. This
// test makes the table half fail in the fast job, before the Docker stack boots.
// ---------------------------------------------------------------------------

/** Every `public` table created anywhere in the migration set. */
function createdTables(): Set<string> {
  const tables = new Set<string>();
  for (const { sql } of files) {
    for (const match of sql.matchAll(createdTablePattern)) {
      tables.add(match[1]);
    }
  }
  return tables;
}

/**
 * Tables revoked from *both* `anon` and `authenticated`. A `revoke` may name a
 * comma-separated list of tables (`revoke all on table public.a, public.b from
 * anon, authenticated;`), which the repository uses, so the table side is split
 * too rather than assumed to be a single identifier.
 */
function revokedTablesFromClients(sql: string): Set<string> {
  const revoked = new Set<string>();
  for (const match of sql.matchAll(
    /revoke\s+all\s+on\s+table\s+([^;]+?)\s+from\s+([^;]+);/gi,
  )) {
    const roles = match[2].toLowerCase();
    if (!/\banon\b/.test(roles) || !/\bauthenticated\b/.test(roles)) continue;
    for (const table of match[1].matchAll(/public\.\s*"?([A-Za-z0-9_]+)"?/g)) {
      revoked.add(table[1]);
    }
  }
  return revoked;
}

test("the table-revoke matcher handles comma-separated lists (self-test)", () => {
  const revoked = (sql: string) => [...revokedTablesFromClients(sql)];
  assert.deepEqual(revoked("revoke all on table public.a from anon, authenticated;"), ["a"]);
  assert.deepEqual(
    revoked("revoke all on table public.a, public.b, public.c from anon, authenticated;"),
    ["a", "b", "c"],
  );
  assert.deepEqual(
    revoked("revoke all on table public.a, public.b from public, anon, authenticated;"),
    ["a", "b"],
  );
  // A revoke that misses either client role does not count as covering the table.
  assert.deepEqual(revoked("revoke all on table public.a from anon;"), []);
  assert.deepEqual(revoked("revoke all on table public.a from public;"), []);
});

test("every public table is revoked from anon and authenticated", () => {
  const revoked = revokedTablesFromClients(allSql);
  const offenders = [...createdTables()].filter((table) => !revoked.has(table));
  assert.deepEqual(
    offenders,
    [],
    `public tables never revoked from the client roles: ${offenders.join(", ")}`,
  );
});

// ---------------------------------------------------------------------------
// 2. Every SECURITY DEFINER function pins search_path.
//
// A definer function runs with the owner's privileges; an unqualified name in
// its body resolves against the caller's `search_path` unless it is pinned, so
// a role that can create objects in a schema on that path could hijack it.
// The repository's convention is `set search_path = ''` plus fully-qualified
// references (all 82 definer functions follow it today).
// ---------------------------------------------------------------------------

/**
 * True when an option block pins `search_path` to the empty string *and nothing
 * else*. Accepts both spellings Postgres allows (`= ''` and `to ''`) and
 * rejects a path that keeps any schema — the earlier `/set\s+search_path\s*=\s*''/`
 * matched `set search_path = '' , public` (a non-empty path, so the pin was not
 * actually empty) and missed the valid `set search_path to ''`.
 */
const pinnedSearchPath = /set\s+search_path\s*(?:=|\bto\b)\s*''(?![ \t]*,)/i;

test("every security definer function sets search_path = ''", () => {
  const offenders: string[] = [];

  for (const { name, sql } of files) {
    for (const match of definerFunctions(sql)) {
      if (!match.definer) continue;
      if (!pinnedSearchPath.test(match.options)) {
        offenders.push(`${name}: ${match.signature}`);
      }
    }
  }

  assert.deepEqual(offenders, [], `definer functions without a pinned search_path: ${offenders.join(", ")}`);
});

/**
 * Every `create function` in a migration, with the option block (between the
 * parameter list and the body) and a `security definer` flag.
 *
 * The body delimiter is matched as a *tagged* dollar quote (`$$`, `$fn$`, …) and
 * the option block is anchored on the `as` that introduces it, so a function
 * written with a named tag is not invisible to the `search_path` check the way
 * the earlier `… \$\$`-only pattern would have left it.
 */
function definerFunctions(sql: string): { signature: string; options: string; definer: boolean }[] {
  const re =
    /create\s+(?:or\s+replace\s+)?function\s+([\w."]+)\s*\(([\s\S]*?)\)\s*([\s\S]*?)\bas\s+(\$[A-Za-z_0-9]*\$)/gi;
  return [...sql.matchAll(re)].map((match) => ({
    signature: match[1],
    options: match[3],
    definer: /security\s+definer/i.test(match[3]),
  }));
}

test("the definer matcher sees tagged dollar quotes and flags an unpinned body (self-test)", () => {
  const unpinned = definerFunctions(
    "create function public.f() returns void language sql security definer as $fn$ select 1 $fn$;",
  );
  assert.equal(unpinned.length, 1);
  assert.equal(unpinned[0].definer, true);
  assert.equal(pinnedSearchPath.test(unpinned[0].options), false);

  const pinned = definerFunctions(
    "create function public.f() returns void language sql security definer set search_path = '' as $$ select 1 $$;",
  );
  assert.equal(pinned.length, 1);
  assert.equal(pinnedSearchPath.test(pinned[0].options), true);
});

test("the search_path matcher accepts both spellings and rejects a kept schema (self-test)", () => {
  // `to` is a valid synonym for `=` in `SET`, so both must count as pinned.
  assert.equal(pinnedSearchPath.test("set search_path to ''"), true);
  assert.equal(pinnedSearchPath.test("set search_path = ''"), true);
  assert.equal(pinnedSearchPath.test("set search_path=''"), true);
  // A path that keeps any schema is not an empty pin — the earlier pattern
  // accepted this and left the function effectively unpinned.
  assert.equal(pinnedSearchPath.test("set search_path = '' , public"), false);
  assert.equal(pinnedSearchPath.test("set search_path = '', pg_temp"), false);
  assert.equal(pinnedSearchPath.test("set search_path = 'public'"), false);
  assert.equal(pinnedSearchPath.test("set search_path = public"), false);
});

// ---------------------------------------------------------------------------
// 2b. Every `admin_*` RPC re-checks the platform-admin role in its own body.
//
// The threat model claims every `admin_*` function calls
// `has_platform_role('platform_admin')` (which is AAL2-gated), so a client that
// can execute one cannot escalate without a verified admin session. That claim
// held for the 13 functions that exist today, but nothing *enforced* it: the
// pgTAP console suite pins only the two package RPCs, so a new `admin_*`
// function — callable by design, hence on the EXECUTE whitelist — could ship
// without the guard and no test would go red. This ratchets the whole set.
//
// The check reads each function's *last* definition (every migration is
// replayed, so the latest `create or replace` wins), strips line comments so a
// passing mention in prose cannot satisfy it, and requires the concrete call
// `public.has_platform_role('platform_admin')`.
// ---------------------------------------------------------------------------

/** The body of the last definition of every `public.<prefix>*` function. */
function latestFunctionBodies(prefix: string): Map<string, string> {
  const bodies = new Map<string, string>();
  const re = new RegExp(
    `create\\s+(?:or\\s+replace\\s+)?function\\s+public\\.(${prefix}[a-z_0-9]*)\\s*\\([\\s\\S]*?\\)\\s*[\\s\\S]*?\\bas\\s+\\$[A-Za-z_0-9]*\\$([\\s\\S]*?)\\$[A-Za-z_0-9]*\\$`,
    "gi",
  );
  for (const match of allSql.matchAll(re)) {
    // Later definitions overwrite earlier ones — the replay order.
    bodies.set(match[1], match[2]);
  }
  return bodies;
}

/**
 * Removes `--` line comments and C-style block comments so a mention in prose
 * does not count as code. Stripping only line comments was a false negative: a
 * guard named solely inside a block comment satisfied the matchers below, so a
 * function that had *lost* its guard still passed the gate.
 */
function stripSqlComments(sql: string): string {
  return sql.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
}

test("the admin-guard matcher ignores comments and reads the latest body (self-test)", () => {
  // A comment that names the guard must NOT satisfy the check.
  assert.equal(
    /public\.has_platform_role\s*\(\s*'platform_admin'\s*\)/.test(
      stripSqlComments("begin -- public.has_platform_role('platform_admin')\n return; end;"),
    ),
    false,
  );
  // Nor may a *block* comment; stripping only `--` left this case green.
  assert.equal(
    /public\.has_platform_role\s*\(\s*'platform_admin'\s*\)/.test(
      stripSqlComments(
        "begin /* public.has_platform_role('platform_admin') */ delete from public.users; end;",
      ),
    ),
    false,
  );
  // A real call does.
  assert.equal(
    /public\.has_platform_role\s*\(\s*'platform_admin'\s*\)/.test(
      stripSqlComments("begin if not public.has_platform_role('platform_admin') then raise; end if; end;"),
    ),
    true,
  );
});

test("every admin_* RPC re-checks the platform-admin role in its own body", () => {
  const bodies = latestFunctionBodies("admin_");
  assert.ok(bodies.size >= 10, `expected the admin_* set, found ${bodies.size}`);

  const offenders = [...bodies]
    .filter(([, body]) =>
      !/public\.has_platform_role\s*\(\s*'platform_admin'\s*\)/.test(stripSqlComments(body)),
    )
    .map(([name]) => name);

  assert.deepEqual(
    offenders,
    [],
    `admin_* functions without a platform-admin guard in their body: ${offenders.join(", ")}`,
  );
});

// ---------------------------------------------------------------------------
// 2c. The role helper itself keeps the MFA gate.
//
// `has_platform_role` is the single chokepoint every admin RPC calls, and it is
// defined **twice**: `20261013000000` only checks `user_roles`, then
// `20261020194000` re-creates it to additionally require an `aal2` JWT claim and
// an `active` profile. Because every migration is replayed in order, the later
// definition wins — but nothing pinned *that*. A future migration that
// re-created the helper with the simpler first body (or a new file that sorted
// after the hardened one) would silently drop the MFA requirement while the
// admin-guard test above stayed green, since the RPCs would still "call the
// helper". This ratchets the winning body's semantics.
// ---------------------------------------------------------------------------

test("the winning has_platform_role body keeps the aal2 and active-profile gate", () => {
  const helper = latestFunctionBodies("has_platform_role");
  const body = helper.get("has_platform_role");
  assert.ok(body, "has_platform_role has no definition in the migrations");
  const code = stripSqlComments(body);

  assert.match(
    code,
    /->>\s*'aal'/,
    "has_platform_role no longer reads the `aal` claim, so MFA is not required",
  );
  assert.match(
    code,
    /=\s*'aal2'/,
    "has_platform_role no longer requires aal2, so an AAL1 session would pass",
  );
  assert.match(
    code,
    /status\s*=\s*'active'/,
    "has_platform_role no longer requires an active profile",
  );
});

test("the admin-guard ratchet reads the last definition, not the first (self-test)", () => {
  // Two definitions of the same helper; only the last (replay order) may count.
  const sql = [
    "create or replace function public.probe() returns boolean language sql as $$ select true $$;",
    "create or replace function public.probe() returns boolean language sql as $$ select false $$;",
  ].join("\n");
  const re =
    /create\s+(?:or\s+replace\s+)?function\s+public\.(probe)\s*\([\s\S]*?\)\s*[\s\S]*?\bas\s+\$[A-Za-z_0-9]*\$([\s\S]*?)\$[A-Za-z_0-9]*\$/gi;
  const bodies = new Map<string, string>();
  for (const match of sql.matchAll(re)) bodies.set(match[1], match[2]);
  assert.match(bodies.get("probe")!, /select\s+false/);
});

// ---------------------------------------------------------------------------
// 2d. Every service-role-only RPC re-checks `auth.role()` in its own body.
//
// A function granted to `service_role` is a worker primitive: the route that
// calls it already holds the service key, but the function itself must not rely
// on that. `list_engagement_recipients` is a full mailing-list dump
// (`user_id`, `email`, `display_name`, `locale`) and it once shipped callable
// with the publishable key — the revoke is the primary control, and an in-body
// service-role JWT-claim check is the second. Existing RPCs may use `auth.role()`;
// new worker RPCs prefer the explicit JWT `role` claim, which is not the deprecated
// helper. This is a gate: a new service-role RPC that omits the guard fails the build.
// ---------------------------------------------------------------------------

/** The signatures granted to `service_role` (with their argument lists). */
function serviceRoleOnlySignatures(sql: string = allSql): string[] {
  const grantedToClients = new Set<string>();
  const grantedToService = new Set<string>();
  // `grant all` also grants EXECUTE, so it must be read exactly as
  // `grantedToClients` reads it. With only `grant execute` here, a worker RPC
  // handed to `service_role` via `grant all on function … to service_role`
  // never entered this set, so its missing in-body role guard was never checked. The
  // `all privileges` long form is the same grant and must match too.
  const re =
    /grant\s+(?:execute|all(?:\s+privileges)?)\s+on\s+function\s+public\.\s*"?([a-z_0-9]+)"?\s*(?:\(([^)]*)\))?\s+to\s+([^;]+);/gi;
  for (const match of sql.matchAll(re)) {
    const roles = match[3].toLowerCase();
    const signature = `${match[1]}(${normalizeArgs(match[2])})`;
    if (/\bservice_role\b/.test(roles)) grantedToService.add(signature);
    // `public` (implicit everyone) is a client grant too, so such a function is
    // not service-role-*only*.
    if (/\b(?:anon|authenticated|public)\b/.test(roles)) grantedToClients.add(signature);
  }
  return [...grantedToService].filter((signature) => !grantedToClients.has(signature)).sort();
}

// Matches explicit JWT-role checks used by existing RPCs and current_user
// checks used by SECURITY INVOKER worker functions.
const serviceRoleGuard =
  /(?:auth\.role\(\)\s*\)?\s*(?:<>|=)\s*'service_role'|auth\.jwt\(\)\s*->>\s*'role'[\s\S]{0,80}(?:<>|=)\s*'service_role'|current_user\s*(?:<>|=)\s*'service_role')/i;

test("the service-role guard matcher reads the latest body and ignores comments (self-test)", () => {
  assert.equal(
    serviceRoleGuard.test(stripSqlComments("begin if (select auth.role()) <> 'service_role' then raise; end if; end;")),
    true,
  );
  assert.equal(
    serviceRoleGuard.test(stripSqlComments("where (select auth.role()) = 'service_role' and p.status = 'active'")),
    true,
  );
  assert.equal(
    serviceRoleGuard.test(stripSqlComments("begin if current_user <> 'service_role' then raise; end if; end;")),
    true,
  );
  assert.equal(
    serviceRoleGuard.test(stripSqlComments("begin if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then raise; end if; end;")),
    true,
  );
  assert.equal(
    serviceRoleGuard.test(stripSqlComments("begin -- auth.jwt() ->> 'role' <> 'service_role'\\n return; end;")),
    false,
  );
  assert.equal(
    serviceRoleGuard.test(stripSqlComments("begin -- auth.role() <> 'service_role'\n return; end;")),
    false,
  );
  // A block comment must not count either.
  assert.equal(
    serviceRoleGuard.test(
      stripSqlComments("begin /* auth.role() <> 'service_role' */ insert into public.t values (1); end;"),
    ),
    false,
  );
});

test("the service-role grant scanner sees `grant all` and excludes client grants (self-test)", () => {
  // Guards the guard: with only `grant execute` the scanner returned `[]` for a
  // `grant all` line, so a worker RPC handed out that way was never checked.
  assert.deepEqual(
    serviceRoleOnlySignatures(
      "grant all on function public.worker_a(text) to service_role;",
    ),
    ["worker_a(text)"],
  );
  assert.deepEqual(
    serviceRoleOnlySignatures(
      "grant execute on function public.worker_b(integer) to service_role;",
    ),
    ["worker_b(integer)"],
  );
  // The `all privileges` long form is the same grant; before the widening it was
  // invisible here, so such a worker RPC was never checked for its auth.role() guard.
  assert.deepEqual(
    serviceRoleOnlySignatures(
      "grant all privileges on function public.worker_c(text) to service_role;",
    ),
    ["worker_c(text)"],
  );
  // A function also reachable by clients (anon/authenticated/public) is not
  // service-role-*only* and must not be reported here.
  assert.deepEqual(
    serviceRoleOnlySignatures(
      "grant all on function public.shared(text) to service_role, public;",
    ),
    [],
  );
});

test(
  "every service-role-only RPC re-checks its JWT role in its own body",
  {},
  () => {
    const offenders: string[] = [];
    for (const signature of serviceRoleOnlySignatures()) {
      const name = signature.slice(0, signature.indexOf("("));
      const body = latestFunctionBodies(name).get(name);
      if (body === undefined) continue; // not a plpgsql/sql body we can read
      if (!serviceRoleGuard.test(stripSqlComments(body))) offenders.push(name);
    }
    assert.deepEqual(
      offenders,
      [],
      `service-role-only RPCs without an explicit service-role guard: ${offenders.join(", ")}`,
    );
  },
);

// ---------------------------------------------------------------------------
// 3. A client grant is always preceded by an explicit revoke.
//
// `revoke ... from public` alone does not remove the per-role EXECUTE entries
// Supabase's `pg_default_acl` creates for `anon`/`authenticated`/`service_role`
// (documented in AGENTS.md and `20261031120000`). Every client-facing grant must
// therefore be preceded — anywhere in the migration set — by a revoke that names
// `anon` *and* `authenticated`, unless it is one of the deliberate public RPCs.
// ---------------------------------------------------------------------------

/** RPCs that are meant to be reachable with the publishable key. */
const deliberatePublicRpcs = new Set([
  "get_public_site_content(text, text[])",
  "get_public_faq(text)",
  "get_public_listing_plans()",
  "get_public_directory()",
  "submit_feedback(text, text, text, integer, text, text)",
  "submit_sales_lead(text, text, text, text, text, integer, text, text)",
  "submit_sales_lead(text, text, text, text, text, integer, text, text, boolean)",
  "submit_support_message(text, text, text, text, text)",
]);

function normalizeArgs(args: string | undefined): string {
  return (args ?? "").replace(/\s+/g, " ").trim();
}

function grantedToClients(sql: string): Set<string> {
  const granted = new Set<string>();
  // `grant (execute|all)` and a role list that names `anon`, `authenticated` *or*
  // `public`. The earlier `grant execute … to (anon|authenticated)` form missed
  // three real exposures: `grant all on function …` (ALL includes EXECUTE),
  // `grant … to public` (the implicit-PUBLIC grant every role inherits), and the
  // paren-less spelling of a zero-argument function (`grant execute on function
  // public.f to anon;`, which Postgres accepts). All three are exactly the shape
  // the repository revokes; ignoring any of them would let a new migration hand a
  // function to every caller and still pass. The `all privileges` long form is the
  // same grant as `all` and must match, or that spelling slips past this gate.
  const re =
    /grant\s+(?:execute|all(?:\s+privileges)?)\s+on\s+function\s+public\.\s*"?([a-z_0-9]+)"?\s*(?:\(([^)]*)\))?\s+to\s+([^;]+);/gi;
  for (const match of sql.matchAll(re)) {
    if (/\b(?:anon|authenticated|public)\b/.test(match[3].toLowerCase())) {
      granted.add(`${match[1]}(${normalizeArgs(match[2])})`);
    }
  }
  return granted;
}

function revokedFromClients(sql: string): Set<string> {
  const revoked = new Set<string>();
  // EXECUTE is the only privilege a function has, so `revoke execute` and
  // `revoke all privileges` remove exactly what `revoke all` does. Accepting only
  // `revoke all` meant the other two spellings were invisible, so a paired revoke
  // written that way read as *missing* and the grant looked unpaired.
  const re =
    /revoke\s+(?:all(?:\s+privileges)?|execute)\s+on\s+function\s+public\.\s*"?([a-z_0-9]+)"?\s*(?:\(([^)]*)\))?\s+from\s+([^;]+);/gi;
  for (const match of sql.matchAll(re)) {
    const roles = match[3].toLowerCase();
    if (/\banon\b/.test(roles) && /\bauthenticated\b/.test(roles)) {
      revoked.add(`${match[1]}(${normalizeArgs(match[2])})`);
    }
  }
  return revoked;
}

test("the grant matcher sees `grant all` and `to public` (self-test)", () => {
  const granted = (sql: string) => [...grantedToClients(sql)];
  assert.deepEqual(granted("grant execute on function public.f(text) to anon;"), ["f(text)"]);
  assert.deepEqual(granted("grant all on function public.f(text) to anon;"), ["f(text)"]);
  assert.deepEqual(granted("grant execute on function public.f(text) to public;"), ["f(text)"]);
  assert.deepEqual(granted("grant execute on function public.f(text) to service_role;"), []);
  // The paren-less form is valid for a zero-argument function and grants the
  // same function. The earlier `\(([^)]*)\)`-only pattern did not see it, so a
  // `grant execute on function public.f to anon;` was invisible to this check.
  assert.deepEqual(granted("grant execute on function public.f to anon;"), ["f()"]);
  assert.deepEqual(granted("grant all on function public.f to public;"), ["f()"]);
  // The `all privileges` long form is the same grant; the shorter `all`-only
  // pattern read it as *no grant at all*, so a function handed to every caller
  // that way slipped past both this check and the service-role scanner.
  assert.deepEqual(granted("grant all privileges on function public.f(text) to anon;"), ["f(text)"]);
  assert.deepEqual(granted("grant all privileges on function public.f to public;"), ["f()"]);
});

test("the revoke matcher sees the paren-less zero-argument form (self-test)", () => {
  const revoked = (sql: string) => [...revokedFromClients(sql)];
  assert.deepEqual(revoked("revoke all on function public.f() from public, anon, authenticated;"), ["f()"]);
  // Valid for a zero-argument function; the earlier pattern required the empty
  // `()` and so missed a revoke written without it.
  assert.deepEqual(revoked("revoke all on function public.f from public, anon, authenticated;"), ["f()"]);
  assert.deepEqual(revoked("revoke all on function public.f from anon;"), []);
  // EXECUTE is a function's only privilege, so these spellings revoke the same
  // thing; reading only `revoke all` marked their paired grants as unpaired.
  assert.deepEqual(revoked("revoke execute on function public.f() from anon, authenticated;"), ["f()"]);
  assert.deepEqual(
    revoked("revoke all privileges on function public.f() from public, anon, authenticated;"),
    ["f()"],
  );
});

test("every client EXECUTE grant is paired with an explicit anon+authenticated revoke", () => {
  const granted = grantedToClients(allSql);
  const revoked = revokedFromClients(allSql);

  const unpaired = [...granted].filter(
    (signature) => !revoked.has(signature) && !deliberatePublicRpcs.has(signature),
  );

  assert.deepEqual(
    unpaired,
    [],
    `client-callable functions granted without a matching revoke: ${unpaired.join(", ")}`,
  );
});

// ---------------------------------------------------------------------------
// 4. The pgTAP privilege ratchet and the migrations agree.
//
// `function_privileges.test.sql` enumerates every signature a client role may
// execute and compares it to a reviewed whitelist. If a migration grants a new
// one and forgets the whitelist, the database job fails — but only after the
// stack boots. Cross-checking the two here turns that into a static failure and
// keeps the whitelist from silently drifting.
// ---------------------------------------------------------------------------

const ratchetFile = new URL(
  "../../supabase/tests/database/function_privileges.test.sql",
  import.meta.url,
);

/**
 * The whitelist and the grant statements spell the same signature differently —
 * the ratchet uses `pg_get_function_identity_arguments` (names *and* types, e.g.
 * `apply_to_job(_job_id uuid, _cover_letter text)`), a `grant execute` uses types
 * only (`apply_to_job(uuid, text)`). Both describe the same function, so the
 * comparison keys on name + arity rather than the literal text.
 */
function nameArity(signature: string): string {
  const match = signature.match(/^([a-z_]+)\(([\s\S]*)\)$/);
  if (!match) return signature;
  return `${match[1]}/${countArguments(match[2])}`;
}

function countArguments(args: string): number {
  const trimmed = args.trim();
  if (trimmed.length === 0) return 0;
  let depth = 0;
  let count = 1;
  for (const character of trimmed) {
    if (character === "(" || character === "[") depth += 1;
    else if (character === ")" || character === "]") depth -= 1;
    else if (character === "," && depth === 0) count += 1;
  }
  return count;
}

function whitelistedSignatures(): Set<string> {
  const sql = readFileSync(ratchetFile, "utf8");
  // The whitelist is the single `array[ ... ]::text[]` literal in the file.
  const block = sql.match(/array\[([\s\S]*?)\]::text\[\]/);
  assert.ok(block, "could not find the whitelist array in function_privileges.test.sql");
  return new Set([...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1].replace(/\s+/g, " ").trim()));
}

test("the pgTAP whitelist is not empty and covers the deliberate public RPCs", () => {
  const whitelist = whitelistedSignatures();
  assert.ok(whitelist.size > 20, `whitelist looks truncated: ${whitelist.size} entries`);

  const whitelistedArity = new Set([...whitelist].map(nameArity));
  for (const rpc of deliberatePublicRpcs) {
    assert.ok(
      whitelistedArity.has(nameArity(rpc)),
      `${rpc} is granted to clients but absent from the ratchet whitelist`,
    );
  }
});

test("the ratchet whitelist and the migration grants do not drift", () => {
  const whitelist = whitelistedSignatures();
  const granted = grantedToClients(allSql);
  const revoked = revokedFromClients(allSql);
  const effectiveGranted = new Set([...granted].filter((signature) => !revoked.has(signature)));

  const whitelistedArity = new Set([...whitelist].map(nameArity));

  // Every deliberately-granted signature must be whitelisted.
  const notWhitelisted = [...effectiveGranted].filter((signature) => !whitelistedArity.has(nameArity(signature)));
  assert.deepEqual(
    notWhitelisted,
    [],
    `migrations grant these to clients but the pgTAP ratchet does not list them: ${notWhitelisted.join(", ")}`,
  );

  // The whitelist also ratchets protected RPCs that are explicitly revoked
  // before pgTAP enumerates their effective client EXECUTE access.  Treat both
  // an effective migration grant and an explicit paired revoke as evidence that
  // the signature exists in migrations, rather than calling every revoke-only
  // RPC stale.
  const grantedOrRevokedArity = new Set([
    ...[...effectiveGranted].map(nameArity),
    ...[...revoked].map(nameArity),
  ]);
  const notGranted = [...whitelist].filter(
    (signature) => !grantedOrRevokedArity.has(nameArity(signature)),
  );
  assert.deepEqual(
    notGranted,
    [],
    `the pgTAP ratchet lists signatures absent from migration grants and revokes: ${notGranted.join(", ")}`,
  );
});
