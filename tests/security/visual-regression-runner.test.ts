import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const runner = readFileSync(
  new URL("../visual/run-visual.ts", import.meta.url),
  "utf8",
);
const shots = readFileSync(
  new URL("../visual/support/shots.ts", import.meta.url),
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

test("visual captures await web fonts and decoded images without host-specific Skia overrides", () => {
  assert.match(runner, /Promise\.all\(\[document\.fonts\.ready, \.\.\.ready\]\)/);
  assert.doesNotMatch(runner, /disable-skia-runtime-opts/);
  assert.doesNotMatch(runner, /active\.blur\(\)/);
});
test("tall visual shots align fractional crop origins without transforms", () => {
  assert.match(
    shots,
    /name: "packages-lead"[\s\S]*?captureViewport: \{ width: 1280, height: 1200 \}/,
  );
  assert.match(runner, /viewport: shot\.captureViewport \?\? viewport/);
  assert.match(runner, /window\.scrollTo\(\{ top, behavior: "instant" \}\)/);
  assert.match(runner, /element\.style\.position = "relative"/);
  assert.match(runner, /element\.style\.top = offset \+ "px"/);
  assert.doesNotMatch(runner, /element\.style\.translate/);
  assert.match(runner, /Math\.abs\(alignedGeometry\.top\) > 0\.01/);
  assert.match(runner, /alignedGeometry\.bottom > alignedGeometry\.viewportHeight/);
});


test("the job-detail visual baseline uses an explicit lossless WebP encoding", () => {
  assert.match(shots, /name: "job-detail-card"[\\s\\S]*?baselineFormat: "webp"/);
  assert.match(runner, /const baselineFormat = shot\\.baselineFormat \\?\\? "png"/);
  const imageDiff = readFileSync(
    new URL("../visual/support/image-diff.ts", import.meta.url),
    "utf8",
  );
  assert.match(
    imageDiff,
    /webp\\(\\{ lossless: true, quality: 100, effort: 6 \\}\\)/,
  );
  assert.match(shots, /defaultMaxDiffPixelRatio = 0\\.002/);
  assert.match(shots, /defaultChannelTolerance = 12/);
});
