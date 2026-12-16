/**
 * Small deterministic PDF fixture builder for PDF.js regression tests.
 * Text is restricted to printable ASCII to keep xref offsets byte-exact.
 */
export function createMinimalTextPdf(pageTexts: readonly string[]): Uint8Array {
  if (pageTexts.length === 0) {
    throw new Error("At least one PDF page is required.");
  }

  const escapePdfLiteral = (value: string): string => {
    if (!/^[\x20-\x7e]*$/.test(value)) {
      throw new Error("PDF fixture text must contain printable ASCII only.");
    }
    return value.replace(/[\\()]/g, (character) => `\\${character}`);
  };

  const fontObjectId = 3 + pageTexts.length * 2;
  const objects = new Map<number, string>();

  objects.set(1, "<< /Type /Catalog /Pages 2 0 R >>");
  const pageReferences = pageTexts
    .map((_, index) => `${3 + index * 2} 0 R`)
    .join(" ");
  objects.set(
    2,
    `<< /Type /Pages /Kids [${pageReferences}] /Count ${pageTexts.length} >>`,
  );

  pageTexts.forEach((text, index) => {
    const pageObjectId = 3 + index * 2;
    const contentObjectId = pageObjectId + 1;
    const stream = `BT /F1 14 Tf 72 720 Td (${escapePdfLiteral(text)}) Tj ET\n`;

    objects.set(
      pageObjectId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontObjectId} 0 R >> >> /Contents ${contentObjectId} 0 R >>`,
    );
    objects.set(
      contentObjectId,
      `<< /Length ${Buffer.byteLength(stream, "ascii")} >>\nstream\n${stream}endstream`,
    );
  });

  objects.set(
    fontObjectId,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  );

  let pdf = "%PDF-1.7\n";
  const offsets = new Array<number>(fontObjectId + 1).fill(0);

  for (let objectId = 1; objectId <= fontObjectId; objectId += 1) {
    const body = objects.get(objectId);
    if (!body) throw new Error(`Missing PDF fixture object ${objectId}.`);
    offsets[objectId] = Buffer.byteLength(pdf, "ascii");
    pdf += `${objectId} 0 obj\n${body}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, "ascii");
  pdf += `xref\n0 ${fontObjectId + 1}\n0000000000 65535 f \n`;
  for (let objectId = 1; objectId <= fontObjectId; objectId += 1) {
    pdf += `${String(offsets[objectId]).padStart(10, "0")} 00000 n \n`;
  }
  pdf +=
    `trailer\n<< /Size ${fontObjectId + 1} /Root 1 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`;

  return new TextEncoder().encode(pdf);
}
