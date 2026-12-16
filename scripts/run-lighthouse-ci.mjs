import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { shouldRetryLighthouseFailure } from "./lighthouse-retry-policy.mjs";

const MAX_ATTEMPTS = 3;

function runLighthouseAttempt() {
  return new Promise((resolveAttempt, rejectAttempt) => {
    const child = spawn("bunx", ["@lhci/cli@0.16.1", "autorun"], {
      stdio: ["inherit", "pipe", "pipe"],
      env: process.env,
    });
    let output = "";

    child.stdout.on("data", (chunk) => {
      const value = chunk.toString();
      output += value;
      process.stdout.write(value);
    });
    child.stderr.on("data", (chunk) => {
      const value = chunk.toString();
      output += value;
      process.stderr.write(value);
    });

    child.once("error", rejectAttempt);
    child.once("close", (code, signal) => {
      resolveAttempt({
        exitCode: code ?? 1,
        output,
        signal: signal ?? null,
      });
    });
  });
}

let finalExitCode = 1;

for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
  let result;

  try {
    result = await runLighthouseAttempt();
  } catch (error) {
    console.error("Lighthouse CI could not be started.", {
      error: error instanceof Error ? error.message : "unknown_error",
    });
    finalExitCode = 1;
    break;
  }

  finalExitCode = result.exitCode;
  if (finalExitCode === 0) break;

  const canRetry = shouldRetryLighthouseFailure(
    result.exitCode,
    result.output,
    result.signal,
  );
  if (!canRetry || attempt === MAX_ATTEMPTS) {
    if (canRetry) {
      console.error(
        `Lighthouse trace capture failed with NO_NAVSTART after ${MAX_ATTEMPTS} attempts.`,
      );
    }
    break;
  }

  console.warn(
    `Lighthouse trace capture returned NO_NAVSTART; retrying attempt ${attempt + 1}/${MAX_ATTEMPTS}.`,
  );

  // LHCI writes reports as it collects. Remove only this generated report
  // directory before retrying so a failed trace cannot be mistaken for a
  // successful report from the next attempt.
  rmSync(resolve(".lighthouseci"), { recursive: true, force: true });
  await sleep(attempt * 5_000);
}

process.exitCode = finalExitCode;
