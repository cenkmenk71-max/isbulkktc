import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { MARKETING_COPY } from "../../supabase/functions/_shared/email-copy-marketing";

/**
 * The Node-side transactional mailer (`src/server/email/mailer.ts`), driven
 * through its **real body** rather than a recorder.
 *
 * Every other integration suite mocks `@/server/email/mailer` wholesale
 * (`support/harness.ts`), which is right for an action test — it asserts *that*
 * a receipt was attempted — but it means the mailer itself is never executed in
 * this layer. `src/server/email/mailer-delivery-signal.test.ts` even documents
 * the gap: the module is behind `server-only`, so under `tsx --test` "its
 * `deliver` body cannot be driven directly from the unit layer". Here it can:
 * the harness's `server-only` and `next/*` fakes are not needed, only the
 * Resend edge is replaced, so `deliver`, `getResend`, `fromAddress`,
 * `getFeedbackInbox`, `getReplyToInbox` and `localeUrl` all run as written.
 *
 * That body is where three shipped fixes live and none of them had a functional
 * test:
 *
 *  - #186 — a present-but-malformed `RESEND_API_KEY` (a copied Supabase token,
 *    a truncated value) used to be treated exactly like a missing one and
 *    swallowed, so a wrong key failed every email in silence. `getResend` now
 *    names the case and emits the `email_health` signal.
 *  - #372 — a *returned* Resend error (`{ error }`, which is how the SDK reports
 *    a rejection and a network failure alike) must reach `reportDeliveryFailure`
 *    under `email_health`, not a bare sentence a rule cannot match.
 *  - #196 — promotional mail needs the RFC 8058 `List-Unsubscribe` pair and a
 *    `Reply-To` (the default `from` is `no-reply@…`), while transactional mail
 *    must carry `Reply-To` but **no** unsubscribe header.
 *
 * The Resend edge is a recorder, so a failure here means the production code
 * between the public `send*Email` functions and the SDK — the part no test
 * executed — behaved differently, not that a mock drifted.
 */

type SentPayload = {
  from?: string;
  to?: string[];
  subject?: string;
  html?: string;
  text?: string;
  headers?: Record<string, string>;
  replyTo?: string;
};

type SentCall = { payload: SentPayload; options?: { idempotencyKey?: string } };

/** What the next `resend.emails.send` should do: return `{ error }` or throw. */
type Outcome = {
  error?: unknown;
  headers?: Record<string, string> | null;
} | { throw: unknown };

const sent: SentCall[] = [];
let outcome: Outcome = {};
const retryOutcomes = new Map<string, Outcome[]>();

// The only faked edge. `server-only` resolves to its real throwing module here,
// which is the point — the production import graph stays intact.
mock.module("server-only", { namedExports: {} });
mock.module("resend", {
  namedExports: {
    Resend: class {
      emails = {
        send: async (
          payload: SentPayload,
          options?: { idempotencyKey?: string },
        ) => {
          sent.push({ payload, options });
          const retryQueue = options?.idempotencyKey
            ? retryOutcomes.get(options.idempotencyKey)
            : undefined;
          const next = retryQueue?.length ? retryQueue.shift()! : outcome;
          if ("throw" in next) throw next.throw;
          return {
            error: "error" in next ? next.error : null,
            headers: "headers" in next ? next.headers ?? null : null,
          };
        },
      };
    },
  },
});

const mailer = () => import("@/server/email/mailer");

const APP_ORIGIN = "http://localhost:3000";
const VALID_KEY = "re_AbC123_xyz-789";
const TEAM_INBOX = "team@isbulkktc.com";

/** Set env for one test and restore it exactly, deleting what did not exist. */
function withEnv(vars: Record<string, string | undefined>): () => void {
  const saved: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

/** Capture one console method for the duration of a test. */
function captureConsole(method: "error" | "warn"): {
  calls: unknown[][];
  restore: () => void;
} {
  const calls: unknown[][] = [];
  const original = console[method];
  console[method] = ((...args: unknown[]) => {
    calls.push(args);
  }) as typeof console.error;
  return {
    calls,
    restore: () => {
      console[method] = original;
    },
  };
}

/** A mailer that can send: a valid key and a configured origin. */
function deliverableEnv(): () => void {
  return withEnv({
    RESEND_API_KEY: VALID_KEY,
    NODE_ENV: "production",
    VERCEL_ENV: "production",
    NEXT_PUBLIC_APP_URL: APP_ORIGIN,
    APP_URL: undefined,
  });
}

function reset(): void {
  sent.length = 0;
  outcome = {};
}

const WELCOME = {
  to: "ada@example.com",
  audience: "candidate" as const,
  locale: "tr",
  name: "Ada",
  userId: "u-1",
};

// ---------------------------------------------------------------------------
// A successful send reaches Resend with the rendered message
// ---------------------------------------------------------------------------

test("a welcome email reaches Resend with the recipient, body and idempotency key", async () => {
  reset();
  const restore = deliverableEnv();
  try {
    const { sendWelcomeEmail } = await mailer();
    await sendWelcomeEmail(WELCOME);

    assert.equal(sent.length, 1, "one send per call");
    const { payload, options } = sent[0];
    assert.deepEqual(payload.to, ["ada@example.com"]);
    assert.equal(options?.idempotencyKey, "welcome/u-1");
    assert.ok(
      typeof payload.subject === "string" && payload.subject.trim().length > 0,
      "the subject is rendered, not empty",
    );
    // The candidate's call to action is their dashboard, on the configured
    // origin and under the locale prefix.
    assert.match(payload.html ?? "", /http:\/\/localhost:3000\/profile\/dashboard/);
  } finally {
    restore();
  }
});

test("the locale and audience reach the renderer rather than being ignored", async () => {
  reset();
  const restore = deliverableEnv();
  try {
    const { sendWelcomeEmail } = await mailer();

    await sendWelcomeEmail({ ...WELCOME, locale: "tr" });
    await sendWelcomeEmail({ ...WELCOME, locale: "en" });
    await sendWelcomeEmail({ ...WELCOME, audience: "employer", userId: "u-2" });

    const [tr, en, employer] = sent.map((call) => call.payload);

    // The default locale is unprefixed; every other locale carries its prefix,
    // so a mailer that dropped the locale would emit the same URL twice.
    assert.match(tr.html ?? "", /http:\/\/localhost:3000\/profile\/dashboard/);
    assert.match(en.html ?? "", /http:\/\/localhost:3000\/en\/profile\/dashboard/);
    assert.notEqual(tr.subject, en.subject, "the subject follows the locale");
    assert.notEqual(
      tr.subject,
      employer.subject,
      "the subject follows the audience",
    );
    assert.equal(
      sent[2].options?.idempotencyKey,
      "welcome/u-2",
      "the key tracks the user, not the audience",
    );
  } finally {
    restore();
  }
});

test("the default sender is used and RESEND_FROM_EMAIL overrides it", async () => {
  reset();
  const restore = deliverableEnv();
  const restoreFrom = withEnv({
    RESEND_FROM_EMAIL: "İşBul Destek <destek@isbulkktc.com>",
  });
  try {
    const { sendWelcomeEmail } = await mailer();
    await sendWelcomeEmail(WELCOME);
    assert.equal(sent[0].payload.from, "İşBul Destek <destek@isbulkktc.com>");
  } finally {
    restoreFrom();
    restore();
  }

  reset();
  const restorePlain = deliverableEnv();
  const restoreDefaultFrom = withEnv({ RESEND_FROM_EMAIL: undefined });
  try {
    const { sendWelcomeEmail } = await mailer();
    await sendWelcomeEmail(WELCOME);
    assert.equal(sent[0].payload.from, "İşBul KKTC <info@isbulkktc.com>");
  } finally {
    restoreDefaultFrom();
    restorePlain();
  }
});

// ---------------------------------------------------------------------------
// #186 — a malformed key is named, not swallowed like a missing one
// ---------------------------------------------------------------------------

test("a missing key is a warning and no send attempt", async () => {
  reset();
  const restore = withEnv({ RESEND_API_KEY: undefined });
  const warn = captureConsole("warn");
  const error = captureConsole("error");
  try {
    const { sendWelcomeEmail } = await mailer();
    await sendWelcomeEmail(WELCOME);

    assert.equal(sent.length, 0, "nothing is sent without a key");
    assert.equal(error.calls.length, 0, "a missing key is not an error");
    assert.ok(
      warn.calls.some((args) => /RESEND_API_KEY is not configured/.test(String(args[0]))),
      "the skip is reported as a warning",
    );
  } finally {
    error.restore();
    warn.restore();
    restore();
  }
});

test("a malformed key is reported under email_health, not hidden as 'not configured' (#186)", async () => {
  reset();
  // A Supabase token pasted where a Resend key belongs — the shape #186 was about.
  const restore = withEnv({
    RESEND_API_KEY: "sbp_0123456789abcdef",
    NEXT_PUBLIC_APP_URL: APP_ORIGIN,
    APP_URL: undefined,
  });
  const error = captureConsole("error");
  const warn = captureConsole("warn");
  try {
    const { sendWelcomeEmail } = await mailer();
    await sendWelcomeEmail(WELCOME);

    assert.equal(sent.length, 0, "a malformed key must not be used to send");
    assert.equal(
      error.calls.length,
      1,
      "the malformed case emits exactly one health signal",
    );
    const [event, payload] = error.calls[0] as [string, { event?: string }];
    assert.equal(event, "email_health");
    assert.equal(payload.event, "resend_key_malformed");
    assert.equal(
      warn.calls.length,
      0,
      "a malformed key is not the optional 'not configured' case",
    );
  } finally {
    warn.restore();
    error.restore();
    restore();
  }
});

test("a production-shaped Preview deployment refuses to send with a valid Resend key", async () => {
  reset();
  const restore = withEnv({
    RESEND_API_KEY: VALID_KEY,
    NODE_ENV: "production",
    VERCEL_ENV: "preview",
    NEXT_PUBLIC_APP_URL: APP_ORIGIN,
    APP_URL: undefined,
  });
  const warn = captureConsole("warn");
  try {
    const { sendWelcomeEmail } = await mailer();
    await sendWelcomeEmail(WELCOME);

    assert.equal(sent.length, 0, "Preview must never reach the production Resend account");
    assert.ok(
      warn.calls.some((args) =>
        /disabled outside the production environment/.test(String(args[0])),
      ),
    );
  } finally {
    warn.restore();
    restore();
  }
});

// ---------------------------------------------------------------------------
// #372 — both failure shapes reach the same email_health signal
// ---------------------------------------------------------------------------

test("a returned Resend error is reported under email_health with its code and status", async () => {
  reset();
  outcome = {
    error: { name: "validation_error", message: "recipient rejected", statusCode: 422 },
  };
  const restore = deliverableEnv();
  const error = captureConsole("error");
  try {
    const { sendWelcomeEmail } = await mailer();
    await sendWelcomeEmail(WELCOME);

    assert.equal(sent.length, 1, "the send was attempted");
    assert.equal(error.calls.length, 1);
    const [event, payload] = error.calls[0] as [string, Record<string, unknown>];
    assert.equal(event, "email_health");
    assert.equal(payload.event, "email_delivery_failed");
    assert.equal(payload.code, "validation_error");
    assert.equal(payload.statusCode, 422);
  } finally {
    error.restore();
    restore();
  }
});

test("a Resend 429 retries once with Retry-After and reuses the idempotency key", async () => {
  reset();
  const retryUserId = "retry-429-test";
  const retryKey = "welcome/" + retryUserId;
  retryOutcomes.set(retryKey, [
    {
      error: {
        name: "rate_limit_exceeded",
        message: "Too many requests.",
        statusCode: 429,
      },
      headers: { "retry-after": "0" },
    },
    {},
  ]);
  const restore = deliverableEnv();
  try {
    const { sendWelcomeEmail } = await mailer();
    await sendWelcomeEmail({ ...WELCOME, userId: retryUserId });

    assert.equal(sent.filter((call) => call.options?.idempotencyKey === retryKey).length, 2);
    assert.equal(retryOutcomes.get(retryKey)?.length, 0, "the retry's successful response was consumed");
    assert.equal(
      sent.filter((call) => call.options?.idempotencyKey === retryKey)[0]?.options?.idempotencyKey,
      sent.filter((call) => call.options?.idempotencyKey === retryKey)[1]?.options?.idempotencyKey,
      "both attempts represent the same logical message",
    );
  } finally {
    retryOutcomes.delete(retryKey);
    restore();
  }
});

test("a thrown transport error is reported under the same signal, with the network code", async () => {
  reset();
  const thrown = Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
  outcome = { throw: thrown };
  const restore = deliverableEnv();
  const error = captureConsole("error");
  try {
    const { sendWelcomeEmail } = await mailer();
    // The mailer swallows the throw: a delivery problem must not fail the
    // caller's primary action.
    await assert.doesNotReject(() => sendWelcomeEmail(WELCOME));

    assert.equal(error.calls.length, 1);
    const [event, payload] = error.calls[0] as [string, Record<string, unknown>];
    assert.equal(event, "email_health");
    assert.equal(payload.event, "email_delivery_failed");
    assert.equal(payload.code, "ECONNRESET", "the system code, not the constructor name");
    assert.equal(payload.statusCode, null, "a transport failure has no HTTP status");
  } finally {
    error.restore();
    restore();
  }
});

// ---------------------------------------------------------------------------
// #196 — deliverability headers, split by message family
// ---------------------------------------------------------------------------

test("a promotional digest carries the RFC 8058 one-click pair and a Reply-To", async () => {
  reset();
  const restore = deliverableEnv();
  const restoreInbox = withEnv({ SALES_INBOX_EMAIL: TEAM_INBOX });
  try {
    const { sendEngagementEmail } = await mailer();
    const unsubscribeUrl = "https://isbulkktc.com/api/email/unsubscribe?token=abc";
    await sendEngagementEmail({
      to: "ada@example.com",
      locale: "tr",
      name: "Ada",
      jobs: [{ title: "Depo Görevlisi", company: "Acme" }],
      unsubscribeUrl,
      campaignId: "c-1",
    });

    assert.equal(sent.length, 1);
    const { payload, options } = sent[0];
    assert.equal(options?.idempotencyKey, "engagement/c-1");
    assert.equal(payload.replyTo, TEAM_INBOX, "replies reach a monitored inbox");
    assert.equal(
      payload.headers?.["List-Unsubscribe-Post"],
      "List-Unsubscribe=One-Click",
    );
    const listUnsubscribe = payload.headers?.["List-Unsubscribe"] ?? "";
    assert.match(listUnsubscribe, new RegExp(`<${unsubscribeUrl.replace(/[?]/g, "\\?")}>`));
    assert.match(listUnsubscribe, /<mailto:team@isbulkktc\.com\?subject=unsubscribe>/);
  } finally {
    restoreInbox();
    restore();
  }
});
test("the acquisition email sends from info@ with the one-click unsubscribe pair", async () => {
  reset();
  const restore = deliverableEnv();
  const restoreInbox = withEnv({ SALES_INBOX_EMAIL: TEAM_INBOX });
  try {
    const { sendMarketingEmail } = await mailer();
    const unsubscribeUrl = "https://isbulkktc.com/api/email/unsubscribe?e=x&s=y";
    await sendMarketingEmail({
      to: "isletme@example.com",
      locale: "tr",
      unsubscribeUrl,
      campaignId: "2026-11-12/acme",
    });

    assert.equal(sent.length, 1);
    const { payload, options } = sent[0];
    // The acquisition family is the only one that sends from the monitored
    // `info@` mailbox, regardless of RESEND_FROM_EMAIL.
    assert.equal(payload.from, "İşBul KKTC <info@isbulkktc.com>");
    assert.equal(options?.idempotencyKey, "marketing/2026-11-12/acme");
    assert.equal(payload.replyTo, TEAM_INBOX);
    assert.equal(
      payload.headers?.["List-Unsubscribe-Post"],
      "List-Unsubscribe=One-Click",
    );
    // The owner's verbatim Turkish copy reaches the body, and the localized
    // WhatsApp, phone and email actions are present alongside the opt-out headers.
    // HTML escapes apostrophes as '
    assert.ok(payload.html?.includes("Sayın Yetkili,"));
    assert.ok(payload.html?.includes(MARKETING_COPY.tr.whatsappCta), "localized WhatsApp CTA");
    assert.match(payload.html ?? "", /href="https:\/\/wa\.me\/905391316421\?text=/);
    assert.match(payload.html ?? "", /href="tel:\+905391316421"/);
    assert.ok(payload.html?.includes("mailto:info@isbulkktc.com"));
    assert.ok(payload.html?.includes(MARKETING_COPY.tr.secondaryCta));
  } finally {
    restoreInbox();
    restore();
  }
});

// ---------------------------------------------------------------------------
// The promotional senders report acceptance as a value, not a throw
// ---------------------------------------------------------------------------

// A Resend rejection arrives as `{ error }`, and the SDK never throws for it.
// The campaign workers advance a recipient out of the queue only on an accepted
// send, so "accepted" must be observable through the return value — a `void`
// sender would force them to assume success and silently drop every rejected
// recipient. These tests pin that contract on the real mailer.

test("sendMarketingEmail reports a Resend rejection as `false` rather than throwing", async () => {
  reset();
  outcome = {
    error: { name: "validation_error", message: "recipient rejected", statusCode: 422 },
  };
  const restore = deliverableEnv();
  const error = captureConsole("error");
  try {
    const { sendMarketingEmail } = await mailer();
    const accepted = await sendMarketingEmail({
      to: "isletme@example.com",
      locale: "tr",
      unsubscribeUrl: "https://isbulkktc.com/api/email/unsubscribe?e=x&s=y",
      campaignId: "2026-11-12/acme",
    });

    assert.equal(sent.length, 1, "the send was attempted");
    assert.equal(accepted, false, "a rejection is not a success");
    assert.equal(error.calls.length, 1, "the rejection still reaches email_health");
  } finally {
    error.restore();
    restore();
  }
});

test("sendMarketingEmail reports a missing key as `false`, so a lead is not dropped", async () => {
  reset();
  const restore = withEnv({ RESEND_API_KEY: undefined });
  const warn = captureConsole("warn");
  try {
    const { sendMarketingEmail } = await mailer();
    const accepted = await sendMarketingEmail({
      to: "isletme@example.com",
      locale: "tr",
      unsubscribeUrl: "https://isbulkktc.com/api/email/unsubscribe?e=x&s=y",
      campaignId: "2026-11-12/acme",
    });

    assert.equal(sent.length, 0, "nothing is sent without a key");
    assert.equal(accepted, false, "an unconfigured mailer is not a success");
  } finally {
    warn.restore();
    restore();
  }
});

test("sendMarketingEmail reports an accepted send as `true`", async () => {
  reset();
  const restore = deliverableEnv();
  const restoreInbox = withEnv({ SALES_INBOX_EMAIL: TEAM_INBOX });
  try {
    const { sendMarketingEmail } = await mailer();
    const accepted = await sendMarketingEmail({
      to: "isletme@example.com",
      locale: "tr",
      unsubscribeUrl: "https://isbulkktc.com/api/email/unsubscribe?e=x&s=y",
      campaignId: "2026-11-12/acme",
    });

    assert.equal(sent.length, 1);
    assert.equal(accepted, true);
  } finally {
    restoreInbox();
    restore();
  }
});

test("sendEngagementEmail reports a rejection as `false` too", async () => {
  reset();
  outcome = { error: { name: "rate_limit_exceeded", message: "slow down", statusCode: 429 } };
  const restore = deliverableEnv();
  const error = captureConsole("error");
  try {
    const { sendEngagementEmail } = await mailer();
    const accepted = await sendEngagementEmail({
      to: "ada@example.com",
      locale: "tr",
      name: "Ada",
      jobs: [{ title: "Depo Görevlisi", company: "Acme" }],
      unsubscribeUrl: "https://isbulkktc.com/api/email/unsubscribe?e=x&s=y",
      campaignId: "c-1",
    });

    assert.equal(accepted, false);
    assert.equal(error.calls.length, 1);
  } finally {
    error.restore();
    restore();
  }
});

test("a transactional welcome keeps Reply-To but never an unsubscribe header", async () => {
  reset();
  const restore = deliverableEnv();
  const restoreInbox = withEnv({ SALES_INBOX_EMAIL: TEAM_INBOX });
  try {
    const { sendWelcomeEmail } = await mailer();
    await sendWelcomeEmail(WELCOME);

    const { payload } = sent[0];
    assert.equal(payload.replyTo, TEAM_INBOX);
    assert.equal(
      payload.headers,
      undefined,
      "transactional mail must not advertise an unsubscribe",
    );
  } finally {
    restoreInbox();
    restore();
  }
});

// ---------------------------------------------------------------------------
// getFeedbackInbox — the pure env rule behind the feedback flow
// ---------------------------------------------------------------------------

test("getFeedbackInbox prefers the dedicated inbox, falls back to sales, then null", async () => {
  const { getFeedbackInbox } = await mailer();

  const dedicated = withEnv({
    FEEDBACK_INBOX_EMAIL: "feedback@isbulkktc.com",
    SALES_CONTACT_EMAIL: "sales@isbulkktc.com",
  });
  try {
    assert.equal(getFeedbackInbox(), "feedback@isbulkktc.com");
  } finally {
    dedicated();
  }

  const fallback = withEnv({
    FEEDBACK_INBOX_EMAIL: undefined,
    SALES_CONTACT_EMAIL: "sales@isbulkktc.com",
  });
  try {
    assert.equal(getFeedbackInbox(), "sales@isbulkktc.com");
  } finally {
    fallback();
  }

  const none = withEnv({
    FEEDBACK_INBOX_EMAIL: undefined,
    SALES_CONTACT_EMAIL: undefined,
  });
  try {
    assert.equal(getFeedbackInbox(), null, "an address-less value is not an inbox");
  } finally {
    none();
  }

  const notAnAddress = withEnv({
    FEEDBACK_INBOX_EMAIL: "not-an-address",
    SALES_CONTACT_EMAIL: undefined,
  });
  try {
    assert.equal(getFeedbackInbox(), null);
  } finally {
    notAnAddress();
  }
});


test("a checked marketing preference sends a separate double-opt-in email before the transactional receipt", async () => {
  reset();
  const restore = deliverableEnv();
  const restoreInbox = withEnv({ SALES_INBOX_EMAIL: TEAM_INBOX });
  try {
    const { sendSalesLeadEmails } = await mailer();
    const confirmationUrl = "https://isbulkktc.com/api/email/confirm-marketing?token=payload.signature";
    await sendSalesLeadEmails({
      email: "prospect@example.com",
      locale: "tr",
      leadId: "84000000-0000-4000-8000-000000000001",
      marketingConsentConfirmationUrl: confirmationUrl,
    });

    assert.equal(sent.length, 3, "confirmation, quote receipt, and team notification");
    assert.equal(
      sent[0].options?.idempotencyKey,
      "marketing-consent-confirmation/84000000-0000-4000-8000-000000000001",
    );
    assert.ok(sent[0].payload.html?.includes(confirmationUrl));
    assert.match(sent[0].payload.subject ?? "", /tercihinizi doğrulayın/i);
    assert.equal(sent[1].options?.idempotencyKey, "sales-ack/84000000-0000-4000-8000-000000000001");
    assert.equal(sent[2].options?.idempotencyKey, "sales-team/84000000-0000-4000-8000-000000000001");
  } finally {
    restoreInbox();
    restore();
  }
});
