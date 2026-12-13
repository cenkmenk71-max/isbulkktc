import assert from "node:assert/strict";
import test from "node:test";

import {
  fakeAuthUser,
  fakeProfileRow,
  installBoundaryMocks,
  isRedirect,
  recorded,
  resetBoundary,
  type SupabaseCall,
} from "./support/harness";

installBoundaryMocks();

const ADMIN_ID = "00000000-0000-4000-8000-000000000001";
const PROSPECT_ID = "00000000-0000-4000-8000-000000000101";
const SOURCE_ID = "00000000-0000-4000-8000-000000000201";
const CONTACT_ID = "00000000-0000-4000-8000-000000000301";

type Tables = Record<string, { data: unknown; error: unknown; count?: number | null }>;

function signedInAdmin(tables: Tables = {}, assuranceLevel: "aal1" | "aal2" = "aal2") {
  resetBoundary({
    user: fakeAuthUser({ id: ADMIN_ID }),
    assuranceLevel,
    tables: {
      profiles: { data: fakeProfileRow({ id: ADMIN_ID }), error: null },
      user_roles: { data: { role: "platform_admin" }, error: null },
      ...tables,
    },
    rpcs: {
      has_platform_role: { data: assuranceLevel === "aal2", error: null },
    },
  });
}

function tableCalls(table: string): Extract<SupabaseCall, { kind: "from" }>[] {
  return recorded.supabase.filter(
    (call): call is Extract<SupabaseCall, { kind: "from" }> =>
      call.kind === "from" && call.table === table,
  );
}

const prospect = {
  id: PROSPECT_ID,
  identity_key: "north-star-hotel",
  prospect_type: "company",
  display_name: "North Star Hotel",
  status: "needs_review",
};

test("outreach CRM requires an AAL2 platform administrator before reading prospect data", async () => {
  signedInAdmin({}, "aal1");

  const { getOutreachProspects } = await import("../../src/features/admin/outreach-prospect-actions");

  await assert.rejects(
    () => getOutreachProspects(),
    (error: unknown) => isRedirect(error),
  );
  assert.deepEqual(tableCalls("outreach_prospects"), []);
});

test("AAL2 administrator can read a source-backed prospect with channel-specific permissions", async () => {
  signedInAdmin({
    outreach_prospects: { data: [prospect], error: null, count: 1 },
    outreach_prospect_sources: {
      data: [{
        id: SOURCE_ID,
        prospect_id: PROSPECT_ID,
        source_url: "https://north-star.example.invalid/careers",
        page_number: 1,
        source_label: "Official careers page",
        publisher_name: "North Star Hotel",
      }],
      error: null,
      count: 1,
    },
    outreach_prospect_contacts: {
      data: [{
        id: CONTACT_ID,
        prospect_id: PROSPECT_ID,
        source_id: SOURCE_ID,
        contact_kind: "email",
        contact_role: "employer",
        contact_display_name: "Human Resources",
        value_original: "hr@example.invalid",
      }],
      error: null,
      count: 1,
    },
    outreach_prospect_job_needs: {
      data: [{
        prospect_id: PROSPECT_ID,
        source_id: SOURCE_ID,
        position_title: "Front Desk Agent",
        location_text: "Kyrenia",
        employment_type: "full_time",
        deadline_local_text: null,
        status: "needs_verification",
      }],
      error: null,
      count: 1,
    },
    outreach_contact_permissions: {
      data: [{
        contact_id: CONTACT_ID,
        channel: "email",
        permission_status: "not_established",
      }],
      error: null,
      count: 1,
    },
  });

  const { getOutreachProspects } = await import("../../src/features/admin/outreach-prospect-actions");
  const result = await getOutreachProspects();

  assert.equal(result.available, true);
  assert.equal(result.prospects.length, 1);
  assert.deepEqual(result.prospects[0], {
    id: PROSPECT_ID,
    identityKey: "north-star-hotel",
    displayName: "North Star Hotel",
    prospectType: "company",
    status: "needs_review",
    sources: [{
      id: SOURCE_ID,
      pageNumber: 1,
      sourceLabel: "Official careers page",
      publisherName: "North Star Hotel",
      sourceUrl: "https://north-star.example.invalid/careers",
    }],
    contacts: [{
      id: CONTACT_ID,
      kind: "email",
      role: "employer",
      displayName: "Human Resources",
      value: "hr@example.invalid",
      sourceLabel: "Official careers page",
      sourceUrl: "https://north-star.example.invalid/careers",
      permissions: [{ channel: "email", status: "not_established" }],
    }],
    jobNeeds: [{
      positionTitle: "Front Desk Agent",
      locationText: "Kyrenia",
      employmentType: "full_time",
      deadlineLocalText: null,
      status: "needs_verification",
      sourceLabel: "Official careers page",
      sourceUrl: "https://north-star.example.invalid/careers",
    }],
  });

  for (const table of [
    "outreach_prospect_sources",
    "outreach_prospect_contacts",
    "outreach_prospect_job_needs",
    "outreach_contact_permissions",
  ]) {
    const call = tableCalls(table)[0];
    assert.ok(call, `expected a bounded read from ${table}`);
    assert.ok(
      call.ops.some((op) => op.includes('{"count":"exact"}')),
      `${table} must request an exact count to detect PostgREST truncation`,
    );
  }
});

test("CRM fails closed when exact related-row count exceeds the supported limit", async () => {
  const prospects = Array.from({ length: 25 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    identity_key: `prospect-${index + 1}`,
    prospect_type: "company",
    display_name: `Company ${index + 1}`,
    status: "needs_review",
  }));

  signedInAdmin({
    outreach_prospects: { data: prospects, error: null, count: 25 },
    // PostgREST can return only max_rows records while still reporting the
    // exact total. Simulate that truncated payload with a count above the cap.
    outreach_prospect_sources: { data: [], error: null, count: 1001 },
    outreach_prospect_contacts: { data: [], error: null, count: 0 },
    outreach_prospect_job_needs: { data: [], error: null, count: 0 },
  });

  const { getOutreachProspects } = await import("../../src/features/admin/outreach-prospect-actions");
  const result = await getOutreachProspects();

  assert.deepEqual(result, {
    available: false,
    prospects: [],
    page: 1,
    hasNextPage: false,
  });
  const sourceCall = tableCalls("outreach_prospect_sources")[0];
  assert.ok(sourceCall);
  assert.ok(sourceCall.ops.includes("range:0-999"));
});

test("CRM fails closed when a related query is truncated below the row cap", async () => {
  signedInAdmin({
    outreach_prospects: { data: [prospect], error: null, count: 1 },
    outreach_prospect_sources: { data: [], error: null, count: 1 },
    outreach_prospect_contacts: { data: [], error: null, count: 0 },
    outreach_prospect_job_needs: { data: [], error: null, count: 0 },
  });

  const { getOutreachProspects } = await import("../../src/features/admin/outreach-prospect-actions");
  const result = await getOutreachProspects();

  assert.deepEqual(result, {
    available: false,
    prospects: [],
    page: 1,
    hasNextPage: false,
  });
});

test("CRM fails closed when the permission query is truncated below the row cap", async () => {
  signedInAdmin({
    outreach_prospects: { data: [prospect], error: null, count: 1 },
    outreach_prospect_sources: {
      data: [{
        id: SOURCE_ID,
        prospect_id: PROSPECT_ID,
        source_url: "https://north-star.example.invalid/careers",
        page_number: 1,
        source_label: "Official careers page",
        publisher_name: "North Star Hotel",
      }],
      error: null,
      count: 1,
    },
    outreach_prospect_contacts: {
      data: [{
        id: CONTACT_ID,
        prospect_id: PROSPECT_ID,
        source_id: SOURCE_ID,
        contact_kind: "email",
        contact_role: "employer",
        contact_display_name: "Human Resources",
        value_original: "hr@example.invalid",
      }],
      error: null,
      count: 1,
    },
    outreach_prospect_job_needs: { data: [], error: null, count: 0 },
    outreach_contact_permissions: { data: [], error: null, count: 1 },
  });

  const { getOutreachProspects } = await import("../../src/features/admin/outreach-prospect-actions");
  const result = await getOutreachProspects();

  assert.deepEqual(result, {
    available: false,
    prospects: [],
    page: 1,
    hasNextPage: false,
  });
});

test("CRM fails closed when PostgREST does not provide an exact related-row count", async () => {
  signedInAdmin({
    outreach_prospects: { data: [prospect], error: null, count: 1 },
    outreach_prospect_sources: { data: [], error: null, count: null },
    outreach_prospect_contacts: { data: [], error: null, count: 0 },
    outreach_prospect_job_needs: { data: [], error: null, count: 0 },
  });

  const { getOutreachProspects } = await import("../../src/features/admin/outreach-prospect-actions");
  const result = await getOutreachProspects();

  assert.equal(result.available, false);
  assert.deepEqual(result.prospects, []);
});
