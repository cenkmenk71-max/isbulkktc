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
