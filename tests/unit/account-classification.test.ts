import assert from "node:assert/strict";
import test from "node:test";

import { classifyAccountWorkspaces } from "@/features/admin/account-classification";

test("classifies an active candidate workspace even before a candidate profile is completed", () => {
  assert.equal(classifyAccountWorkspaces(["candidate"]), "candidate");
});

test("classifies an employer workspace before the user creates a company", () => {
  assert.equal(classifyAccountWorkspaces(["employer"]), "employer");
});

test("classifies one auth identity with both active workspaces as both", () => {
  assert.equal(classifyAccountWorkspaces(["candidate", "employer"]), "both");
  assert.equal(classifyAccountWorkspaces(["employer", "candidate"]), "both");
});

test("does not infer an active classification from no active workspace rows", () => {
  assert.equal(classifyAccountWorkspaces([]), "unclassified");
});
import assert from "node:assert/strict";
import test from "node:test";

import { classifyAccountWorkspaces } from "@/features/admin/account-classification";

test("classifies a candidate-only account from its candidate profile", () => {
  assert.equal(classifyAccountWorkspaces(true, 0), "candidate");
});

test("classifies an employer-only account from active company membership", () => {
  assert.equal(classifyAccountWorkspaces(false, 1), "employer");
  assert.equal(classifyAccountWorkspaces(false, 3), "employer");
});

test("classifies one identity with both workspaces as both", () => {
  assert.equal(classifyAccountWorkspaces(true, 1), "both");
  assert.equal(classifyAccountWorkspaces(true, 4), "both");
});

test("does not infer an account type from an absent profile or inactive membership", () => {
  assert.equal(classifyAccountWorkspaces(false, 0), "unclassified");
});
