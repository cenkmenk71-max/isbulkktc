import assert from "node:assert/strict";
import test from "node:test";

import { parseSendOptions } from "../../scripts/verify-deliverability.mjs";

test("deliverability verification never sends by default", () => {
  assert.deepEqual(parseSendOptions([]), { requested: false, recipient: null });
});

test("--send without a recipient is rejected", () => {
  assert.deepEqual(parseSendOptions(["--send"]), { requested: true, recipient: null });
});

test("--send without explicit confirmation is rejected", () => {
  assert.deepEqual(parseSendOptions(["--send", "qa@example.invalid"]), {
    requested: true,
    recipient: null,
  });
});

test("malformed explicit recipient is rejected even with confirmation", () => {
  assert.deepEqual(parseSendOptions(["--send", "not-an-email", "--confirm-send"]), {
    requested: true,
    recipient: null,
  });
});

test("only one valid explicit recipient plus confirmation is accepted", () => {
  assert.deepEqual(
    parseSendOptions(["--send", "qa@example.invalid", "--confirm-send"]),
    { requested: true, recipient: "qa@example.invalid" },
  );
});

test("an option cannot be mistaken for the recipient", () => {
  assert.deepEqual(parseSendOptions(["--send", "--confirm-send"]), {
    requested: true,
    recipient: null,
  });
});

test("duplicate send flags are rejected", () => {
  assert.deepEqual(
    parseSendOptions(["--send", "qa@example.invalid", "--send", "other@example.invalid", "--confirm-send"]),
    { requested: true, recipient: null },
  );
});

test("duplicate confirmation flags are rejected", () => {
  assert.deepEqual(
    parseSendOptions(["--send", "qa@example.invalid", "--confirm-send", "--confirm-send"]),
    { requested: true, recipient: null },
  );
});

test("multiple comma-separated recipients are rejected", () => {
  assert.deepEqual(
    parseSendOptions(["--send", "first@example.com,second@example.com", "--confirm-send"]),
    { requested: true, recipient: null },
  );
});

test("semicolon-separated recipients are rejected", () => {
  assert.deepEqual(
    parseSendOptions(["--send", "first@example.com;second@example.com", "--confirm-send"]),
    { requested: true, recipient: null },
  );
});
