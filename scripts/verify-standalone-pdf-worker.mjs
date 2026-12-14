import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

function buildTextPdf(pageTexts) {
  const escapeLiteral = (value) => {
    assert.match(value, /^[\x20-\x7e]*$/, "fixture text must be printable ASCII");
    return value.replace(/[\\()]/g, (character) => `\\${character}`);
  };

  assert.ok(pageTexts.length > 0, "at least one page is required");
  const fontId = 3 + pageTexts.length * 2;
  const objects = new Map([
    [1, "<< /Type /Catalog /Pages 2 0 R >>"],
    [
      2,
      `<< /Type /Pages /Kids [${pageTexts.map((_, i) => `${3 + i * 2} 0 R`).join(" ")}] /Count ${pageTexts.length} >>`,
    ],
  ]);

  pageTexts.forEach((text, index) => {
    const pageId = 3 + index * 2;
    const streamId = pageId + 1;
    const stream = `BT /F1 14 Tf 72 720 Td (${escapeLiteral(text)}) Tj ET\n`;
    objects.set(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${streamId} 0 R >>`,
    );
    objects.set(
      streamId,
      `<< /Length ${Buffer.byteLength(stream, "ascii")} >>\nstream\n${stream}endstream`,
    );
  });

  objects.set(
    fontId,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  );

  let pdf = "%PDF-1.7\n";
  const offsets = Array(fontId + 1).fill(0);
  for (let id = 1; id <= fontId; id += 1) {
    const object = objects.get(id);
    assert.ok(object, `missing PDF fixture object ${id}`);
    offsets[id] = Buffer.byteLength(pdf, "ascii");
    pdf += `${id} 0 obj\n${object}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, "ascii");
  pdf += `xref\n0 ${fontId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= fontId; id += 1) {
    pdf += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  pdf +=
    `trailer\n<< /Size ${fontId + 1} /Root 1 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, "ascii"));
}

const legacyBuildDirectory = resolve(
  process.cwd(),
  ".next",
  "standalone",
  "node_modules",
  "pdfjs-dist",
  "legacy",
  "build",
);
const apiPath = resolve(legacyBuildDirectory, "pdf.mjs");
const workerPath = resolve(legacyBuildDirectory, "pdf.worker.mjs");

await access(apiPath);
await access(workerPath);

const pdfjs = await import(pathToFileURL(apiPath).href);
const expectedPages = [
  "Standalone PDF Worker Page One",
  "Standalone PDF Worker Page Two",
  "Standalone PDF Worker Page Three",
];
const loadingTask = pdfjs.getDocument({
  data: buildTextPdf(expectedPages),
  enableXfa: false,
  stopAtErrors: false,
  useSystemFonts: true,
  disableFontFace: true,
});

try {
  const document = await loadingTask.promise;
  assert.equal(document.numPages, expectedPages.length);

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    try {
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) => (typeof item.str === "string" ? item.str : ""))
        .join(" ");
      assert.ok(
        pageText.includes(expectedPages[pageNumber - 1]),
        `PDF.js worker did not extract page ${pageNumber} text: ${pageText}`,
      );
    } finally {
      page.cleanup();
    }
  }
} finally {
  await loadingTask.destroy();
}

process.stdout.write(
  `PDF.js standalone worker verified: ${expectedPages.length} pages extracted.\n`,
);
