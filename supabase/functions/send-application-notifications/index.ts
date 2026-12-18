import { renderNotificationEmail } from "../_shared/email-render.ts";
import { readPostgrestRpcResponse } from "../_shared/postgrest-rpc-response.ts";

type EventType = "submitted" | "viewed" | "status_changed";

type OutboxItem = {
  outbox_id: string;
  notification_id: string;
  recipient_user_id: string;
  recipient_email: string;
  recipient_locale: string;
  recipient_is_candidate: boolean;
  event_type: EventType;
  job_title: string;
  application_status: string;
  application_id: string;
};

type DirectApplicationEmail = {
  outbox_id: string;
  application_id: string;
  recipient_email: string;
  candidate_name: string;
  job_title: string;
  company_name: string;
  cover_letter: string;
  resume_storage_path: string;
  resume_filename: string;
  resume_mime_type: string;
  resume_file_size_bytes: number;
};

type DirectApplicationWhatsapp = {
  outbox_id: string;
  application_id: string;
  recipient_phone: string;
  candidate_name: string;
  job_title: string;
  company_name: string;
  cover_letter: string;
  resume_storage_path: string;
  resume_filename: string;
  resume_mime_type: string;
  resume_file_size_bytes: number;
};

function response(status: number, message: string) {
  return new Response(JSON.stringify({ message }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function isAllowedOrigin(url: URL) {
  const localHosts = ["localhost", "127.0.0.1", "kong"];
  return (
    url.pathname === "/" &&
    !url.search &&
    !url.hash &&
    !url.username &&
    !url.password &&
    (url.protocol === "https:" ||
      (url.protocol === "http:" && localHosts.includes(url.hostname)))
  );
}

async function rpc<T>(
  supabaseUrl: string,
  serviceKey: string,
  name: string,
  body: Record<string, unknown>,
): Promise<T> {
  const result = await fetch(new URL(`/rest/v1/rpc/${name}`, supabaseUrl), {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  return readPostgrestRpcResponse<T>(result, name);
}

function safeFilename(value: string) {
  const cleaned = value.normalize("NFKC").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 120);
  return cleaned.toLowerCase().endsWith(".pdf") ? cleaned : `${cleaned || "cv"}.pdf`;
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function storageObjectUrl(baseUrl: URL, path: string) {
  const encoded = path.split("/").map((segment) => encodeURIComponent(segment)).join("/");
  return new URL(`/storage/v1/object/private-resumes/${encoded}`, baseUrl);
}

function getEmailContent(item: OutboxItem, appUrl: URL) {
  const locale = item.recipient_locale;
  const dashboardPath = item.recipient_is_candidate
    ? "/profile/dashboard#my-applications"
    : `/company/dashboard/applications/${item.application_id}`;
  const localePrefix = locale === "tr" ? "" : `/${locale}`;
  const dashboardUrl = new URL(`${localePrefix}${dashboardPath}`, appUrl).toString();
  const siteUrl = new URL(localePrefix || "/", appUrl).toString();

  return renderNotificationEmail({
    locale,
    siteUrl,
    eventType: item.event_type,
    isCandidate: item.recipient_is_candidate,
    jobTitle: item.job_title,
    status: item.application_status,
    dashboardUrl,
  });
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return response(405, "Method not allowed");
  }

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  // A dedicated worker token remains supported for existing schedules.
  // Vercel's server-side dispatcher also authenticates with the Supabase
  // service-role bearer, so accept that credential even when a dedicated
  // NOTIFICATION_WORKER_TOKEN is configured. Both are server-only secrets.
  const workerToken =
    Deno.env.get("NOTIFICATION_WORKER_TOKEN") ?? serviceKey;

  // Authenticate before any configuration check: an unauthenticated caller must
  // never learn whether delivery is configured, and the guard must fail closed
  // when neither server-only credential is available.
  if (
    !workerToken ||
    request.headers.get("authorization") !== `Bearer ${workerToken}`
  ) {
    if (
      !serviceKey ||
      request.headers.get("authorization") !== `Bearer ${serviceKey}`
    ) {
      return response(401, "Unauthorized");
    }
  }

  const supabaseUrlValue = Deno.env.get("SUPABASE_URL");
  // Prefer server-injected production credentials from the authenticated
  // Vercel dispatcher. This keeps the live Resend credential in Vercel's
  // secret store and avoids a stale duplicate in Supabase Function secrets.
  // Never log these values; the request is accepted only after worker auth.
  const resendApiKey =
    request.headers.get("x-resend-api-key")?.trim() ||
    Deno.env.get("RESEND_API_KEY");
  const encodedEmailFrom = request.headers.get("x-resend-from-email-base64")?.trim();
  let forwardedEmailFrom: string | null = null;
  if (encodedEmailFrom) {
    try {
      const binary = atob(encodedEmailFrom);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      forwardedEmailFrom = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return response(400, "Invalid sender configuration");
    }
  }
  // Keep the legacy plain-ASCII header as a compatibility fallback for
  // existing trusted server-side callers; Vercel sends the UTF-8-safe form.
  const emailFrom =
    forwardedEmailFrom ||
    request.headers.get("x-resend-from-email")?.trim() ||
    Deno.env.get("RESEND_FROM_EMAIL");
  const appUrlValue =
    request.headers.get("x-app-url")?.trim() ||
    Deno.env.get("APP_URL");
  const metaWhatsAppAccessToken =
    request.headers.get("x-meta-whatsapp-access-token")?.trim() ||
    Deno.env.get("META_WHATSAPP_ACCESS_TOKEN");
  const metaWhatsAppPhoneNumberId =
    request.headers.get("x-meta-whatsapp-phone-number-id")?.trim() ||
    Deno.env.get("META_WHATSAPP_PHONE_NUMBER_ID");
  const metaWhatsAppApiVersion =
    request.headers.get("x-meta-whatsapp-api-version")?.trim() ||
    Deno.env.get("META_WHATSAPP_API_VERSION") ||
    "v27.0";
  const metaWhatsAppTemplateName =
    request.headers.get("x-meta-whatsapp-template-name")?.trim() ||
    Deno.env.get("META_WHATSAPP_APPLICATION_TEMPLATE_NAME");
  const metaWhatsAppTemplateLanguage =
    request.headers.get("x-meta-whatsapp-template-language")?.trim() ||
    Deno.env.get("META_WHATSAPP_APPLICATION_TEMPLATE_LANGUAGE") ||
    "tr";
  const metaWhatsAppTemplateApproved =
    request.headers.get("x-meta-whatsapp-template-approved")?.trim() ||
    Deno.env.get("META_WHATSAPP_TEMPLATE_APPROVED");
  const whatsappConfigured = Boolean(
    metaWhatsAppAccessToken &&
    metaWhatsAppPhoneNumberId &&
    metaWhatsAppTemplateApproved === "true" &&
    metaWhatsAppTemplateName &&
    /^[A-Za-z0-9_]+$/.test(metaWhatsAppTemplateName) &&
    /^v[0-9]+\.[0-9]+$/.test(metaWhatsAppApiVersion) &&
    /^[a-z]{2}(?:_[A-Z]{2})?$/.test(metaWhatsAppTemplateLanguage)
  );
  if (!supabaseUrlValue || !resendApiKey || !emailFrom || !appUrlValue) {
    return response(503, "Notification delivery is not configured");
  }

  let supabaseUrl: URL;
  let appUrl: URL;
  try {
    supabaseUrl = new URL(supabaseUrlValue);
    appUrl = new URL(appUrlValue);
  } catch {
    return response(503, "Notification delivery configuration is invalid");
  }
  if (!isAllowedOrigin(supabaseUrl) || !isAllowedOrigin(appUrl) || !emailFrom.includes("@")) {
    return response(503, "Notification delivery configuration is invalid");
  }

  let batchSize = 20;
  try {
    const input = await request.json();
    if (
      typeof input === "object" &&
      input !== null &&
      "_batch_size" in input
    ) {
      const requestedSize = input._batch_size;
      if (
        typeof requestedSize !== "number" ||
        !Number.isInteger(requestedSize) ||
        requestedSize < 1 ||
        requestedSize > 100
      ) {
        return response(400, "Invalid batch size");
      }
      batchSize = requestedSize;
    }
  } catch {
    return response(400, "Invalid request body");
  }

  let items: OutboxItem[];
  try {
    items = await rpc<OutboxItem[]>(supabaseUrl.toString(), serviceKey, "claim_notification_email_outbox", {
      _batch_size: batchSize,
    });
  } catch (error) {
    console.error("Notification outbox claim failed.", {
      error: error instanceof Error ? error.message : "unknown_error",
    });
    return response(502, "Notification queue is temporarily unavailable");
  }

  let sent = 0;
  let failed = 0;
  let employerSent = 0;
  const employerAcceptedApplicationIds: string[] = [];
  for (const item of items) {
    try {
      const email = getEmailContent(item, appUrl);
      const resendResponse = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `application-notification/${item.notification_id}`,
        },
        body: JSON.stringify({
          from: emailFrom,
          to: [item.recipient_email],
          subject: email.subject,
          text: email.text,
          html: email.html,
        }),
      });
      const resendResult = await resendResponse.json();

      if (
        !resendResponse.ok ||
        typeof resendResult !== "object" ||
        resendResult === null ||
        typeof resendResult.id !== "string"
      ) {
        await rpc(supabaseUrl.toString(), serviceKey, "finish_notification_email", {
          _outbox_id: item.outbox_id,
          _provider_message_id: null,
          _error_code: `resend_http_${resendResponse.status}`,
        });
        failed += 1;
        continue;
      }

      await rpc(supabaseUrl.toString(), serviceKey, "finish_notification_email", {
        _outbox_id: item.outbox_id,
        _provider_message_id: resendResult.id,
        _error_code: null,
      });
      sent += 1;
      if (!item.recipient_is_candidate) {
        employerSent += 1;
        employerAcceptedApplicationIds.push(item.application_id);
      }
    } catch (error) {
      console.error("Application notification delivery failed.", {
        outboxId: item.outbox_id,
        error: error instanceof Error ? error.message : "unknown_error",
      });
      try {
        await rpc(supabaseUrl.toString(), serviceKey, "finish_notification_email", {
          _outbox_id: item.outbox_id,
          _provider_message_id: null,
          _error_code: "notification_delivery_error",
        });
      } catch (finishError) {
        console.error("Notification retry could not be scheduled.", {
          outboxId: item.outbox_id,
          error:
            finishError instanceof Error
              ? finishError.message
              : "unknown_error",
        });
        return response(502, "A notification could not be scheduled for retry");
      }
      failed += 1;
    }
  }

  let directClaimed = 0;
  let directSent = 0;
  let directFailed = 0;
  const directAcceptedApplicationIds: string[] = [];
  try {
    const directItems = await rpc<DirectApplicationEmail[]>(
      supabaseUrl.toString(),
      serviceKey,
      "claim_direct_application_email_outbox",
      { _batch_size: Math.max(1, Math.min(batchSize, 50)) },
    );
    directClaimed = directItems.length;

    for (const item of directItems) {
      try {
        if (
          item.resume_mime_type !== "application/pdf" ||
          !Number.isInteger(item.resume_file_size_bytes) ||
          item.resume_file_size_bytes < 1 ||
          item.resume_file_size_bytes > 25 * 1024 * 1024
        ) {
          throw new Error("resume_attachment_metadata_invalid");
        }

        const fileResponse = await fetch(
          storageObjectUrl(supabaseUrl, item.resume_storage_path),
          {
            method: "GET",
            headers: {
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`,
            },
          },
        );
        if (!fileResponse.ok) {
          throw new Error(`resume_storage_http_${fileResponse.status}`);
        }
        const fileBytes = new Uint8Array(await fileResponse.arrayBuffer());
        if (
          fileBytes.byteLength !== item.resume_file_size_bytes ||
          new TextDecoder().decode(fileBytes.subarray(0, 5)) !== "%PDF-"
        ) {
          throw new Error("resume_attachment_integrity_failed");
        }

        const filename = safeFilename(item.resume_filename);
        const coverLetter = item.cover_letter?.trim() || "";
        const subject = `New application: ${item.job_title}`;
        const details = [
          `Job: ${item.job_title}`,
          `Company: ${item.company_name}`,
          `Candidate: ${item.candidate_name}`,
          `Application reference: ${item.application_id}`,
          coverLetter ? `Cover letter:\n${coverLetter}` : "",
          "",
          "The candidate's CV is attached as a PDF.",
        ].filter(Boolean).join("\n");
        const html = `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#1c2b24"><h2>New job application</h2><p><strong>Position:</strong> ${escapeHtml(item.job_title)}</p><p><strong>Company:</strong> ${escapeHtml(item.company_name)}</p><p><strong>Candidate:</strong> ${escapeHtml(item.candidate_name)}</p><p><strong>Application reference:</strong> ${escapeHtml(item.application_id)}</p>${coverLetter ? `<h3>Cover letter</h3><p style="white-space:pre-wrap">${escapeHtml(coverLetter)}</p>` : ""}<p>The candidate's CV is attached as a PDF.</p></div>`;

        const resendResponse = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": `application-direct/${item.outbox_id}`,
          },
          body: JSON.stringify({
            from: emailFrom,
            to: [item.recipient_email],
            subject,
            text: details,
            html,
            attachments: [{
              filename,
              content: bytesToBase64(fileBytes),
              content_type: "application/pdf",
            }],
          }),
        });
        const resendResult = await resendResponse.json();

        if (
          !resendResponse.ok ||
          typeof resendResult !== "object" ||
          resendResult === null ||
          typeof resendResult.id !== "string"
        ) {
          await rpc(supabaseUrl.toString(), serviceKey, "finish_direct_application_email", {
            _outbox_id: item.outbox_id,
            _provider_message_id: null,
            _error_code: `resend_http_${resendResponse.status}`,
          });
          directFailed += 1;
          continue;
        }

        await rpc(supabaseUrl.toString(), serviceKey, "finish_direct_application_email", {
          _outbox_id: item.outbox_id,
          _provider_message_id: resendResult.id,
          _error_code: null,
        });
        directSent += 1;
        directAcceptedApplicationIds.push(item.application_id);
      } catch (error) {
        console.error("Direct application CV delivery failed.", {
          outboxId: item.outbox_id,
          error: error instanceof Error ? error.message : "unknown_error",
        });
        try {
          await rpc(supabaseUrl.toString(), serviceKey, "finish_direct_application_email", {
            _outbox_id: item.outbox_id,
            _provider_message_id: null,
            _error_code:
              error instanceof Error && /^[A-Za-z0-9_-]+$/.test(error.message)
                ? error.message.slice(0, 80)
                : "direct_application_delivery_error",
          });
        } catch (finishError) {
          console.error("Direct application CV retry could not be scheduled.", {
            outboxId: item.outbox_id,
            error: finishError instanceof Error ? finishError.message : "unknown_error",
          });
          return response(502, "A direct application CV could not be scheduled for retry");
        }
        directFailed += 1;
      }
    }
  } catch (error) {
    console.error("Direct application outbox claim failed.", {
      error: error instanceof Error ? error.message : "unknown_error",
    });
    return response(502, "Direct application queue is temporarily unavailable");
  }

  let whatsappClaimed = 0;
  let whatsappSent = 0;
  let whatsappFailed = 0;
  const whatsappAcceptedApplicationIds: string[] = [];

  // WhatsApp runs as an independent delivery lane. Without every Meta
  // credential and an approved template, leave its durable outbox untouched;
  // e-mail delivery continues and no WhatsApp success is reported.
  if (
    whatsappConfigured &&
    metaWhatsAppAccessToken &&
    metaWhatsAppPhoneNumberId &&
    metaWhatsAppTemplateName
  ) {
    try {
      const whatsappItems = await rpc<DirectApplicationWhatsapp[]>(
        supabaseUrl.toString(),
        serviceKey,
        "claim_direct_application_whatsapp_outbox",
        { _batch_size: Math.max(1, Math.min(batchSize, 50)) },
      );
      whatsappClaimed = whatsappItems.length;

      for (const item of whatsappItems) {
        try {
          if (
            item.resume_mime_type !== "application/pdf" ||
            !Number.isInteger(item.resume_file_size_bytes) ||
            item.resume_file_size_bytes < 1 ||
            item.resume_file_size_bytes > 25 * 1024 * 1024 ||
            !/^\+[1-9][0-9]{7,14}$/.test(item.recipient_phone)
          ) {
            throw new Error("whatsapp_attachment_metadata_invalid");
          }

          const fileResponse = await fetch(
            storageObjectUrl(supabaseUrl, item.resume_storage_path),
            {
              method: "GET",
              headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
              },
            },
          );
          if (!fileResponse.ok) {
            throw new Error(`whatsapp_resume_storage_http_${fileResponse.status}`);
          }
          const fileBytes = new Uint8Array(await fileResponse.arrayBuffer());
          if (
            fileBytes.byteLength !== item.resume_file_size_bytes ||
            new TextDecoder().decode(fileBytes.subarray(0, 5)) !== "%PDF-"
          ) {
            throw new Error("whatsapp_resume_integrity_failed");
          }

          const filename = safeFilename(item.resume_filename);
          const mediaForm = new FormData();
          mediaForm.set("messaging_product", "whatsapp");
          mediaForm.set("type", "application/pdf");
          mediaForm.set(
            "file",
            new File([fileBytes], filename, { type: "application/pdf" }),
          );

          const mediaResponse = await fetch(
            `https://graph.facebook.com/${metaWhatsAppApiVersion}/${encodeURIComponent(metaWhatsAppPhoneNumberId)}/media`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${metaWhatsAppAccessToken}`,
              },
              body: mediaForm,
            },
          );
          const mediaResult = await mediaResponse.json();
          if (
            !mediaResponse.ok ||
            typeof mediaResult !== "object" ||
            mediaResult === null ||
            typeof mediaResult.id !== "string"
          ) {
            throw new Error(`meta_whatsapp_media_http_${mediaResponse.status}`);
          }

          const messageResponse = await fetch(
            `https://graph.facebook.com/${metaWhatsAppApiVersion}/${encodeURIComponent(metaWhatsAppPhoneNumberId)}/messages`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${metaWhatsAppAccessToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                messaging_product: "whatsapp",
                recipient_type: "individual",
                to: item.recipient_phone.replace(/^\+/, ""),
                type: "template",
                biz_opaque_callback_data: item.outbox_id,
                template: {
                  name: metaWhatsAppTemplateName,
                  language: { code: metaWhatsAppTemplateLanguage },
                  components: [
                    {
                      type: "header",
                      parameters: [
                        {
                          type: "document",
                          document: {
                            id: mediaResult.id,
                            filename,
                          },
                        },
                      ],
                    },
                    {
                      type: "body",
                      parameters: [
                        { type: "text", text: item.job_title.slice(0, 200) },
                        { type: "text", text: item.company_name.slice(0, 200) },
                        { type: "text", text: item.candidate_name.slice(0, 200) },
                        { type: "text", text: item.application_id },
                        {
                          type: "text",
                          text: item.cover_letter.trim().slice(0, 800) || "Ön yazı belirtilmedi.",
                        },
                      ],
                    },
                  ],
                },
              }),
            },
          );
          const messageResult = await messageResponse.json();
          const providerMessageId =
            typeof messageResult === "object" &&
            messageResult !== null &&
            Array.isArray(messageResult.messages) &&
            typeof messageResult.messages[0]?.id === "string"
              ? messageResult.messages[0].id
              : null;
          if (!messageResponse.ok || !providerMessageId) {
            throw new Error(`meta_whatsapp_message_http_${messageResponse.status}`);
          }

          await rpc(supabaseUrl.toString(), serviceKey, "finish_direct_application_whatsapp", {
            _outbox_id: item.outbox_id,
            _provider_message_id: providerMessageId,
            _error_code: null,
          });
          whatsappSent += 1;
          whatsappAcceptedApplicationIds.push(item.application_id);
        } catch (error) {
          console.error("Direct application WhatsApp delivery failed.", {
            outboxId: item.outbox_id,
            error: error instanceof Error ? error.message : "unknown_error",
          });
          try {
            await rpc(supabaseUrl.toString(), serviceKey, "finish_direct_application_whatsapp", {
              _outbox_id: item.outbox_id,
              _provider_message_id: null,
              _error_code:
                error instanceof Error && /^[A-Za-z0-9_-]+$/.test(error.message)
                  ? error.message.slice(0, 80)
                  : "whatsapp_delivery_error",
            });
          } catch (finishError) {
            console.error("Direct WhatsApp retry could not be scheduled.", {
              outboxId: item.outbox_id,
              error: finishError instanceof Error ? finishError.message : "unknown_error",
            });
            return response(502, "A WhatsApp CV could not be scheduled for retry");
          }
          whatsappFailed += 1;
        }
      }
    } catch (error) {
      console.error("Direct WhatsApp outbox claim failed.", {
        error: error instanceof Error ? error.message : "unknown_error",
      });
      return response(502, "Direct WhatsApp queue is temporarily unavailable");
    }
  }

  return Response.json({
    claimed: items.length,
    sent,
    failed,
    employer_sent: employerSent,
    employer_accepted_application_ids: employerAcceptedApplicationIds,
    direct_claimed: directClaimed,
    direct_sent: directSent,
    direct_failed: directFailed,
    direct_accepted_application_ids: directAcceptedApplicationIds,
    whatsapp_configured: whatsappConfigured,
    whatsapp_claimed: whatsappClaimed,
    whatsapp_sent: whatsappSent,
    whatsapp_failed: whatsappFailed,
    whatsapp_accepted_application_ids: whatsappAcceptedApplicationIds,
  });
});
