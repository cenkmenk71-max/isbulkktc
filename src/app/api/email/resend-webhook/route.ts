import { createSupabaseServiceClient } from "@/server/db/supabase-server";
import { jsonNoStore } from "@/server/http/no-store-response";
import { readBoundedTextBody } from "@/server/http/bounded-text-body";
import {
  classifyResendEvent,
  eventRecipients,
  isApplicationDeliveryEvent,
  verifyResendWebhook,
} from "@/server/email/resend-webhook-core";

export const dynamic = "force-dynamic";

/**
 * Resend delivery-event receiver.
 *
 * Resend posts `email.bounced` / `email.complained` / `email.suppressed`
 * after a send. These events are persisted through the same service-role
 * suppression RPC used by unsubscribe links, preventing suppressed addresses
 * from receiving subsequent campaign messages.
 *
 * The raw body is read with a strict 256 KiB streaming bound and fatal UTF-8
 * decoding before signature verification. Svix verifies the original raw body;
 * missing, forged, or replayed signatures are rejected before JSON parsing or
 * database access. The body limit protects the receiver from oversized
 * unauthenticated uploads.
 *
 * A transient failure to store suppression returns 5xx so Resend retries
 * instead of silently losing the event.
 */
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return jsonNoStore(
      { message: "Webhook receiver is not configured" },
      { status: 503 },
    );
  }

  const body = await readBoundedTextBody(request, 256 * 1024);
  if (!body.ok) {
    const status = body.reason === "too_large" ? 413 : 400;
    return jsonNoStore(
      { message: body.reason === "too_large" ? "Webhook body is too large" : "Invalid webhook body" },
      { status },
    );
  }
  const payload = body.text;
  let event: { type?: string; data?: { to?: unknown; email_id?: unknown } };
  try {
    event = verifyResendWebhook(
      payload,
      {
        id: request.headers.get("svix-id") ?? "",
        timestamp: request.headers.get("svix-timestamp") ?? "",
        signature: request.headers.get("svix-signature") ?? "",
      },
      secret,
    );
  } catch {
    // Bad signature, missing headers, or a timestamp outside the replay window.
    return jsonNoStore({ message: "Invalid signature" }, { status: 401 });
  }

  const decision = classifyResendEvent(event.type);
  const providerMessageId = event.data?.email_id;
  if (isApplicationDeliveryEvent(event.type) && typeof providerMessageId === "string") {
    const deliverySupabase = createSupabaseServiceClient();
    if (!deliverySupabase) {
      return jsonNoStore({ message: "Delivery tracking is not configured" }, { status: 503 });
    }
    const { error } = await deliverySupabase.rpc("record_application_email_delivery_event", {
      _provider_message_id: providerMessageId,
      _event_type: event.type,
    });
    if (error) {
      console.error("Resend application delivery event could not be stored.", {
        code: error.code,
        eventType: event.type,
      });
      return jsonNoStore({ message: "Delivery event could not be stored" }, { status: 502 });
    }
  }
  if (!decision.suppress) {
    // Acknowledge the rest so Resend stops retrying; there is nothing to record.
    return jsonNoStore({ message: "Ignored", type: event.type ?? null });
  }

  const recipients = eventRecipients(event);
  if (recipients.length === 0) {
    return jsonNoStore({ message: "No recipients to suppress" });
  }

  const supabase = createSupabaseServiceClient();
  if (!supabase) {
    return jsonNoStore(
      { message: "Suppression is not configured" },
      { status: 503 },
    );
  }

  let suppressed = 0;
  for (const email of recipients) {
    const { error } = await supabase.rpc("opt_out_engagement", {
      _email: email,
      _reason: decision.reason,
    });
    if (error) {
      // 5xx so Resend retries; the write is idempotent, so a repeat is safe.
      console.error("Resend suppression could not be stored.", {
        code: error.code,
      });
      return jsonNoStore(
        { message: "Suppression could not be stored", suppressed },
        { status: 502 },
      );
    }
    suppressed += 1;
  }

  return jsonNoStore({
    message: "Suppressed",
    reason: decision.reason,
    suppressed,
  });
}
