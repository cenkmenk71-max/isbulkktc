import assert from "node:assert/strict";
import test from "node:test";

import {
  headerDashboardHrefs,
  resolveHeaderDashboardHref,
} from "../../src/features/identity/header-session";

test("the selected candidate workspace routes to the candidate dashboard", () => {
  assert.equal(
    resolveHeaderDashboardHref("candidate", ["candidate", "employer"]),
    headerDashboardHrefs.candidate,
  );
  assert.equal(headerDashboardHrefs.candidate, "/profile/dashboard");
});

test("the selected employer workspace routes to the company dashboard", () => {
  assert.equal(
    resolveHeaderDashboardHref("employer", ["candidate", "employer"]),
    headerDashboardHrefs.employer,
  );
  assert.equal(headerDashboardHrefs.employer, "/company/dashboard");
});

test("a dual account respects its explicit selected workspace instead of company membership", () => {
  assert.equal(
    resolveHeaderDashboardHref("candidate", ["candidate", "employer"]),
    headerDashboardHrefs.candidate,
  );
});

test("an invalid selected workspace falls back only to an active workspace", () => {
  assert.equal(
    resolveHeaderDashboardHref("employer", ["candidate"]),
    headerDashboardHrefs.candidate,
  );
});

test("an administrator without a candidate or employer workspace lands on the account directory", () => {
  assert.equal(resolveHeaderDashboardHref(null, [], true), "/admin/accounts");
});

test("an unclassified user without an administrator role lands on the public home page", () => {
  assert.equal(resolveHeaderDashboardHref(null, []), "/");
});
