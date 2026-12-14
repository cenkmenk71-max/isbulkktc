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

test("fixed overlays stay out of captures and provider-owned Turnstile UI uses screenshot masks", () => {
  assert.match(
    runner,
    /style: "\.consent-settings-trigger, \.support-widget__launcher \{ visibility: hidden !important; \}"/,
  );
  assert.match(runner, /const masks = maskSelectors\.map\(\(selector\) => page\.locator\(selector\)\)/);
  assert.match(runner, /mask:\s*masks/);
  assert.match(runner, /maskColor:\s*"#fbf8f3"/);
  assert.doesNotMatch(runner, /route\.abort\(["']blockedbyclient["']\)/);
});

test("CI pins the branded Chrome Stable build used to verify committed baselines", () => {
  assert.match(workflow, /chrome_version="159\.0\.8154\.58"/);
  assert.match(
    workflow,
    /dl\.google\.com\/linux\/chrome\/deb\/pool\/main\/g\/google-chrome-stable\/google-chrome-stable_\$\{chrome_version\}-1_amd64\.deb/,
  );
  assert.match(workflow, /test "\$chrome_version_output" = "Google Chrome \$chrome_version"/);
});

test("visual captures pin font hinting and text rasterization across hosted CPUs", () => {
  assert.match(runner, /await document\.fonts\.ready;/);
  assert.match(runner, /requestAnimationFrame\(\(\) => resolve\(\)\)/);
  assert.match(runner, /"--disable-skia-runtime-opts"/);
  assert.match(runner, /"--font-render-hinting=none"/);
  assert.match(runner, /"--disable-lcd-text"/);
  assert.doesNotMatch(runner, /active\.blur\(\)/);
});
