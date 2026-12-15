import assert from "node:assert/strict";
import test from "node:test";

import {
  headerDashboardHrefs,
  resolveHeaderDashboardHref,
} from "../../src/features/identity/header-session";

test("an employer-only account lands in the employer workspace", () => {
  assert.equal(
    resolveHeaderDashboardHref(true, false),
    headerDashboardHrefs.employer,
  );
});

test("a candidate-only account lands in the candidate workspace", () => {
  assert.equal(
    resolveHeaderDashboardHref(false, true),
    headerDashboardHrefs.candidate,
  );
});

test("an account with both workspaces lands in the explicit workspace centre", () => {
  assert.equal(
    resolveHeaderDashboardHref(true, true),
    headerDashboardHrefs.workspaces,
  );
});

test("an authenticated account without either workspace starts at the workspace centre", () => {
  assert.equal(
    resolveHeaderDashboardHref(false, false),
    headerDashboardHrefs.workspaces,
  );
});
