import assert from "node:assert/strict";
import test from "node:test";

import {
  fakeAuthUser,
  fakeProfileRow,
  installBoundaryMocks,
  recorded,
  resetBoundary,
  type SupabaseCall,
} from "./support/harness";

installBoundaryMocks();

const USER = "00000000-0000-4000-8000-000000000001";
const RESUME_ID = "00000000-0000-4000-8000-0000000000e1";

function resumeFile(name: string, bytes: number[]): File {
  return new File([Uint8Array.from(bytes)], name, { type: "application/pdf" });
}

function resumeForm(file: File): FormData {
  const data = new FormData();
  data.set("resumeFile", file);
  return data;
}

function signedIn(script: Parameters<typeof resetBoundary>[0] = {}) {
  resetBoundary({
    user: fakeAuthUser({ id: USER }),
    tables: { profiles: { data: fakeProfileRow({ id: USER }), error: null } },
    ...script,
  });
}

const actions = () => import("@/features/candidates/actions");

function rpcCalls(name: string) {
  return recorded.supabase.filter(
    (call): call is { kind: "rpc"; name: string; args: Record<string, unknown> } =>
      call.kind === "rpc" && call.name === name,
  );
}

test("registerCandidateResume refuses an anonymous caller", async () => {
  resetBoundary({ user: undefined });

  const { registerCandidateResume } = await actions();
  const state = await registerCandidateResume(
    { status: "idle", message: "idle" },
    resumeForm(resumeFile("cv.pdf", [1, 2, 3])),
  );

  assert.equal(state.status, "error");
  assert.equal(state.message, "unauthorized");
});

test("registerCandidateResume refuses a non-active profile", async () => {
  resetBoundary({
    user: fakeAuthUser({ id: USER }),
    tables: {
      profiles: { data: fakeProfileRow({ id: USER, status: "suspended" }), error: null },
    },
  });

  const { registerCandidateResume } = await actions();
  const state = await registerCandidateResume(
    { status: "idle", message: "idle" },
    resumeForm(resumeFile("cv.pdf", [1, 2, 3])),
  );

  assert.equal(state.status, "error");
  assert.equal(state.message, "inactive");
});

test("listMyResumes selects the title required by the resume row schema", async () => {
  const timestamp = "2026-12-08T00:00:00+00:00";
  resetBoundary({
    user: fakeAuthUser({ id: USER }),
    tables: {
      profiles: { data: fakeProfileRow({ id: USER }), error: null },
      resumes: {
        data: [
          {
            id: RESUME_ID,
            candidate_id: USER,
            storage_path: `${USER}/resume.pdf`,
            original_filename: "resume.pdf",
            title: "Product Designer CV",
            file_size_bytes: 1024,
            mime_type: "application/pdf",
            page_count: null,
            status: "parsed",
            retention_until: "2027-12-08T00:00:00+00:00",
            parsed_data: null,
            created_at: timestamp,
            updated_at: timestamp,
          },
        ],
        error: null,
      },
    },
  });

  const { listMyResumes } = await import("@/server/dal/resumes");
  const resumes = await listMyResumes();

  assert.equal(resumes[0].title, "Product Designer CV");
  assert.equal(resumes[0].file_size_bytes, 1024);
  const query = recorded.supabase.find(
    (call) =>
      call.kind === "from" &&
      call.table === "resumes" &&
      call.ops.some((op) => op.startsWith("select:")),
  );
  assert.ok(query);
  if (query.kind !== "from") throw new Error("Expected a from call for resume listing.");
  const selectedColumns = query.ops.find((op) => op.startsWith("select:")) ?? "";
  assert.match(selectedColumns, /\btitle\b/);
  assert.match(selectedColumns, /\bfile_size_bytes\b/);
  assert.match(selectedColumns, /\bstatus\b/);
  assert.doesNotMatch(selectedColumns, /\bfile_size\b/);
});

test("registerCandidateResume rejects a file without a PDF signature", async () => {
  signedIn();

  const { registerCandidateResume } = await actions();
  const state = await registerCandidateResume(
    { status: "idle", message: "idle" },
    resumeForm(resumeFile("cv.pdf", [1, 2, 3])),
  );

  assert.equal(state.status, "error");
  assert.equal(state.message, "invalid");
});

test("registerCandidateResume rejects an oversized file", async () => {
  signedIn();

  const { registerCandidateResume } = await actions();
  const state = await registerCandidateResume(
    { status: "idle", message: "idle" },
    resumeForm(resumeFile("cv.pdf", Array(30_000_000).fill(0))),
  );

  assert.equal(state.status, "error");
  assert.equal(state.message, "invalid");
});

test("registerCandidateResume uploads and registers an attachable resume", async () => {
  resetBoundary(
    {
      user: fakeAuthUser({ id: USER }),
      tables: { profiles: { data: fakeProfileRow({ id: USER }), error: null } },
      rpcs: { create_resume: { data: RESUME_ID, error: null } },
    },
    {
      tables: {
        "private-resumes": { data: null, error: null },
      },
    },
  );

  const { registerCandidateResume } = await actions();
  const state = await registerCandidateResume(
    { status: "idle", message: "idle" },
    resumeForm(resumeFile("my-cv.pdf", [0x25, 0x50, 0x44, 0x46, 0x2D])),
  );

  assert.deepEqual(state, {
    status: "success",
    message: "saved",
    resumeId: RESUME_ID,
    originalFilename: "my-cv.pdf",
  });

  const uploadCall = recorded.supabase.find(
    (call): call is Extract<SupabaseCall, { kind: "from" }> =>
      call.kind === "from" && call.table === "private-resumes",
  );
  assert.ok(uploadCall);
  assert.ok(uploadCall!.ops.some((op) => op.includes("upload:")));

  const createCalls = rpcCalls("create_resume");
  assert.equal(createCalls.length, 1);
  assert.equal(createCalls[0].args._candidate_id, USER);
  assert.match(
    String(createCalls[0].args._storage_path),
    new RegExp(`^${USER}/[0-9a-f-]{36}\\.pdf$`),
  );

  assert.equal(rpcCalls("update_resume_status").length, 0);
});

test("registerCandidateResume removes the uploaded object if registration fails", async () => {
  resetBoundary(
    {
      user: fakeAuthUser({ id: USER }),
      tables: { profiles: { data: fakeProfileRow({ id: USER }), error: null } },
      rpcs: { create_resume: { data: null, error: { code: "XX000" } } },
    },
    {
      tables: { "private-resumes": { data: null, error: null } },
    },
  );

  const { registerCandidateResume } = await actions();
  const state = await registerCandidateResume(
    { status: "idle", message: "idle" },
    resumeForm(resumeFile("cv.pdf", [0x25, 0x50, 0x44, 0x46, 0x2D])),
  );

  assert.equal(state.status, "error");
  assert.equal(state.message, "registerFailed");
  assert.equal(rpcCalls("update_resume_status").length, 0);
  const storageCalls = recorded.supabase.filter(
    (call): call is Extract<SupabaseCall, { kind: "from" }> =>
      call.kind === "from" && call.table === "private-resumes",
  );
  assert.ok(storageCalls.some((call) => call.ops.some((op) => op.startsWith("remove:"))));
});

test("deleteCandidateResume preserves the row when Storage removal fails", async () => {
  resetBoundary(
    {
      user: fakeAuthUser({ id: USER }),
      tables: { profiles: { data: fakeProfileRow({ id: USER }), error: null } },
    },
    {
      tables: {
        resumes: {
          data: { candidate_id: USER, storage_path: `${USER}/resume.pdf` },
          error: null,
        },
        "private-resumes": { data: null, error: { statusCode: 500 } },
      },
    },
  );

  const { deleteCandidateResume } = await actions();
  const formData = new FormData();
  formData.set("resumeId", RESUME_ID);
  const state = await deleteCandidateResume(
    { status: "idle", message: "idle" },
    formData,
  );

  assert.equal(state.message, "deleteFailed");
  assert.equal(
    recorded.supabase.some(
      (call) => call.kind === "from" && call.table === "resumes" && call.ops.includes("delete"),
    ),
    false,
  );
});


const SECOND_RESUME_ID = "00000000-0000-4000-8000-0000000000e2";

test("reorderCandidateResumes atomically updates only the complete owned CV list", async () => {
  resetBoundary(
    {
      user: fakeAuthUser({ id: USER }),
      tables: { profiles: { data: fakeProfileRow({ id: USER }), error: null } },
    },
    {
      tables: {
        resumes: {
          data: [{ id: RESUME_ID }, { id: SECOND_RESUME_ID }],
          error: null,
        },
      },
    },
  );

  const { reorderCandidateResumes } = await actions();
  const result = await reorderCandidateResumes([SECOND_RESUME_ID, RESUME_ID]);

  assert.deepEqual(result, { success: true });
  const resumeCalls = recorded.supabase.filter(
    (call): call is Extract<SupabaseCall, { kind: "from" }> =>
      call.kind === "from" && call.table === "resumes",
  );
  assert.equal(resumeCalls.length, 2);
  assert.ok(resumeCalls[0].ops.includes(`eq:candidate_id="${USER}"`));
  const upsert = resumeCalls[1].ops.find((op) => op.startsWith("upsert:"));
  assert.ok(upsert);
  assert.ok(upsert!.includes(`"id":"${SECOND_RESUME_ID}","display_order":1`));
  assert.ok(upsert!.includes(`"id":"${RESUME_ID}","display_order":2`));
  assert.equal(rpcCalls("reorder_candidate_resumes").length, 0);
});

test("reorderCandidateResumes rejects partial or foreign CV lists before writing", async () => {
  resetBoundary(
    {
      user: fakeAuthUser({ id: USER }),
      tables: { profiles: { data: fakeProfileRow({ id: USER }), error: null } },
    },
    {
      tables: {
        resumes: {
          data: [{ id: RESUME_ID }, { id: SECOND_RESUME_ID }],
          error: null,
        },
      },
    },
  );

  const { reorderCandidateResumes } = await actions();
  await assert.rejects(
    () => reorderCandidateResumes([RESUME_ID]),
    /One or more CVs could not be found/,
  );
  assert.equal(
    recorded.supabase.some(
      (call) =>
        call.kind === "from" &&
        call.table === "resumes" &&
        call.ops.some((op) => op.startsWith("upsert:")),
    ),
    false,
  );
});

test("reorderCandidateResumes rejects duplicate IDs before querying or writing", async () => {
  resetBoundary({
    user: fakeAuthUser({ id: USER }),
    tables: { profiles: { data: fakeProfileRow({ id: USER }), error: null } },
  });

  const { reorderCandidateResumes } = await actions();
  await assert.rejects(
    () => reorderCandidateResumes([RESUME_ID, RESUME_ID]),
    /Invalid CV order/,
  );
  assert.equal(
    recorded.supabase.some((call) => call.kind === "from" && call.table === "resumes"),
    false,
  );
});

test("getApplicationResume resolves application.resume_id and checks active company membership", async () => {
  const companyId = "00000000-0000-4000-8000-000000000009";
  const jobId = "00000000-0000-4000-8000-00000000000a";
  const applicationId = "00000000-0000-4000-8000-00000000000b";
  const employerId = "00000000-0000-4000-8000-00000000000c";

  resetBoundary(
    {
      user: fakeAuthUser({ id: employerId }),
      tables: {
        profiles: { data: fakeProfileRow({ id: employerId }), error: null },
        jobs: { data: { company_id: companyId }, error: null },
      },
      rpcs: { is_active_company_member: { data: true, error: null } },
    },
    {
      tables: {
        applications: { data: { job_id: jobId, resume_id: RESUME_ID }, error: null },
        jobs: { data: { company_id: companyId }, error: null },
        resumes: {
          data: { id: RESUME_ID, original_filename: "resume.pdf" },
          error: null,
        },
      },
    },
  );

  const { getApplicationResume } = await import("@/server/dal/resumes");
  const resume = await getApplicationResume(applicationId);

  assert.deepEqual(resume, {
    id: RESUME_ID,
    original_filename: "resume.pdf",
  });

  const applicationLookup = recorded.supabase.find(
    (call) => call.kind === "from" && call.table === "applications",
  );
  assert.ok(applicationLookup);
  if (applicationLookup.kind !== "from") throw new Error("Expected applications lookup.");
  assert.ok(applicationLookup.ops.includes(`eq:id="${applicationId}"`));

  const resumeLookup = recorded.supabase.find(
    (call) => call.kind === "from" && call.table === "resumes",
  );
  assert.ok(resumeLookup);
  if (resumeLookup.kind !== "from") throw new Error("Expected resumes lookup.");
  assert.ok(resumeLookup.ops.includes(`eq:id="${RESUME_ID}"`));
});
