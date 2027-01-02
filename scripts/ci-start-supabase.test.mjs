import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(new URL("./ci-start-supabase.sh", import.meta.url));
const skipShellTest = process.platform === "win32";

async function createHarness(failuresBeforeSuccess) {
  const root = await mkdtemp(path.join(os.tmpdir(), "isbulkktc-supabase-start-"));
  const bin = path.join(root, "bin");
  await mkdir(bin);

  const callsPath = path.join(root, "bun-calls.log");
  const cleanupPath = path.join(root, "cleanup.log");
  const sleepsPath = path.join(root, "sleeps.log");

  const stubs = {
    bun: `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$FAKE_BUN_CALLS"
attempt="$(wc -l < "$FAKE_BUN_CALLS")"
if (( attempt <= ${failuresBeforeSuccess} )); then
  echo "simulated registry throttling" >&2
  exit 1
fi
`,
    docker: `#!/usr/bin/env bash
printf 'docker %s\\n' "$*" >> "$FAKE_CLEANUP_LOG"
`,
    sudo: `#!/usr/bin/env bash
printf 'sudo %s\\n' "$*" >> "$FAKE_CLEANUP_LOG"
`,
    sleep: `#!/usr/bin/env bash
printf '%s\\n' "$1" >> "$FAKE_SLEEP_LOG"
`,
  };

  for (const [name, content] of Object.entries(stubs)) {
    const file = path.join(bin, name);
    await writeFile(file, content, { mode: 0o755 });
    await chmod(file, 0o755);
  }

  const env = {
    ...process.env,
    PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
    FAKE_BUN_CALLS: callsPath,
    FAKE_CLEANUP_LOG: cleanupPath,
    FAKE_SLEEP_LOG: sleepsPath,
  };

  return {
    root,
    env,
    run: () => spawnSync("bash", [scriptPath, "-x", "studio,imgproxy"], {
      encoding: "utf8",
      env,
      timeout: 15_000,
    }),
    callsPath,
    cleanupPath,
    sleepsPath,
  };
}

test(
  "Supabase startup retries transient failures with bounded backoff and clears the full reserved port block",
  { skip: skipShellTest },
  async () => {
    const h = await createHarness(2);
    try {
      const result = h.run();
      assert.equal(result.status, 0, result.stderr);
      const calls = (await readFile(h.callsPath, "utf8")).trim().split(/\\r?\\n/);
      assert.equal(calls.length, 3, "startup should be attempted three times");
      assert.ok(calls.every(call => call === "run db:start -- -x studio,imgproxy"));

      assert.deepEqual(
        (await readFile(h.sleepsPath, "utf8")).trim().split(/\\r?\\n/),
        ["15", "30"],
      );
      const cleanup = await readFile(h.cleanupPath, "utf8");
      assert.equal((cleanup.match(/sudo fuser -k/g) ?? []).length, 2);
      assert.ok(cleanup.includes("sudo fuser -k 54320/tcp 54321/tcp 54322/tcp 54323/tcp 54324/tcp 54325/tcp 54326/tcp 54327/tcp"));
    } finally {
      await rm(h.root, { recursive: true, force: true });
    }
  },
);

test(
  "Supabase startup fails after the configured retry limit without looping forever",
  { skip: skipShellTest },
  async () => {
    const h = await createHarness(99);
    try {
      const result = h.run();
      assert.equal(result.status, 1);
      assert.match(result.stderr, /did not start after 3 attempts/);
      const calls = (await readFile(h.callsPath, "utf8")).trim().split(/\\r?\\n/);
      assert.equal(calls.length, 3);
      assert.deepEqual(
        (await readFile(h.sleepsPath, "utf8")).trim().split(/\\r?\\n/),
        ["15", "30"],
      );
    } finally {
      await rm(h.root, { recursive: true, force: true });
    }
  },
);
