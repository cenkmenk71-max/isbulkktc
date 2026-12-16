import assert from "node:assert/strict";
import test from "node:test";
import { searchDirectoryTargets } from "../../src/features/companies/directory-target-search";

const target = (
  id: string,
  name: string,
  locationLabel = "",
  categories: string[] = [],
) => ({ id, name, locationLabel, categories });

test("ranks company-name prefix matches above word and substring matches", () => {
  const matches = [
    target("substring", "Market Ada"),
    target("prefix", "Ada Eğitim Kurumları"),
    target("word", "Girne Ada Koleji"),
  ];

  const result = searchDirectoryTargets(matches, "ada");

  assert.equal(result.total, 3);
  assert.equal(result.results[0].id, "prefix");
  assert.deepEqual(
    result.results.slice(1).map((item) => item.id).sort(),
    ["substring", "word"],
  );
});

test("limits a broad one-letter search to the best eight results", () => {
  const matches = Array.from({ length: 12 }, (_, index) =>
    target(`company-${index}`, `A Şirketi ${String(index + 1).padStart(2, "0")}`),
  );

  const result = searchDirectoryTargets(matches, "a");

  assert.equal(result.total, 12);
  assert.equal(result.results.length, 8);
  assert.deepEqual(
    result.results.map((item) => item.id),
    [
      "company-0",
      "company-1",
      "company-2",
      "company-3",
      "company-4",
      "company-5",
      "company-6",
      "company-7",
    ],
  );
});

test("matches Turkish diacritics and branch location tokens", () => {
  const matches = [
    target("branch", "Şişe Sanayi", "Girne · Hakkı Borataş Caddesi", ["Eğitim"]),
    target("other", "Şişe Sanayi", "Lefkoşa", ["Eğitim"]),
  ];

  const result = searchDirectoryTargets(matches, "sise girne");

  assert.deepEqual(result.results.map((item) => item.id), ["branch"]);
});

test("requires every query token and returns no rows for an empty query", () => {
  const matches = [
    target("one", "Ada Koleji", "Girne"),
    target("two", "Ada Market", "Mağusa"),
  ];

  assert.deepEqual(searchDirectoryTargets(matches, "ada olmayan"), {
    results: [],
    total: 0,
  });
  assert.deepEqual(searchDirectoryTargets(matches, "   "), {
    results: [],
    total: 0,
  });
});
