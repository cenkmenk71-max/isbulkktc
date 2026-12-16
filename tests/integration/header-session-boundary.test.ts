import assert from "node:assert/strict";
import test from "node:test";

import {
  fakeAuthUser,
  fakeProfileRow,
  installBoundaryMocks,
  recorded,
  resetBoundary,
} from "./support/harness";

installBoundaryMocks();

const ID = "00000000-0000-4000-8000-000000000001";
const headerSession = () => import("@/features/identity/header-session-actions");

function fromCalls(table: string) {
  return recorded.supabase.filter(
    (call): call is Extract<(typeof recorded.supabase)[number], { kind: "from" }> =>
      call.kind === "from" && call.table === table,
  );
}

function activeWorkspaceTables(
  workspace: "candidate" | "employer" | null,
  status: "active" | "suspended" = "active",
) {
  return {
    profiles: {
      data: fakeProfileRow({
        id: ID,
        status,
        account_audience: workspace,
      }),
      error: null,
    },
    user_account_types: {
      data: workspace
        ? [{ user_id: ID, account_type: workspace, status: "active" }]
        : [],
      error: null,
    },
  };
}

test("signed-out and inactive accounts never receive a workspace dashboard", async () => {
  resetBoundary({ user: null });
  const { getHeaderSession } = await headerSession();
  assert.deepEqual(await getHeaderSession(), { signedIn: false });

  resetBoundary({
    user: fakeAuthUser({ id: ID }),
    tables: activeWorkspaceTables("employer", "suspended"),
  });
  assert.deepEqual(await getHeaderSession(), { signedIn: false });
  assert.deepEqual(fromCalls("user_account_types"), []);
});

test("an explicitly selected employer workspace resolves to the company dashboard", async () => {
  resetBoundary({
    user: fakeAuthUser({ id: ID }),
    tables: activeWorkspaceTables("employer"),
  });
  const { getHeaderSession } = await headerSession();

  assert.deepEqual(await getHeaderSession(), {
    signedIn: true,
    displayName: "Ada Lovelace",
    dashboardHref: "/company/dashboard",
    isPlatformAdmin: false,
    activeWorkspaces: ["employer"],
    suspendedWorkspaces: [],
    selectedWorkspace: "employer",
  });

  const [lookup] = fromCalls("user_account_types");
  assert.ok(lookup, "the persistent workspace lookup was not issued");
  assert.ok(lookup.ops.some((op) => op === `eq:user_id="${ID}"`));
  assert.deepEqual(fromCalls("company_members"), [],
    "header routing must not infer the selected workspace from company membership");
});

test("an explicitly selected candidate workspace stays on the candidate dashboard without company membership", async () => {
  resetBoundary({
    user: fakeAuthUser({ id: ID }),
    tables: {
      ...activeWorkspaceTables("candidate"),
      company_members: {
        data: [{ company_id: "00000000-0000-4000-8000-0000000000c1", user_id: ID, membership_role: "owner", status: "active" }],
        error: null,
      },
    },
  });
  const { getHeaderSession } = await headerSession();

  assert.deepEqual(await getHeaderSession(), {
    signedIn: true,
    displayName: "Ada Lovelace",
    dashboardHref: "/profile/dashboard",
    isPlatformAdmin: false,
    activeWorkspaces: ["candidate"],
    suspendedWorkspaces: [],
    selectedWorkspace: "candidate",
  });
  assert.deepEqual(fromCalls("company_members"), [],
    "candidate mode must remain independent of employer memberships");
});

test("a workspace lookup failure fails closed to a signed-out header", async () => {
  resetBoundary({
    user: fakeAuthUser({ id: ID }),
    tables: {
      profiles: { data: fakeProfileRow({ id: ID, account_audience: "candidate" }), error: null },
      user_account_types: { data: null, error: { code: "57014", message: "workspace lookup timeout" } },
    },
  });
  const { getHeaderSession } = await headerSession();

  assert.deepEqual(await getHeaderSession(), { signedIn: false });
});

test("a platform administrator without a candidate or employer workspace lands on the admin directory", async () => {
  resetBoundary({
    user: fakeAuthUser({ id: ID }),
    tables: {
      ...activeWorkspaceTables(null),
      user_roles: { data: [{ user_id: ID, role: "platform_admin" }], error: null },
    },
  });
  const { getHeaderSession } = await headerSession();

  assert.deepEqual(await getHeaderSession(), {
    signedIn: true,
    displayName: "Ada Lovelace",
    dashboardHref: "/admin/accounts",
    isPlatformAdmin: true,
    activeWorkspaces: [],
    suspendedWorkspaces: [],
    selectedWorkspace: null,
  });
});
