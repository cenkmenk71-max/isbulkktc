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
const OTHER = "00000000-0000-4000-8000-000000000002";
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

test("registerCandidateResume rejects a non-PDF file", async () => {
  signedIn();

  const { registerCandidateResume } = await actions();
  const state = await registerCandidateResume(
    { status: "idle", message: "idle" },
    resumeForm(new File([Uint8Array.from([1, 2, 3])], "cv.txt", { type: "text/plain" })),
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

test("registerCandidateResume uploads, registers and promotes the resume to parsed", async () => {
  resetBoundary(
    {
      user: fakeAuthUser({ id: USER }),
      tables: { profiles: { data: fakeProfileRow({ id: USER }), error: null } },
      rpcs: { create_resume: { data: RESUME_ID, error: null } },
    },
    {
      tables: {
        "private-resumes": { data: null, error: null },
        resumes: { data: { candidate_id: USER }, error: null },
      },
      rpcs: { update_resume_status: { data: null, error: null } },
    },
  );

  const { registerCandidateResume } = await actions();
  const state = await registerCandidateResume(
    { status: "idle", message: "idle" },
    resumeForm(resumeFile("my-cv.pdf", [1, 2, 3])),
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
  assert.equal(createCalls[0].args._storage_path, `${USER}/my-cv.pdf`);

  const verifyCalls = recorded.supabase.filter(
    (call) =>
      call.kind === "from" && call.table === "resumes" && call.ops.some((op) => op.startsWith("select:")),
  );
  assert.equal(verifyCalls.length, 1);

  const statusCalls = rpcCalls("update_resume_status");
  assert.equal(statusCalls.length, 1);
  assert.deepEqual(statusCalls[0].args, { _resume_id: RESUME_ID, _status: "parsed" });
});

test("registerCandidateResume refuses to promote a resume owned by another candidate", async () => {
  resetBoundary(
    {
      user: fakeAuthUser({ id: USER }),
      tables: { profiles: { data: fakeProfileRow({ id: USER }), error: null } },
      rpcs: { create_resume: { data: RESUME_ID, error: null } },
    },
    {
      tables: {
        "private-resumes": { data: null, error: null },
        // The row belongs to a different candidate -> ownership verification fails.
        resumes: { data: { candidate_id: OTHER }, error: null },
      },
      rpcs: { update_resume_status: { data: null, error: null } },
    },
  );

  const { registerCandidateResume } = await actions();
  const state = await registerCandidateResume(
    { status: "idle", message: "idle" },
    resumeForm(resumeFile("cv.pdf", [1, 2, 3])),
  );

  assert.equal(state.status, "error");
  assert.equal(state.message, "registerFailed");
  // The status-changing RPC must never run for a resume the caller does not own.
  assert.equal(rpcCalls("update_resume_status").length, 0);
});
