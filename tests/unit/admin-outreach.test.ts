import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  new URL("../../supabase/migrations/20261212120000_v4_outreach_prospect_crm.sql", import.meta.url),
  "utf8",
);
const docs = readFileSync(
  new URL("../../docs/runbooks/outreach-prospect-crm.md", import.meta.url),
  "utf8",
);

const sourceHash = "475a11add78ae1466c0c6e4cfb53a629468446a38903e827abfd925058bb1f8f";

test("import records the exact SHA-256 of the user-provided PDF", () => {
  assert.ok(migration.includes(sourceHash));
  assert.ok(docs.includes(sourceHash));
});

test("PDF phone and email values are preserved verbatim", () => {
  for (const value of [
    "0548 895 30 33",
    "0555 027 31 31",
    "+90 548 877 4141",
    "info@kti-koop.com",
    "0533 887 00 99",
  ]) {
    assert.ok(migration.includes(value), "missing source value: " + value);
  }
});

test("missing MADO and Taşkın Homes contacts are not filled with researched values", () => {
  assert.match(migration, /MADO Lefkoşa Dereboyu.*Telefon\/e-posta görünmüyor/s);
  assert.match(migration, /Taşkın Homes.*İletişim bilgileri doğrulanmalı/s);
  assert.ok(!/0533 852 62 36/.test(migration));
  assert.ok(!/0533 885 65 45/.test(migration));
});

test("Münhal's phone is assigned to the intermediary, never to the anonymous employer", () => {
  assert.match(migration, /'anonymous-lefkosa-dereboyu-womenswear', 8, 'phone', 'intermediary', 'Münhal Kıbrıs'/);
  assert.match(migration, /'0533 887 00 99', '05338870099'/);
});

test("all imported contacts start without marketing permission", () => {
  assert.match(migration, /'not_established'/);
  assert.match(migration, /PDF’deki iletişim bilgisi işe alım\/başvuru bağlamındadır; pazarlama izni kanıtı değildir/);
  assert.ok(!/insert into public\.sales_leads/i.test(migration));
});

test("all nine PDF pages remain traceable, including the repeated Narin pages", () => {
  for (const page of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    assert.match(migration, new RegExp("'[a-z0-9-]+', " + page + ","));
  }
});

test("the KTI-KOOP deadline is stored as local source text without inventing a timezone", () => {
  assert.match(migration, /'22 Aralık 2026, 17:00'/);
  assert.match(docs, /does not state a timezone/i);
});
