import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const runner = readFileSync(
  new URL("../visual/run-visual.ts", import.meta.url),
  "utf8",
);
const workflow = readFileSync(
  new URL("../../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);

test("visual captures keep the approved consent and support overlays out of crops", () => {
  assert.match(runner, /const maskSelectors = \[[\s\S]*?\.consent-settings-trigger/);
  assert.match(runner, /\.support-widget__launcher/);
  assert.match(runner, /style: maskSelectors[\s\S]*?visibility: hidden !important/);
  assert.doesNotMatch(runner, /maskColor:/);
});

test("CI pins the exact branded Chrome build used to verify the committed baselines", () => {
  assert.match(workflow, /chrome_version="159\.0\.8154\.58"/);
  assert.match(
    workflow,
    /dl\.google\.com\/linux\/chrome\/deb\/pool\/main\/g\/google-chrome-stable\/google-chrome-stable_\$\{chrome_version\}-1_amd64\.deb/,
  );
  assert.match(workflow, /test "\$chrome_version_output" = "Google Chrome \$chrome_version"/);
});

test("visual captures wait for web fonts and image decoding before taking screenshots", () => {
  assert.match(runner, /Promise\.all\(\[document\.fonts\.ready, \.\.\.ready\]\)/);
  assert.doesNotMatch(runner, /disable-skia-runtime-opts/);
});
