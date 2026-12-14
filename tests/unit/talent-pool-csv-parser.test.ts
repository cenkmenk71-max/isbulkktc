import test from "node:test";
import assert from "node:assert/strict";
import { parseTalentPoolCsv } from "../../src/features/talent-pool/csv-parser";

test("parses quoted commas and semicolon-separated skills without shifting columns", () => {
  const result = parseTalentPoolCsv([
    "full_name,email,phone,headline,location,skills,summary",
    '"Ayşe Demir","ayse@example.com","+90 539 111 22 33","Yazılım Mühendisi","Lefkoşa","React; TypeScript; Node.js","Fintech, e-ticaret ve raporlama deneyimi"',
  ].join("\n"));

  assert.equal(result.length, 1);
  assert.equal(result[0].full_name, "Ayşe Demir");
  assert.equal(result[0].headline, "Yazılım Mühendisi");
  assert.deepEqual(result[0].skills, ["React", "TypeScript", "Node.js"]);
  assert.equal(result[0].summary, "Fintech, e-ticaret ve raporlama deneyimi");
});

test("supports Turkish headers and multi-line quoted summaries", () => {
  const result = parseTalentPoolCsv([
    '"Ad Soyad";"E-posta";"Telefon";"Başlık";"İlçe";"Beceriler";"Özet"',
    '"Mehmet Kaya";"mehmet@example.com";"+90 555 000 00 00";"Muhasebe Uzmanı";"Girne";"Logo; Excel";"Kapanış raporları',
    've bordro süreçleri"',
  ].join("\n"));

  assert.equal(result.length, 1);
  assert.equal(result[0].full_name, "Mehmet Kaya");
  assert.equal(result[0].location, "Girne");
  assert.equal(result[0].summary, "Kapanış raporları ve bordro süreçleri");
});

test("supports headerless pipe-delimited rows and deduplicates normalized emails", () => {
  const result = parseTalentPoolCsv([
    "Ali Veli|ALI@example.com|+90 555|Teknisyen|Mağusa|Bakım; PLC|İlk kayıt",
    "Ali Veli|ali@example.com|+90 555|Teknisyen|Mağusa|Bakım; PLC|Tekrar kayıt",
  ].join("\n"));

  assert.equal(result.length, 1);
  assert.equal(result[0].email, "ali@example.com");
  assert.equal(result[0].summary, "İlk kayıt");
});

test("supports a free-form name and email line and ignores invalid records", () => {
  const result = parseTalentPoolCsv([
    "Elif Yılmaz <elif@example.com>",
    "Geçersiz satır, e-posta yok",
    " ,not-an-email,,",
  ].join("\n"));

  assert.deepEqual(result, [{
    full_name: "Elif Yılmaz",
    email: "elif@example.com",
    skills: [],
  }]);
});

test("does not split commas inside quoted field values", () => {
  const result = parseTalentPoolCsv([
    "full_name,email,phone,headline,location,skills,summary",
    '"Jane Doe","jane@example.com",,"Product Manager","Lefke","Roadmaps, analytics","Owned product strategy, delivery and hiring"',
  ].join("\n"));

  assert.equal(result.length, 1);
  assert.deepEqual(result[0].skills, ["Roadmaps", "analytics"]);
  assert.equal(result[0].summary, "Owned product strategy, delivery and hiring");
});
