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

test("fixed consent controls are hidden instead of mask-painted over tall crops", () => {
  const maskStart = runner.indexOf("const maskSelectors");
  const maskEnd = runner.indexOf("const masks", maskStart);
  const masks = runner.slice(maskStart, maskEnd);

  assert.ok(maskStart >= 0 && maskEnd > maskStart, "visual mask configuration is present");
  assert.doesNotMatch(masks, /consent-settings-trigger/);
  assert.match(
    runner,
    /style: "\.support-widget, \.consent-settings-trigger \{ visibility: hidden !important; \}"/,
  );
});

test("visual and E2E screenshots use the exact branded Chrome build pinned for CI baselines", () => {
  assert.match(workflow, /chrome_version="158\.0\.8127\.36"/);
  assert.match(
    workflow,
    /dl\.google\.com\/linux\/chrome\/deb\/pool\/main\/g\/google-chrome-stable\/google-chrome-stable_\$\{chrome_version\}-1_amd64\.deb/,
  );
  assert.match(workflow, /test "\$chrome_version_output" = "Google Chrome \$chrome_version"/);
});

test("visual captures await web fonts and avoid host-specific Skia CPU paths", () => {
  assert.ok(runner.includes("await document.fonts.ready;"));
  assert.ok(runner.includes('"--disable-skia-runtime-opts"'));
});
