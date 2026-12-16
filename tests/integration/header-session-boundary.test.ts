import assert from "node:assert/strict";
import test from "node:test";

import {
  fakeAuthUser,
  fakeProfileRow,
  installBoundaryMocks,
  recorded,
  resetBoundary,
  type TableOutcome,
} from "./support/harness";

installBoundaryMocks();

const ID = "00000000-0000-4000-8000-000000000001";

function headerSession() {
  return import("@/features/identity/header-session-actions");
}

function fromCalls(table: string) {
  return recorded.supabase.filter(
    (call): call is Extract<(typeof recorded.supabase)[number], { kind: "from" }> =>
      call.kind === "from" && call.table === table,
  );
}

function signedInTables(
  accountTypes: TableOutcome = { data: [], error: null, count: 0 },
) {
  return {
    profiles: { data: fakeProfileRow(), error: null },
    user_account_types: accountTypes,
    user_roles: { data: null, error: null, count: 0 },
  };
}

test("a visitor with no session reports signed out without reading workspace data", async () => {
  resetBoundary({ user: undefined, tables: signedInTables() });
  const { getHeaderSession } = await headerSession();

  assert.deepEqual(await getHeaderSession(), { signedIn: false });
  assert.deepEqual(fromCalls("user_account_types"), []);
});

test("a suspended profile reports signed out", async () => {
  resetBoundary({
    user: fakeAuthUser(),
    tables: {
      profiles: { data: fakeProfileRow({ status: "suspended" }), error: null },
      user_account_types: {
        data: [{ account_type: "candidate", status: "active" }],
        error: null,
        count: 1,
      },
    },
  });
  const { getHeaderSession } = await headerSession();

  assert.deepEqual(await getHeaderSession(), { signedIn: false });
  assert.deepEqual(fromCalls("user_account_types"), []);
});

test("a candidate-only account exposes only the candidate workspace", async () => {
  resetBoundary({
    user: fakeAuthUser(),
    tables: signedInTables({
      data: [{ account_type: "candidate", status: "active" }],
      error: null,
      count: 1,
    }),
  });
  const { getHeaderSession } = await headerSession();

  assert.deepEqual(await getHeaderSession(), {
    signedIn: true,
    displayName: "Ada Lovelace",
    dashboardHref: "/profile/dashboard",
    isPlatformAdmin: false,
    candidateWorkspace: true,
    employerWorkspace: false,
    candidateWorkspaceSuspended: false,
    employerWorkspaceSuspended: false,
  });

  const [query] = fromCalls("user_account_types");
  assert.ok(query, "the header must read the signed-in user's own workspace rows");
  assert.ok(query.ops.includes(`eq:user_id="${ID}"`));
});

test("an employer-only account exposes the employer workspace without company data access", async () => {
  resetBoundary({
    user: fakeAuthUser(),
    tables: signedInTables({
      data: [{ account_type: "employer", status: "active" }],
      error: null,
      count: 1,
    }),
  });
  const { getHeaderSession } = await headerSession();

  assert.deepEqual(await getHeaderSession(), {
    signedIn: true,
    displayName: "Ada Lovelace",
    dashboardHref: "/company/dashboard",
    isPlatformAdmin: false,
    candidateWorkspace: false,
    employerWorkspace: true,
    candidateWorkspaceSuspended: false,
    employerWorkspaceSuspended: false,
  });
  assert.deepEqual(
    fromCalls("company_members"),
    [],
    "header workspace participation must not imply access to a company membership",
  );
});

test("a dual-workspace account exposes both workspaces with a stable candidate default", async () => {
  resetBoundary({
    user: fakeAuthUser(),
    tables: signedInTables({
      data: [
        { account_type: "candidate", status: "active" },
        { account_type: "employer", status: "active" },
      ],
      error: null,
      count: 2,
    }),
  });
  const { getHeaderSession } = await headerSession();

  const session = await getHeaderSession();
  assert.equal(session.signedIn, true);
  if (!session.signedIn) throw new Error("expected a signed-in session");
  assert.equal(session.candidateWorkspace, true);
  assert.equal(session.employerWorkspace, true);
  assert.equal(session.dashboardHref, "/profile/dashboard");
});

test("unclassified accounts get an activation entry instead of an inferred workspace", async () => {
  resetBoundary({
    user: fakeAuthUser(),
    tables: signedInTables(),
  });
  const { getHeaderSession } = await headerSession();

  const session = await getHeaderSession();
  assert.equal(session.signedIn, true);
  if (!session.signedIn) throw new Error("expected a signed-in session");
  assert.equal(session.dashboardHref, "/");
  assert.equal(session.candidateWorkspace, false);
  assert.equal(session.employerWorkspace, false);
});

test("admin-suspended workspace flags remain visible but never active", async () => {
  resetBoundary({
    user: fakeAuthUser(),
    tables: signedInTables({
      data: [
        { account_type: "candidate", status: "suspended" },
        { account_type: "employer", status: "active" },
      ],
      error: null,
      count: 2,
    }),
  });
  const { getHeaderSession } = await headerSession();

  const session = await getHeaderSession();
  assert.equal(session.signedIn, true);
  if (!session.signedIn) throw new Error("expected a signed-in session");
  assert.equal(session.candidateWorkspace, false);
  assert.equal(session.candidateWorkspaceSuspended, true);
  assert.equal(session.employerWorkspace, true);
  assert.equal(session.employerWorkspaceSuspended, false);
});

test("a workspace lookup failure fails closed to the unclassified state", async () => {
  resetBoundary({
    user: fakeAuthUser(),
    tables: {
      profiles: { data: fakeProfileRow(), error: null },
      user_account_types: { data: null, error: { code: "57014" }, count: null },
      user_roles: { data: null, error: null, count: 0 },
    },
  });
  const { getHeaderSession } = await headerSession();

  await assert.rejects(
    getHeaderSession(),
    /workspace memberships could not be loaded/i,
  );
});
