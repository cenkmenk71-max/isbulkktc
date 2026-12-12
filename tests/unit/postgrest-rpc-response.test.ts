import assert from "node:assert/strict";
import test from "node:test";
import { readPostgrestRpcResponse } from "../../supabase/functions/_shared/postgrest-rpc-response.ts";

test("accepts an empty 204 response from a void PostgREST RPC", async () => {
  const response = new Response(null, { status: 204 });
  const result = await readPostgrestRpcResponse<void>(
    response,
    "finish_notification_email",
  );

  assert.equal(result, undefined);
});

test("parses JSON returned by table-valued PostgREST RPCs", async () => {
  const payload = [{ outbox_id: "00000000-0000-4000-8000-000000000001" }];
  const response = new Response(JSON.stringify(payload), { status: 200 });
  const result = await readPostgrestRpcResponse<typeof payload>(
    response,
    "claim_notification_email_outbox",
  );

  assert.deepEqual(result, payload);
});

test("preserves the RPC name and status in non-2xx errors", async () => {
  const response = new Response("forbidden", { status: 403 });

  await assert.rejects(
    readPostgrestRpcResponse(response, "finish_notification_email"),
    /supabase_rpc_finish_notification_email_403/,
  );
});
