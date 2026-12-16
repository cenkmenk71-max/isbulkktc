import assert from "node:assert/strict";
import test from "node:test";

import {
  headerDashboardHrefs,
  resolveHeaderDashboardHref,
} from "../../src/features/identity/header-session";

test("candidate-only users land on the candidate dashboard", () => {
  assert.equal(
    resolveHeaderDashboardHref(true, false),
    headerDashboardHrefs.candidate,
  );
});

test("employer-only users land on the employer dashboard", () => {
  assert.equal(
    resolveHeaderDashboardHref(false, true),
    headerDashboardHrefs.employer,
  );
});

test("dual-workspace users have a stable candidate default and can switch to employer", () => {
  assert.equal(
    resolveHeaderDashboardHref(true, true),
    headerDashboardHrefs.candidate,
  );
  assert.equal(headerDashboardHrefs.employer, "/company/dashboard");
});

test("unclassified active accounts are directed to the workspace activation entry", () => {
  assert.equal(
    resolveHeaderDashboardHref(false, false),
    headerDashboardHrefs.home,
  );
});
