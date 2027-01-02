export interface CronRuntimeEnv {
  APP_URL?: string;
  NEXT_PUBLIC_APP_URL?: string;
  BUILD_ENVIRONMENT?: string;
  MAIL_INGRESS_WORKERS_DEV_HOST?: string;
  CRON_SECRET?: string;
  NOTIFICATION_CRON_SECRET?: string;
  PUSH_CRON_SECRET?: string;
}

export interface CronExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

export interface ScheduledControllerLike {
  cron: string;
  scheduledTime: number;
}

export interface InternalFetchHandler<Env, Context extends CronExecutionContext> {
  fetch(request: Request, env: Env, ctx: Context): Promise<Response>;
}

type CronJob<Env> = {
  path: string;
  getSecret(env: Env): string | undefined;
  requiredSecretNames: readonly string[];
};

const CRON_JOBS: readonly CronJob<CronRuntimeEnv>[] = [
  {
    path: "/api/push/dispatch",
    getSecret: (env) => env.CRON_SECRET ?? env.PUSH_CRON_SECRET,
    requiredSecretNames: ["CRON_SECRET", "PUSH_CRON_SECRET"],
  },
  {
    path: "/api/cron/send-application-notifications",
    getSecret: (env) => env.CRON_SECRET ?? env.NOTIFICATION_CRON_SECRET,
    requiredSecretNames: ["CRON_SECRET", "NOTIFICATION_CRON_SECRET"],
  },
];

function canonicalAppOrigin(env: CronRuntimeEnv): string {
  const configuredOrigin = env.APP_URL ?? env.NEXT_PUBLIC_APP_URL;
  if (!configuredOrigin) {
    throw new Error("Cloudflare scheduled dispatch requires APP_URL.");
  }

  let parsed: URL;
  try {
    parsed = new URL(configuredOrigin);
  } catch {
    throw new Error("Cloudflare scheduled dispatch received an invalid APP_URL.");
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(
      "Cloudflare scheduled dispatch requires an HTTPS origin without credentials, path, query, or fragment.",
    );
  }

  return parsed.origin;
}

/**
 * Invoke the existing authenticated Next.js route handlers in-process.
 *
 * The Vercel deployment used to schedule these two same-origin routes every
 * five minutes. Cloudflare Cron now invokes the same handlers through vinext's
 * Worker fetch handler; it never makes an outbound request to the public
 * domain and never bypasses the route-level bearer checks.
 */
export function createScheduledHandler<
  Env extends CronRuntimeEnv,
  Context extends CronExecutionContext,
>(handler: InternalFetchHandler<Env, Context>) {
  return async (
    controller: ScheduledControllerLike,
    env: Env,
    ctx: Context,
  ): Promise<void> => {
    const origin = canonicalAppOrigin(env);

    const dispatches = CRON_JOBS.map(async (job) => {
      const secret = job.getSecret(env);
      if (!secret) {
        throw new Error(
          `Scheduled route ${job.path} is disabled: configure ${job.requiredSecretNames.join(" or ")}.`,
        );
      }

      const request = new Request(new URL(job.path, origin), {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
        },
      });
      const response = await handler.fetch(request, env, ctx);
      if (!response.ok) {
        throw new Error(
          `Scheduled route ${job.path} returned HTTP ${response.status}.`,
        );
      }

      console.info("Cloudflare scheduled route completed.", {
        cron: controller.cron,
        path: job.path,
        status: response.status,
        scheduledTime: controller.scheduledTime,
      });
    });

    ctx.waitUntil(
      Promise.allSettled(dispatches).then((results) => {
        const failedPaths = results.flatMap((result, index) =>
          result.status === "rejected" ? [CRON_JOBS[index].path] : [],
        );
        if (failedPaths.length > 0) {
          throw new Error(
            `Cloudflare scheduled dispatch failed for: ${failedPaths.join(", ")}.`,
          );
        }
      }),
    );
  };
}
