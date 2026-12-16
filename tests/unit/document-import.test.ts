import assert from "node:assert/strict";
import test from "node:test";

import {
  DocumentImportError,
  extractTextDocument,
  formatPdfTextItems,
} from "@/features/documents/text-document-extractor";
import { parseResumeText } from "@/features/candidates/resume-parser";
import { createMinimalTextPdf } from "../helpers/minimal-text-pdf";

/**
 * The CV/document import path is the front door of the résumé feature: whatever
 * the visitor uploads is decoded here, then fed to the résumé parser. It had no
 * direct test — the unit layer covered the *parser* but not the *decoder*, and
 * the e2e layer only exercises a UTF-8 fixture. So a decoding regression would
 * ship silently and surface as "the parser read my CV wrong".
 *
 * These assertions pin the observable contract, not the implementation: which
 * inputs are rejected and with which code, and what bytes come back for the
 * encodings a real CV arrives in. `File` is a Node 20+ global, so the real
 * `extractTextDocument` runs end to end — nothing here is mocked.
 */

const textFile = (content: string | Uint8Array, name: string) =>
  new File([content as BlobPart], name);

async function expectCode(
  file: File,
  code: DocumentImportError["code"],
): Promise<void> {
  await assert.rejects(
    () => extractTextDocument(file),
    (error: unknown) =>
      error instanceof DocumentImportError && error.code === code,
    `expected DocumentImportError(${code})`,
  );
}

test("retains two-column PDF coordinates so the CV parser sees both skill columns", () => {
  const item = (str: string, x: number, y: number, width: number) => ({
    str,
    transform: [1, 0, 0, 10, x, y],
    width,
    dir: "ltr",
    hasEOL: true,
  });

  const text = formatPdfTextItems([
    item("Skills", 20, 700, 28),
    item("YAPAY ZEKA ARAÇLARI", 320, 700, 125),
    item("Metin üretimi ve içerik geliştirme", 320, 690, 160),
    item("Programlama ve Web Geliştirme", 20, 680, 150),
    item("ChatGPT-Claude-Gemini", 320, 680, 132),
    item("HTML", 20, 660, 23),
    item("JavaScript", 20, 640, 45),
    item("Görsel üretim ve tasarım", 320, 640, 120),
    item("PHP", 20, 620, 18),
    item("Midjourney-DALL-E", 320, 620, 105),
    item("Sensörler-Diyotlar", 20, 600, 92),
    item("Projeler", 320, 600, 45),
    item("•Teknik Beceriler:", 20, 580, 95),
    item("Sample project portfolio entry", 320, 580, 160),
    item("Algoritma ve Programlama Mantığı", 20, 560, 165),
  ]);

  assert.match(text, /Skills {2,}YAPAY ZEKA ARAÇLARI/);
  assert.match(text, /\n {16,}Metin üretimi ve içerik geliştirme/);

  const skills = parseResumeText(text).skills ?? [];
  for (const expected of [
    "HTML",
    "ChatGPT-Claude-Gemini",
    "JavaScript",
    "PHP",
    "Midjourney-DALL-E",
    "Algoritma ve Programlama Mantığı",
  ]) {
    assert.ok(
      skills.some((skill) => skill.startsWith(expected)),
      "missing formatted PDF skill: " + expected,
    );
  }
  assert.equal(
    skills.some((skill) => /Projeler|Sample project portfolio entry/i.test(skill)),
    false,
    "right-column project content must not leak into the skills array",
  );
});

test("uses source order for PDF text that mixes RTL and LTR directions", () => {
  const mixedDirection = formatPdfTextItems([
    {
      str: "עברית",
      transform: [1, 0, 0, 10, 300, 700],
      width: 30,
      dir: "rtl",
      hasEOL: false,
    },
    {
      str: "English",
      transform: [1, 0, 0, 10, 20, 700],
      width: 40,
      dir: "ltr",
      hasEOL: true,
    },
  ]);

  assert.equal(mixedDirection, "עברית English");
});

test("extracts searchable text from every page with the server-side PDF.js worker", async () => {
  const pdfBytes = createMinimalTextPdf([
    "Regression Page One - Candidate Profile",
    "Regression Page Two - Skills and Experience",
    "Regression Page Three - Education and Languages",
  ]);
  const pdfBuffer = new ArrayBuffer(pdfBytes.byteLength);
  new Uint8Array(pdfBuffer).set(pdfBytes);
  const file = new File(
    [pdfBuffer],
    "multi-page-regression.pdf",
    { type: "application/pdf" },
  );
  const warnings: unknown[][] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args);
  };

  try {
    const extracted = await extractTextDocument(file);
    for (const expected of [
      "Regression Page One - Candidate Profile",
      "Regression Page Two - Skills and Experience",
      "Regression Page Three - Education and Languages",
    ]) {
      assert.ok(extracted.includes(expected), `missing PDF text: ${expected}`);
    }

    assert.equal(
      warnings.some(
        (args) =>
          args[0] === "[document-text-extractor] PDF.js text extraction failed",
      ),
      false,
      "the test must exercise PDF.js rather than silently passing through the stream fallback",
    );
  } finally {
    console.warn = originalWarn;
  }
});

test("a legacy .doc (OLE) file is rejected with legacyDoc code", async () => {
  const oleHeader = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  await expectCode(textFile(oleHeader, "cv.doc"), "legacyDoc");
});

test("a file with no extension is rejected", async () => {
  await expectCode(textFile("plain", "cv"), "unsupported");
});

test("an empty text file is rejected as empty", async () => {
  await expectCode(textFile("", "cv.txt"), "empty");
});

test("a whitespace-only text file is rejected as empty", async () => {
  await expectCode(textFile("   \n\t  ", "cv.txt"), "empty");
});

test("a file over the 5 MB ceiling is rejected before any decoding", async () => {
  const oversized = new Uint8Array(5 * 1024 * 1024 + 1);
  await expectCode(new File([oversized], "cv.txt"), "tooLarge");
});

test("a text file over the 80k-character ceiling is rejected", async () => {
  await expectCode(textFile("a".repeat(80_001), "cv.txt"), "tooLarge");
});

test("the extension check is case-insensitive", async () => {
  assert.equal(await extractTextDocument(textFile("hello", "CV.TXT")), "hello");
  assert.equal(await extractTextDocument(textFile("# hi", "CV.MD")), "# hi");
});

test("a UTF-8 BOM is stripped and NUL bytes are removed", async () => {
  const withBom = new Uint8Array([0xef, 0xbb, 0xbf, 0x41, 0x00, 0x42]);
  assert.equal(await extractTextDocument(textFile(withBom, "cv.txt")), "AB");
});

test("a UTF-16 little-endian file (BOM) decodes to its characters", async () => {
  // FF FE + "AB" in UTF-16LE
  const le = new Uint8Array([0xff, 0xfe, 0x41, 0x00, 0x42, 0x00]);
  assert.equal(await extractTextDocument(textFile(le, "cv.txt")), "AB");
});

test("a UTF-16 big-endian file (BOM) decodes to its characters", async () => {
  // FE FF + "AB" in UTF-16BE. `extractPlainText` reads the BOM and picks the
  // label: the WHATWG `utf-16` label is little-endian only, so a big-endian file
  // needs `utf-16be`. Before #321 the code always used "utf-16", turning this
  // input into "\uFFFE\u4100" mojibake.
  const be = new Uint8Array([0xfe, 0xff, 0x00, 0x41, 0x00, 0x42]);
  assert.equal(await extractTextDocument(textFile(be, "cv.txt")), "AB");
});

test("a .pdf without a %PDF- header is unreadable, not empty", async () => {
  await expectCode(textFile("this is not a pdf", "cv.pdf"), "unreadable");
});

test("a .docx without the ZIP signature is unreadable", async () => {
  await expectCode(textFile("this is not a docx", "cv.docx"), "unreadable");
});

test("a simple RTF file with ASCII text extracts correctly", async () => {
  const rtf = "{\\rtf1\\ansi Hello world}";
  const text = await extractTextDocument(textFile(rtf, "cv.rtf"));
  assert.ok(text.includes("Hello world"));
});

test("an ODT file with paragraph text extracts correctly", async () => {
  const { zipSync } = await import("fflate");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text><text:p>Test paragraph</text:p><text:h text:outline-level="1">Heading</text:h></office:text></office:body></office:document-content>`;
  const zip = zipSync({ "content.xml": new TextEncoder().encode(xml) });
  const text = await extractTextDocument(textFile(zip, "cv.odt"));
  assert.ok(text.includes("Test paragraph"));
  assert.ok(text.includes("Heading"));
});
