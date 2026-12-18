export type MetaWhatsAppDeliveryStatus = "sent" | "delivered" | "read" | "failed";

export type MetaWhatsAppStatusEvent = {
  providerMessageId: string;
  outboxId: string | null;
  status: MetaWhatsAppDeliveryStatus;
};

/**
 * Verify Meta's X-Hub-Signature-256 over the exact raw request bytes.
 * The signature is an HMAC-SHA256 hex digest prefixed with "sha256=".
 */
export async function verifyMetaWhatsAppWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string,
): Promise<boolean> {
  if (!signatureHeader || !appSecret) return false;
  const match = /^sha256=([a-f0-9]{64})$/i.exec(signatureHeader.trim());
  if (!match) return false;

  let supplied: Uint8Array;
  try {
    supplied = Uint8Array.from(
      match[1].match(/.{2}/g) ?? [],
      (part) => Number.parseInt(part, 16),
    );
  } catch {
    return false;
  }
  if (supplied.byteLength !== 32) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)),
  );

  // Compare every byte, without returning early on the first mismatch.
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected[index] ^ supplied[index];
  }
  return difference === 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Extract only provider message IDs and supported status values. */
export function extractMetaWhatsAppStatusEvents(
  payload: unknown,
): MetaWhatsAppStatusEvent[] {
  if (!isRecord(payload) || !Array.isArray(payload.entry)) return [];

  const supported = new Set<MetaWhatsAppDeliveryStatus>([
    "sent",
    "delivered",
    "read",
    "failed",
  ]);
  const events = new Map<string, MetaWhatsAppStatusEvent>();

  for (const entry of payload.entry) {
    if (!isRecord(entry) || !Array.isArray(entry.changes)) continue;
    for (const change of entry.changes) {
      if (!isRecord(change) || !isRecord(change.value) || !Array.isArray(change.value.statuses)) {
        continue;
      }
      for (const status of change.value.statuses) {
        if (!isRecord(status)) continue;
        const id = status.id;
        const state = status.status;
        const callbackReference = status.biz_opaque_callback_data;
        const outboxId =
          typeof callbackReference === "string" &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(callbackReference)
            ? callbackReference
            : null;
        if (
          typeof id !== "string" ||
          id.length < 8 ||
          id.length > 128 ||
          typeof state !== "string" ||
          !supported.has(state as MetaWhatsAppDeliveryStatus)
        ) {
          continue;
        }
        events.set(id, {
          providerMessageId: id,
          outboxId,
          status: state as MetaWhatsAppDeliveryStatus,
        });
      }
    }
  }

  return [...events.values()];
}
