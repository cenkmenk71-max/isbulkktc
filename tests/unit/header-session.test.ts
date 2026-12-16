import assert from "node:assert/strict";
import test from "node:test";

import {
  headerDashboardHrefs,
  resolveHeaderDashboardHref,
} from "../../src/features/identity/header-session";

test("legacy employer owners land on the company dashboard from the header", () => {
  assert.equal(
    resolveHeaderDashboardHref(true, null),
    headerDashboardHrefs.employer,
  );
  assert.equal(headerDashboardHrefs.employer, "/company/dashboard");
});

test("an explicitly selected employer workspace opens before a company exists", () => {
  assert.equal(
    resolveHeaderDashboardHref(false, "employer"),
    headerDashboardHrefs.employer,
  );
});

test("an explicitly selected candidate workspace takes precedence over company membership", () => {
  assert.equal(
    resolveHeaderDashboardHref(true, "candidate"),
    headerDashboardHrefs.candidate,
  );
});

test("legacy accounts without an employer membership land on the candidate dashboard", () => {
  assert.equal(
    resolveHeaderDashboardHref(false, null),
    headerDashboardHrefs.candidate,
  );
  assert.equal(headerDashboardHrefs.candidate, "/profile/dashboard");
});
