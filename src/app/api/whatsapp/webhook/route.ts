import { createSupabaseServiceClient } from "@/server/db/supabase-server";
import { readBoundedTextBody } from "@/server/http/bounded-text-body";
import { jsonNoStore } from "@/server/http/no-store-response";
import {
  extractMetaWhatsAppStatusEvents,
  verifyMetaWhatsAppWebhookSignature,
} from "@/server/whatsapp/meta-webhook-core";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_META_WEBHOOK_BODY_BYTES = 256 * 1024;

/** Meta webhook subscription verification challenge. */
export async function GET(request: Request) {
  const verifyToken = process.env.META_WHATSAPP_VERIFY_TOKEN?.trim();
  if (!verifyToken) {
    return jsonNoStore(
      { message: "WhatsApp webhook receiver is not configured" },
      { status: 503 },
    );
  }

  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const suppliedToken = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (mode !== "subscribe" || suppliedToken !== verifyToken || !challenge) {
    return jsonNoStore({ message: "Webhook verification failed" }, { status: 403 });
  }

  return new Response(challenge, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * WhatsApp Business Platform delivery-status receiver.
 *
 * Meta's X-Hub-Signature-256 is checked over the exact raw body before JSON is
 * parsed or any database write takes place. Duplicate webhook deliveries are
 * safe: the status RPC updates the same provider message record idempotently.
 */
export async function POST(request: Request) {
  const appSecret = process.env.META_WHATSAPP_APP_SECRET?.trim();
  if (!appSecret) {
    return jsonNoStore(
      { message: "WhatsApp webhook receiver is not configured" },
      { status: 503 },
    );
  }

  const body = await readBoundedTextBody(request, MAX_META_WEBHOOK_BODY_BYTES);
  if (!body.ok) {
    return jsonNoStore(
      {
        message:
          body.reason === "too_large"
            ? "Webhook body is too large"
            : "Invalid webhook body",
      },
      { status: body.reason === "too_large" ? 413 : 400 },
    );
  }

  const validSignature = await verifyMetaWhatsAppWebhookSignature(
    body.text,
    request.headers.get("x-hub-signature-256"),
    appSecret,
  ).catch(() => false);
  if (!validSignature) {
    return jsonNoStore({ message: "Invalid signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body.text);
  } catch {
    return jsonNoStore({ message: "Invalid webhook JSON" }, { status: 400 });
  }

  const events = extractMetaWhatsAppStatusEvents(payload);
  if (events.length === 0) {
    return jsonNoStore({ message: "Acknowledged", updated: 0 });
  }

  let supabase;
  try {
    supabase = createSupabaseServiceClient();
  } catch {
    return jsonNoStore(
      { message: "WhatsApp delivery tracking is not configured" },
      { status: 503 },
    );
  }

  let updated = 0;
  for (const event of events) {
    const { data, error } = await supabase.rpc(
      "record_application_whatsapp_delivery_event",
      {
        _provider_message_id: event.providerMessageId,
        _event_type: event.status,
        _outbox_id: event.outboxId,
      },
    );
    if (error) {
      console.error("Meta WhatsApp delivery event could not be stored.", {
        code: error.code,
        eventType: event.status,
      });
      return jsonNoStore(
        { message: "Delivery event could not be stored", updated },
        { status: 502 },
      );
    }
    updated += typeof data === "number" ? data : 0;
  }

  return jsonNoStore({ message: "Acknowledged", updated });
}
