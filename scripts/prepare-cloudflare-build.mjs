import { readFile, writeFile } from "node:fs/promises";

function replaceExactly(source, pattern, replacement, label) {
  const matches = [...source.matchAll(pattern)];
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one ${label}; found ${matches.length}.`);
  }
  return source.replace(pattern, replacement);
}

const nextConfigPath = "next.config.ts";
const cloudflareConfigPath = "cloudflare.config.ts";

let nextConfig = await readFile(nextConfigPath, "utf8");
nextConfig = replaceExactly(
  nextConfig,
  /^[\t ]*output:\s*["']standalone["'],[\t ]*\r?\n/gm,
  "",
  'Next.js Node standalone output setting',
);
await writeFile(nextConfigPath, nextConfig);

let cloudflareConfig = await readFile(cloudflareConfigPath, "utf8");
const imageBinding = '      IMAGES: bindings.images(),';
const runtimeBindings = [
  imageBinding,
  '      NEXT_PUBLIC_SUPABASE_URL: bindings.text(process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""),',
  '      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: bindings.text(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? ""),',
  '      APP_URL: bindings.text(process.env.APP_URL ?? ""),',
  '      NEXT_PUBLIC_APP_URL: bindings.text(process.env.NEXT_PUBLIC_APP_URL ?? ""),',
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

const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
if (projectUrl && projectUrl !== "https://ihvbtzadkvchgafzaoqm.supabase.co") {
  throw new Error("Cloudflare QA builds must target the isolated isbulkktc QA Supabase project.");
}

console.log("Prepared isolated Cloudflare QA build configuration.");
console.log(`QA Supabase URL configured: ${Boolean(projectUrl)}`);
console.log("Runtime secret bindings intentionally excluded: service role, Resend, cron, and VAPID.");
console.log("Node standalone packaging excluded for the Workers target only.");
