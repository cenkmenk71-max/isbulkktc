import assert from "node:assert/strict";
import test from "node:test";

import { buildCvParserWarnings } from "../../src/server/ai/cv-parser-diagnostics";

const emptyCounts = {
  phone: 0,
  headline: 0,
  location: 0,
  skills: 0,
  experience: 0,
  education: 0,
  languages: 0,
  certifications: 0,
  summary: 0,
  links: 0,
};

test("reports missing searchable text even when AI providers have no warnings", () => {
  const warnings = buildCvParserWarnings([], "", emptyCounts);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? "", /No searchable PDF text was extracted/);
});

test("reports the existing 40-skill limit without changing profile storage bounds", () => {
  const warnings = buildCvParserWarnings([], "searchable CV text", {
    ...emptyCounts,
    skills: 40,
  });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? "", /40-skill profile limit/);
});

test("preserves provider warnings and deduplicates identical diagnostics", () => {
  const providerWarning = "Gemini failed: network_error";
  const warnings = buildCvParserWarnings(
    [providerWarning, providerWarning],
    "",
    { ...emptyCounts, skills: 40 },
  );
  assert.equal(warnings.filter((warning) => warning === providerWarning).length, 1);
  assert.equal(warnings.length, 3);
});

test("does not mark complete searchable CVs with fewer than 40 skills as truncated", () => {
  const warnings = buildCvParserWarnings(
    [],
    "A searchable CV with visible skills",
    { ...emptyCounts, skills: 39 },
  );
  assert.deepEqual(warnings, []);
});
