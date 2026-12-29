import { bindings, defineConfig, defineWorker } from "cf/config";

const workerName = "isbulkktc-qa";
const appUrl =
  process.env.APP_URL ??
  `https://${workerName}.muhammedali-kahraman.workers.dev`;
const buildCommit =
  process.env.WORKERS_CI_COMMIT_SHA ??
  process.env.GITHUB_SHA ??
  process.env.BUILD_COMMIT_SHA ??
  "local";
const buildBranch =
  process.env.WORKERS_CI_BRANCH ??
  process.env.GITHUB_REF_NAME ??
  process.env.BUILD_ENVIRONMENT ??
  "staging";
const buildEnvironment =
  process.env.BUILD_ENVIRONMENT ??
  (buildBranch === "main" ? "production" : "staging");

const workerEnv = {
  ASSETS: bindings.assets(),
  IMAGES: bindings.images(),
  NEXT_PUBLIC_SUPABASE_URL: bindings.text(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  ),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: bindings.text(
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  ),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: bindings.text(
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
      "",
  ),
  APP_URL: bindings.text(appUrl),
  BUILD_COMMIT_SHA: bindings.text(buildCommit),
  BUILD_ENVIRONMENT: bindings.text(buildEnvironment),
  ...(process.env.SUPABASE_SERVICE_ROLE_KEY
    ? { SUPABASE_SERVICE_ROLE_KEY: bindings.secret() }
    : {}),
  ...(process.env.PUSH_CRON_SECRET
    ? { PUSH_CRON_SECRET: bindings.secret() }
    : {}),
};

export default defineConfig({
  worker: defineWorker({
    name: workerName,
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-29",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: true,
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      // Run the app Worker before assets for HTML, API, RSC and image
      // optimization routes. Public files bypass the Worker so they consume
      // the free static-assets path rather than the Workers request quota.
      runWorkerFirst: [
        "/*",
        "!/_next/static/*",
        "!/*/_next/static/*",
        "!/images/*",
        "!/logos/*",
        "!/icons/*",
        "!/decoders/*",
        "!/videos/*",
        "!/favicon.ico",
        "!/apple-touch-icon.png",
        "!/icon-*",
        "!/offline.html",
        "!/sw.js",
        "!/pdf.worker.min.mjs",
        "!/isbulkktcada1d9ce6917a3363df4ff8fccc7629a.txt",
      ],
    },
    env: workerEnv,
  }),
});
