import { dispatchApplicationNotifications } from "@/server/notifications/dispatch-application-notifications";
import { jsonNoStore } from "@/server/http/no-store-response";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

async function dispatch(request: Request) {
  const authorization = request.headers.get("authorization");
  const acceptedSecrets = [
    process.env.CRON_SECRET,
    process.env.NOTIFICATION_CRON_SECRET,
  ].filter((secret): secret is string => Boolean(secret));
  if (
    !authorization ||
    !acceptedSecrets.some((secret) => authorization === `Bearer ${secret}`)
  ) {
    return jsonNoStore({ message: "Unauthorized" }, { status: 401 });
  }

  const result = await dispatchApplicationNotifications({
    batchSize: 50,
    timeoutMs: 55_000,
  });

  const payload = {
    message: "Application notifications dispatched",
    claimed: result.claimed,
    sent: result.sent,
    failed: result.failed,
  };

  if (!result.ok) {
    return jsonNoStore(
      payload,
      { status: result.status && result.status >= 400 ? 502 : 503 },
    );
  }

  return jsonNoStore(payload);
}

// Vercel Cron invokes GET. POST remains available for an authenticated
// operational/manual dispatch and is covered by the same security checks.
export async function GET(request: Request) {
  return dispatch(request);
}

export async function POST(request: Request) {
  return dispatch(request);
}
