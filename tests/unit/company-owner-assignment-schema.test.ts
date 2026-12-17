import assert from "node:assert/strict";
import testCase from "node:test";
import { companyOwnerAssignmentSchema } from "../../src/features/companies/schemas";

const companyId = "00000000-0000-4000-8000-000000000001";

testCase("admin employer owner assignment requires a valid company and e-mail", () => {
  const valid = companyOwnerAssignmentSchema.safeParse({
    companyId,
    employerEmail: "  EMPLOYER@example.com  ",
  });
  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal(valid.data.employerEmail, "employer@example.com");
  }

  assert.equal(
    companyOwnerAssignmentSchema.safeParse({
      companyId: "not-a-uuid",
      employerEmail: "employer@example.com",
    }).success,
    false,
  );
  assert.equal(
    companyOwnerAssignmentSchema.safeParse({
      companyId,
      employerEmail: "not-an-email",
    }).success,
    false,
  );
  assert.equal(
    companyOwnerAssignmentSchema.safeParse({
      companyId,
      employerEmail: `a${"x".repeat(250)}@example.com`,
    }).success,
    false,
  );
});
