import { bindings, defineConfig, defineWorker, triggers } from "cf/config";
import { createWorkersResponseStoreSelfContainedConfig } from "@vinext/cloudflare/cache/config";

const buildBranch =
  process.env.WORKERS_CI_BRANCH ??
  process.env.GITHUB_REF_NAME ??
  "staging";
const buildEnvironment =
  process.env.BUILD_ENVIRONMENT ??
  (buildBranch === "main" ? "production" : "staging");
const isProductionBuild = buildEnvironment === "production";
// Public routes and Cron are separate, explicit production cutover switches.
// The first production Worker release can be prepared without taking public
// traffic or overlapping Vercel's still-active Cron jobs.
const enableProductionRoutes =
  isProductionBuild &&
  process.env.CLOUDFLARE_ENABLE_PUBLIC_ROUTES === "true";
const enableProductionCron =
  isProductionBuild &&
  process.env.CLOUDFLARE_CRON_ENABLED === "true";
const publicRouteTriggers = enableProductionRoutes
  ? [
      triggers.fetch({ pattern: "isbulkktc.com/*", zone: "isbulkktc.com" }),
      triggers.fetch({ pattern: "www.isbulkktc.com/*", zone: "isbulkktc.com" }),
    ]
  : [];
const cronTriggers = enableProductionCron
  ? [triggers.scheduled({ schedule: "*/5 * * * *" })]
  : [];
const workerTriggers = [...publicRouteTriggers, ...cronTriggers];
const workerName = isProductionBuild ? "isbulkktc" : "isbulkktc-qa";
const responseStoreBucket = isProductionBuild
  ? "isbulkktc-next-cache"
  : "isbulkktc-qa-cache";
const responseStore = await createWorkersResponseStoreSelfContainedConfig({
  worker: workerName,
  bucket: responseStoreBucket,
});
const appUrl =
  process.env.APP_URL ??
  (isProductionBuild
    ? "https://isbulkktc.com"
    : `https://${workerName}.muhammedali-kahraman.workers.dev`);
const buildCommit =
  process.env.WORKERS_CI_COMMIT_SHA ??
  process.env.GITHUB_SHA ??
  process.env.BUILD_COMMIT_SHA ??
  "local";

const workerEnv = {
  ASSETS: bindings.assets(),
  IMAGES: bindings.images(),

  // Supabase public client/auth configuration.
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

  // Public application configuration (also supplied at build time for Next.js).
  NEXT_PUBLIC_APP_URL: bindings.text(
    process.env.NEXT_PUBLIC_APP_URL ?? appUrl,
  ),
  NEXT_PUBLIC_GA_MEASUREMENT_ID: bindings.text(
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ?? "",
  ),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: bindings.text(
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "",
  ),
  NEXT_PUBLIC_SOCIAL_INSTAGRAM_URL: bindings.text(
    process.env.NEXT_PUBLIC_SOCIAL_INSTAGRAM_URL ?? "",
  ),
  NEXT_PUBLIC_SOCIAL_FACEBOOK_URL: bindings.text(
    process.env.NEXT_PUBLIC_SOCIAL_FACEBOOK_URL ?? "",
  ),
  NEXT_PUBLIC_SOCIAL_LINKEDIN_URL: bindings.text(
    process.env.NEXT_PUBLIC_SOCIAL_LINKEDIN_URL ?? "",
  ),
  NEXT_PUBLIC_SOCIAL_YOUTUBE_URL: bindings.text(
    process.env.NEXT_PUBLIC_SOCIAL_YOUTUBE_URL ?? "",
  ),
  NEXT_PUBLIC_SOCIAL_X_URL: bindings.text(
    process.env.NEXT_PUBLIC_SOCIAL_X_URL ?? "",
  ),
  NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION: bindings.text(
    process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION ?? "",
  ),
  NEXT_PUBLIC_BING_SITE_VERIFICATION: bindings.text(
    process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION ?? "",
  ),
  NEXT_PUBLIC_YANDEX_SITE_VERIFICATION: bindings.text(
    process.env.NEXT_PUBLIC_YANDEX_SITE_VERIFICATION ?? "",
  ),

  // Non-secret server configuration.
  APP_URL: bindings.text(appUrl),
  // Production workers.dev is exposed only as a machine-ingress origin.
  // worker/index.ts enforces an exact POST allowlist; QA keeps its normal
  // workers.dev preview host and has no separate ingress alias.
  MAIL_INGRESS_WORKERS_DEV_HOST: bindings.text(
    isProductionBuild
      ? "isbulkktc.muhammedali-kahraman.workers.dev"
      : "",
  ),
  RESEND_FROM_EMAIL: bindings.text(process.env.RESEND_FROM_EMAIL ?? ""),
  SALES_CONTACT_EMAIL: bindings.text(
    process.env.SALES_CONTACT_EMAIL ?? "",
  ),
  COMPANY_REVIEW_INBOX_EMAIL: bindings.text(
    process.env.COMPANY_REVIEW_INBOX_EMAIL ?? "",
  ),
  FEEDBACK_INBOX_EMAIL: bindings.text(
    process.env.FEEDBACK_INBOX_EMAIL ?? "",
  ),
  SALES_INBOX_EMAIL: bindings.text(process.env.SALES_INBOX_EMAIL ?? ""),
  AUTH_OAUTH_PROVIDERS: bindings.text(
    process.env.AUTH_OAUTH_PROVIDERS ?? "",
  ),
  SUPPORT_AI_PROVIDER: bindings.text(
    process.env.SUPPORT_AI_PROVIDER ?? "gemini",
  ),
  SUPPORT_AI_MODEL: bindings.text(process.env.SUPPORT_AI_MODEL ?? ""),
  SUPPORT_AI_BASE_URL: bindings.text(process.env.SUPPORT_AI_BASE_URL ?? ""),
  GEMINI_CV_MODEL: bindings.text(
    process.env.GEMINI_CV_MODEL ?? "gemini-3.8-flash",
  ),
  GEMINI_CV_FALLBACK_MODEL: bindings.text(
    process.env.GEMINI_CV_FALLBACK_MODEL ?? "gemini-3.6-flash",
  ),
  GROQ_CV_MODEL: bindings.text(
    process.env.GROQ_CV_MODEL ?? "openai/gpt-oss-20b",
  ),
  GROQ_CV_VISION_MODEL: bindings.text(
    process.env.GROQ_CV_VISION_MODEL ?? "qwen/qwen3.8-27b",
  ),
  VAPID_PUBLIC_KEY: bindings.text(process.env.VAPID_PUBLIC_KEY ?? ""),
  VAPID_SUBJECT: bindings.text(
    process.env.VAPID_SUBJECT ?? "mailto:info@isbulkktc.com",
  ),
  META_WHATSAPP_PHONE_NUMBER_ID: bindings.text(
    process.env.META_WHATSAPP_PHONE_NUMBER_ID ?? "",
  ),
  META_WHATSAPP_API_VERSION: bindings.text(
    process.env.META_WHATSAPP_API_VERSION ?? "v27.0",
  ),
  META_WHATSAPP_APPLICATION_TEMPLATE_NAME: bindings.text(
    process.env.META_WHATSAPP_APPLICATION_TEMPLATE_NAME ?? "",
  ),
  META_WHATSAPP_APPLICATION_TEMPLATE_LANGUAGE: bindings.text(
    process.env.META_WHATSAPP_APPLICATION_TEMPLATE_LANGUAGE ?? "tr",
  ),
  META_WHATSAPP_TEMPLATE_APPROVED: bindings.text(
    process.env.META_WHATSAPP_TEMPLATE_APPROVED ?? "false",
  ),
  MARKETING_CAMPAIGN_CONSENT_READY: bindings.text(
    process.env.MARKETING_CAMPAIGN_CONSENT_READY ?? "false",
  ),
  CANDIDATE_JOB_ANNOUNCEMENTS_READY: bindings.text(
    process.env.CANDIDATE_JOB_ANNOUNCEMENTS_READY ?? "false",
  ),

  BUILD_COMMIT_SHA: bindings.text(buildCommit),
  BUILD_ENVIRONMENT: bindings.text(buildEnvironment),

  // Optional credentials are declared only when supplied by the isolated
  // staging build. cf deploy transfers these from its temporary secrets file
  // as encrypted Worker secrets; no credential is stored in this source file.
  ...(process.env.SUPABASE_SERVICE_ROLE_KEY
    ? { SUPABASE_SERVICE_ROLE_KEY: bindings.secret() }
    : {}),
  ...(process.env.CRON_SECRET
    ? { CRON_SECRET: bindings.secret() }
    : {}),
  ...(process.env.NOTIFICATION_CRON_SECRET
    ? { NOTIFICATION_CRON_SECRET: bindings.secret() }
    : {}),
  ...(process.env.CANDIDATE_JOB_ANNOUNCEMENTS_CRON_SECRET
    ? { CANDIDATE_JOB_ANNOUNCEMENTS_CRON_SECRET: bindings.secret() }
    : {}),
  ...(process.env.PUSH_CRON_SECRET
    ? { PUSH_CRON_SECRET: bindings.secret() }
    : {}),
  ...(process.env.RESEND_API_KEY
    ? { RESEND_API_KEY: bindings.secret() }
    : {}),
  ...(process.env.RESEND_WEBHOOK_SECRET
    ? { RESEND_WEBHOOK_SECRET: bindings.secret() }
    : {}),
  ...(process.env.ENGAGEMENT_CRON_SECRET
    ? { ENGAGEMENT_CRON_SECRET: bindings.secret() }
    : {}),
  ...(process.env.MARKETING_CRON_SECRET
    ? { MARKETING_CRON_SECRET: bindings.secret() }
    : {}),
  ...(process.env.ENGAGEMENT_UNSUBSCRIBE_SECRET
    ? { ENGAGEMENT_UNSUBSCRIBE_SECRET: bindings.secret() }
    : {}),
  ...(process.env.SUPPORT_AI_API_KEY
    ? { SUPPORT_AI_API_KEY: bindings.secret() }
    : {}),
  ...(process.env.GEMINI_API_KEY
    ? { GEMINI_API_KEY: bindings.secret() }
    : {}),
  ...(process.env.GROQ_API_KEY
    ? { GROQ_API_KEY: bindings.secret() }
    : {}),
  ...(process.env.VAPID_PRIVATE_KEY
    ? { VAPID_PRIVATE_KEY: bindings.secret() }
    : {}),
  ...(process.env.META_WHATSAPP_ACCESS_TOKEN
    ? { META_WHATSAPP_ACCESS_TOKEN: bindings.secret() }
    : {}),
  ...(process.env.META_WHATSAPP_APP_SECRET
    ? { META_WHATSAPP_APP_SECRET: bindings.secret() }
    : {}),
  ...(process.env.META_WHATSAPP_VERIFY_TOKEN
    ? { META_WHATSAPP_VERIFY_TOKEN: bindings.secret() }
    : {}),
};

export default defineConfig({
  worker: defineWorker({
    ...responseStore,
    name: workerName,
    entrypoint: "./worker/index.ts",
    compatibilityDate: "2026-12-29",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: true,
    triggers: workerTriggers,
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
    env: {
      ...workerEnv,
      ...responseStore.env,
    },
    exports: {
      ...responseStore.exports,
    },
    observability: {
      enabled: true,
      redactQueryString: true,
      logs: {
        enabled: true,
        headSamplingRate: 0.1,
        invocationLogs: true,
        persist: true,
      },
      traces: {
        enabled: true,
        headSamplingRate: 0.05,
        persist: true,
      },
    },
  }),
});
