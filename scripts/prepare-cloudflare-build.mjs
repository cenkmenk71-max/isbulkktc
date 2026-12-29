import { readFile, writeFile } from "node:fs/promises";

function replaceExactly(source, pattern, replacement, label) {
  const matches = [...source.matchAll(pattern)];
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one ${label}; found ${matches.length}.`);
  }
  return source.replace(pattern, replacement);
}

const expectedProjectUrl = "https://ihvbtzadkvchgafzaoqm.supabase.co";
const expectedAppUrl = "https://isbulkktc-qa.muhammedali-kahraman.workers.dev";

const requiredValues = {
  NEXT_PUBLIC_SUPABASE_URL: expectedProjectUrl,
  NEXT_PUBLIC_APP_URL: expectedAppUrl,
  APP_URL: expectedAppUrl,
  CLOUDFLARE_ACCOUNT_ID: "3c5da834cbce438ed52c44ae6aade4cf",
};

for (const [key, expected] of Object.entries(requiredValues)) {
  if (process.env[key] !== expected) {
    throw new Error(`${key} must target the isolated İşBul QA environment.`);
  }
}

const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
if (!publishableKey.startsWith("sb_publishable_")) {
  throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be the QA publishable key.");
}

const forbiddenRuntimeSecrets = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "RESEND_API_KEY",
  "RESEND_WEBHOOK_SECRET",
  "ENGAGEMENT_CRON_SECRET",
  "MARKETING_CRON_SECRET",
  "PUSH_CRON_SECRET",
  "VAPID_PRIVATE_KEY",
];
for (const key of forbiddenRuntimeSecrets) {
  if (process.env[key]) {
    throw new Error(`${key} must not be provided to the Cloudflare QA build.`);
  }
}

const nextConfigPath = "next.config.ts";
const cloudflareConfigPath = "cloudflare.config.ts";

let nextConfig = await readFile(nextConfigPath, "utf8");
nextConfig = replaceExactly(
  nextConfig,
  /^[\t ]*output:\s*["']standalone["'],[\t ]*\r?\n/gm,
  "",
  "Next.js Node standalone output setting",
);
await writeFile(nextConfigPath, nextConfig);

let cloudflareConfig = await readFile(cloudflareConfigPath, "utf8");
const runtimeBindings = [
  "      IMAGES: bindings.images(),",
  '      NEXT_PUBLIC_SUPABASE_URL: bindings.text(process.env.NEXT_PUBLIC_SUPABASE_URL),',
  '      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: bindings.text(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),',
  '      APP_URL: bindings.text(process.env.APP_URL),',
  '      NEXT_PUBLIC_APP_URL: bindings.text(process.env.NEXT_PUBLIC_APP_URL),',
].join("\n");

cloudflareConfig = replaceExactly(
  cloudflareConfig,
  /^      IMAGES: bindings\.images\(\),$/gm,
  runtimeBindings,
  "generated Images binding",
);

cloudflareConfig = replaceExactly(
  cloudflareConfig,
  /^(\s*compatibilityDate:\s*"[^"]+",\s*\r?\n)/gm,
  '$1    compatibilityFlags: ["nodejs_compat"],\n',
  "generated Worker compatibility date",
);

await writeFile(cloudflareConfigPath, cloudflareConfig);

console.log("Prepared isolated Cloudflare QA build configuration.");
console.log("Verified QA Supabase origin and QA workers.dev application origin.");
console.log("Bound only public Supabase configuration at runtime.");
console.log("Verified production-only credentials are absent from this QA build.");
console.log("Excluded Node standalone packaging for the Workers target only.");
