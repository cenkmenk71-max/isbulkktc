import assert from "node:assert/strict";
import test from "node:test";
import {
  talentPoolEntryImportBatchSchema,
  talentPoolEntryImportSchema,
} from "../../src/features/talent-pool/schemas";

const validEntry = {
  full_name: "Ayşe Demir",
  email: "AYSE.DEMIR@example.com",
  phone: "+90 539 111 22 33",
  headline: "Yazılım Mühendisi",
  location: "Lefkoşa",
  summary: "React ve TypeScript deneyimi.",
  skills: ["React", "TypeScript"],
  experience: [],
  education: [],
  languages: [],
  certifications: [],
  links: [],
  source: "bulk_import",
  is_searchable: true,
};

test("talent-pool import normalizes email and fills database defaults", () => {
  const result = talentPoolEntryImportSchema.safeParse(validEntry);
  assert.equal(result.success, true);
  if (!result.success) return;

  assert.equal(result.data.email, "ayse.demir@example.com");
  assert.deepEqual(result.data.experience, []);
  assert.deepEqual(result.data.education, []);
  assert.equal(result.data.is_searchable, true);
});

test("talent-pool imports default to private when no consent was provided", () => {
  const { is_searchable: _visibility, ...withoutVisibility } = validEntry;
  const result = talentPoolEntryImportSchema.safeParse(withoutVisibility);
  assert.equal(result.success, true);
  if (!result.success) return;
  assert.equal(result.data.is_searchable, false);
});

test("talent-pool import rejects records missing required database columns", () => {
  const { email: _email, ...withoutEmail } = validEntry;
  const { full_name: _name, ...withoutName } = validEntry;

  assert.equal(talentPoolEntryImportSchema.safeParse(withoutEmail).success, false);
  assert.equal(talentPoolEntryImportSchema.safeParse(withoutName).success, false);
});

test("talent-pool import rejects unsupported districts and source values", () => {
  assert.equal(
    talentPoolEntryImportSchema.safeParse({ ...validEntry, location: "İstanbul" }).success,
    false,
  );
  assert.equal(
    talentPoolEntryImportSchema.safeParse({ ...validEntry, source: "ai_import" }).success,
    false,
  );
});

test("talent-pool batches reject duplicate normalized email addresses", () => {
  const result = talentPoolEntryImportBatchSchema.safeParse([
    validEntry,
    { ...validEntry, email: "ayse.demir@example.com" },
  ]);
  assert.equal(result.success, false);
});

test("talent-pool batches enforce the bounded import size", () => {
  const result = talentPoolEntryImportBatchSchema.safeParse(
    Array.from({ length: 101 }, (_, index) => ({
      ...validEntry,
      email: `candidate-${index}@example.com`,
    })),
  );
  assert.equal(result.success, false);
});
