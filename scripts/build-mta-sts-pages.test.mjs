import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import {
  buildMtaStsPagesFiles,
  MTA_STS_POLICY_PATH,
  writeMtaStsPagesArtifact,
} from "./build-mta-sts-pages.ts";

test("Pages artifact serves the same RFC 8461 policy as the application", () => {
  const files = buildMtaStsPagesFiles(["receive-euw1.forge.rmta.net"]);
  const policy = files[MTA_STS_POLICY_PATH];

  assert.ok(policy);
  assert.equal(
    policy,
    [
      "version: STSv1",
      "mode: testing",
      "mx: receive-euw1.forge.rmta.net",
      "max_age: 604800",
      "",
    ].join("\r\n"),
  );
  assert.ok(files[".nojekyll"] !== undefined);
  assert.match(files["index.html"], /noindex,nofollow/);
  assert.equal(files["robots.txt"], "User-agent: *\nDisallow: /\n");
});

test("Pages policy can list all configured MX hosts", () => {
  const policy = buildMtaStsPagesFiles([
    "receive-euw1.forge.rmta.net",
    "backup.example.net",
  ])[MTA_STS_POLICY_PATH];

  assert.match(
    policy,
    /^mx: receive-euw1\.forge\.rmta\.net backup\.example\.net$/m,
  );
});

test("Pages artifact writes the policy to the exact root-relative path", async () => {
  const parent = await mkdtemp(join(tmpdir(), "isbulk-mta-sts-"));
  const output = join(parent, "site");

  try {
    await writeMtaStsPagesArtifact(output);

    const policy = await readFile(join(output, MTA_STS_POLICY_PATH), "utf8");
    assert.equal(
      policy,
      [
        "version: STSv1",
        "mode: testing",
        "mx: receive-euw1.forge.rmta.net",
        "max_age: 604800",
        "",
      ].join("\r\n"),
    );
    assert.equal(await readFile(join(output, ".nojekyll"), "utf8"), "");
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
