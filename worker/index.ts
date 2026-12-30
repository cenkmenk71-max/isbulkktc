/** Cloudflare Worker entry point for the İşBul KKTC app and scheduled delivery. */
import handler from "vinext/server/fetch-handler";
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

export default {
  fetch(request: Request, env: WorkerEnv, ctx: WorkerContext): Promise<Response> {
    return handler.fetch(request, env, ctx);
  },
  scheduled,
};
