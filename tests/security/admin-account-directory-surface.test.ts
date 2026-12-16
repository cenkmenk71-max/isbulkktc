import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync(
  new URL("../../src/app/[locale]/(admin)/admin/accounts/page.tsx", import.meta.url),
  "utf8",
);
const dal = readFileSync(
  new URL("../../src/server/dal/admin-account-directory.ts", import.meta.url),
  "utf8",
);

test("account directory checks AAL2 before requesting user records", () => {
  assert.match(page, /getPlatformAdminMfaStatus\(\)/);
  assert.match(page, /if \(!mfa\.aal2\)/);
  assert.ok(
    page.indexOf("if (!mfa.aal2)") < page.indexOf("getAdminAccountDirectory("),
    "directory data must not be queried before the page confirms AAL2",
  );
  assert.match(dal, /^import "server-only";/);
  assert.match(dal, /getPlatformAdminMfaStatus\(\)/);
  assert.match(dal, /if \(!mfa\.aal2\)/);
  assert.match(dal, /createSupabaseServiceClient\(\)/);
  assert.match(dal, /service\.auth\.admin\.getUserById/);
});

test("classification is derived from canonical workspace evidence, not the last selected mode", () => {
  const classifier = readFileSync(
    new URL("../../src/features/admin/account-classification.ts", import.meta.url),
    "utf8",
  );
  assert.match(classifier, /activeAccountTypes: readonly AccountType\[\]/);
  assert.match(classifier, /activeAccountTypes\.includes\("candidate"\)/);
  assert.match(classifier, /activeAccountTypes\.includes\("employer"\)/);
  assert.match(classifier, /if \(hasCandidateWorkspace && hasEmployerWorkspace\) return "both"/);
  assert.doesNotMatch(classifier, /accountAudience|account_audience|hasCandidateProfile|activeCompanyMembershipCount/);
});
