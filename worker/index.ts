/** Cloudflare Worker entry point for the İşBul KKTC app and scheduled delivery. */
import handler from "vinext/server/fetch-handler";
import {
  isAllowedWorkersDevIngressRequest,
  isWorkersDevMailIngressHost,
} from "../src/server/email/mail-ingress-host";
import {
  createScheduledHandler,
  type CronExecutionContext,
  type CronRuntimeEnv,
  type InternalFetchHandler,
} from "./cron";

type HandlerEnv = NonNullable<Parameters<typeof handler.fetch>[1]>;
type HandlerContext = NonNullable<Parameters<typeof handler.fetch>[2]>;

type WorkerEnv = HandlerEnv & CronRuntimeEnv;
type WorkerContext = HandlerContext & CronExecutionContext;

const scheduled = createScheduledHandler<WorkerEnv, WorkerContext>(
  handler as InternalFetchHandler<WorkerEnv, WorkerContext>,
);

function deniedIngressResponse(status: 404 | 503): Response {
  return new Response(null, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0, must-revalidate",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx: WorkerContext,
  ): Promise<Response> {
    if (env.BUILD_ENVIRONMENT === "production") {
      const url = new URL(request.url);
      // Version/deployment workers.dev URLs may be reachable independently of
      // the canonical script hostname. Do not let any such hostname fall
      // through to the full application: only the configured production
      // machine-ingress hostname may reach its exact POST allowlist.
      if (url.hostname.endsWith(".workers.dev")) {
        const expectedIngressHost = env.MAIL_INGRESS_WORKERS_DEV_HOST;
        if (!expectedIngressHost) {
          console.error("Production Worker machine-ingress hostname is not configured.");
          return deniedIngressResponse(503);
        }
        if (!isWorkersDevMailIngressHost(url.hostname, expectedIngressHost)) {
          return deniedIngressResponse(404);
        }
        if (!isAllowedWorkersDevIngressRequest(request.method, url.pathname)) {
          return deniedIngressResponse(404);
        }
      }
    }

    return handler.fetch(request, env, ctx);
  },
  scheduled,
};
