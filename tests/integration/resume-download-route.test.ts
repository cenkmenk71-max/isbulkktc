import assert from "node:assert/strict";
import test from "node:test";

import {
  fakeAuthUser,
  installBoundaryMocks,
  recorded,
  resetBoundary,
  type FakeSupabaseScript,
} from "./support/harness";

installBoundaryMocks();

const CANDIDATE = "00000000-0000-4000-8000-000000000001";
const EMPLOYER = "00000000-0000-4000-8000-000000000002";
const OTHER_EMPLOYER = "00000000-0000-4000-8000-000000000003";
const COMPANY = "00000000-0000-4000-8000-000000000004";
const JOB = "00000000-0000-4000-8000-000000000005";
const APPLICATION = "00000000-0000-4000-8000-000000000006";
const OTHER_APPLICATION = "00000000-0000-4000-8000-000000000007";
const RESUME = "00000000-0000-4000-8000-000000000008";
const APP_ORIGIN = "https://isbulkktc.test";

function resumeRow() {
  return {
    id: RESUME,
    candidate_id: CANDIDATE,
    original_filename: "Ada CV.pdf",
    storage_path: `${CANDIDATE}/resume.pdf`,
    mime_type: "application/pdf",
    status: "uploaded",
  };
}

function resetDownloadBoundary(
  userId: string | undefined,
  serviceTables: FakeSupabaseScript["tables"] = {},
) {
  const userScript: FakeSupabaseScript = {
    user: userId ? fakeAuthUser({ id: userId }) : undefined,
  };
  const serviceScript: FakeSupabaseScript = {
    tables: {
      resumes: { data: resumeRow(), error: null },
      profiles: { data: { status: "active" }, error: null },
      applications: {
        data: { job_id: JOB, resume_id: RESUME },
        error: null,
      },
      jobs: { data: { company_id: COMPANY }, error: null },
      company_members: { data: { user_id: EMPLOYER, company_id: COMPANY }, error: null },
      "private-resumes": { data: new Blob(["%PDF-test"]), error: null },
      ...(serviceTables ?? {}),
    },
  };

  resetBoundary(userScript, serviceScript);
}

async function getResumeDownload(applicationId?: string) {
  const { GET } = await import("@/app/api/resumes/[id]/download/route");
  const query = applicationId ? `?applicationId=${applicationId}` : "";
  return GET(
    new Request(`${APP_ORIGIN}/api/resumes/${RESUME}/download${query}`),
    { params: Promise.resolve({ id: RESUME }) },
  );
}

function storageDownloadCalls() {
  return recorded.supabase.filter(
    (call) =>
      call.kind === "from" &&
      call.table === "private-resumes" &&
      call.ops.some((op) => op.startsWith("download:")),
  );
}

test("the candidate can download their own resume without an application id", async () => {
  resetDownloadBoundary(CANDIDATE);

  const response = await getResumeDownload();

  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-disposition") ?? "",
    /filename\*=UTF-8''Ada%20CV.pdf/,
  );
  assert.equal(storageDownloadCalls().length, 1);
});

test("the employer can download the resume attached to the requested application", async () => {
  resetDownloadBoundary(EMPLOYER);

  const response = await getResumeDownload(APPLICATION);

  assert.equal(response.status, 200);
  assert.equal(storageDownloadCalls().length, 1);
  const applicationLookup = recorded.supabase.find(
    (call) => call.kind === "from" && call.table === "applications",
  );
  assert.ok(applicationLookup);
  if (applicationLookup.kind !== "from") {
    throw new Error("Expected an applications from call.");
  }
  assert.ok(applicationLookup.ops.includes(`eq:id="${APPLICATION}"`));
  assert.ok(applicationLookup.ops.includes(`eq:resume_id="${RESUME}"`));
});

test("a different company member cannot download the resume", async () => {
  resetDownloadBoundary(OTHER_EMPLOYER, {
    company_members: { data: null, error: null },
  });

  const response = await getResumeDownload(APPLICATION);

  assert.equal(response.status, 403);
  assert.equal(storageDownloadCalls().length, 0);
});

test("an application not attached to the resume cannot authorize download", async () => {
  resetDownloadBoundary(EMPLOYER, {
    applications: { data: null, error: null },
  });

  const response = await getResumeDownload(OTHER_APPLICATION);

  assert.equal(response.status, 403);
  assert.equal(storageDownloadCalls().length, 0);
  assert.equal(
    recorded.supabase.some((call) => call.kind === "from" && call.table === "jobs"),
    false,
  );
});

test("an anonymous visitor cannot download a resume", async () => {
  resetDownloadBoundary(undefined);

  const response = await getResumeDownload(APPLICATION);

  assert.equal(response.status, 403);
  assert.equal(storageDownloadCalls().length, 0);
});

test("a suspended candidate cannot download their own resume", async () => {
  resetDownloadBoundary(CANDIDATE, {
    profiles: { data: { status: "suspended" }, error: null },
  });

  const response = await getResumeDownload();

  assert.equal(response.status, 403);
  assert.equal(storageDownloadCalls().length, 0);
});