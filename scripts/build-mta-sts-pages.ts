import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { buildMtaStsPolicy } from "../src/server/email/mta-sts-policy";

export const MTA_STS_POLICY_PATH = ".well-known/mta-sts.txt";

const DEFAULT_MX_HOST = "receive-euw1.forge.rmta.net";

/**
 * Build the complete GitHub Pages artifact as an in-memory file map.
 * The application route and Pages host share buildMtaStsPolicy so the policy
 * cannot silently diverge between the main app and the DNS-only mail host.
 */
export function buildMtaStsPagesFiles(
  mxHosts: string[] = [DEFAULT_MX_HOST],
): Record<string, string> {
  return {
    ".nojekyll": "",
    "index.html":
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Mail policy endpoint</title></head><body>Machine-readable mail transport policy.</body></html>\n',
    "robots.txt": "User-agent: *\nDisallow: /\n",
    [MTA_STS_POLICY_PATH]: buildMtaStsPolicy(mxHosts),
  };
}

export async function writeMtaStsPagesArtifact(
  outputDir = resolve(".mta-sts-pages"),
): Promise<void> {
  const files = buildMtaStsPagesFiles();
  await rm(outputDir, { recursive: true, force: true });

  for (const [relativePath, content] of Object.entries(files)) {
    const target = join(outputDir, relativePath);
    await mkdir(resolve(target, ".."), { recursive: true });
    await writeFile(target, content, "utf8");
  }
}

const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  await writeMtaStsPagesArtifact();
  process.stdout.write("Built the MTA-STS static Pages artifact.\n");
}
