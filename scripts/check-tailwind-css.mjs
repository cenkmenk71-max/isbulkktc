import { readFile } from "node:fs/promises";
import postcss from "postcss";
import tailwindcss from "@tailwindcss/postcss";

const css = await readFile("src/styles/global.css", "utf8");

try {
  const result = await postcss([tailwindcss()]).process(css, {
    from: "src/styles/global.css",
  });
  console.log(`Tailwind CSS pipeline parsed successfully (${result.css.length} bytes).`);
} catch (error) {
  const cause = error?.cause;
  const reason = String(cause?.reason ?? error?.reason ?? error?.message ?? "");
  const location = reason.match(/:(\d+):(\d+):\s*Missed semicolon/);
  const generated =
    cause?.source ??
    cause?.input?.css ??
    error?.source ??
    error?.input?.css ??
    "";
  const lineNumber = Number(location?.[1] ?? cause?.line ?? error?.line ?? 1);
  const column = Number(location?.[2] ?? cause?.column ?? error?.column ?? 1);
  const sourceText = String(generated);
  const lines = sourceText.split(/\r?\n/);
  const line = lines[lineNumber - 1] ?? "";
  const offset = lines.slice(0, lineNumber - 1).reduce((total, item) => total + item.length + 1, 0) + column - 1;
  const start = Math.max(0, offset - 240);
  const end = Math.min(sourceText.length, offset + 240);

  let rawCssParses = false;
  try {
    postcss.parse(css, { from: "src/styles/global.css" });
    rawCssParses = true;
  } catch (rawError) {
    console.error("Raw source CSS also fails PostCSS parsing:", rawError?.message);
  }

  let withoutAnimateImportParses = false;
  try {
    const withoutAnimateImport = css.replace(/^@import ["']tw-animate-css["'];\\s*$/m, "");
    await postcss([tailwindcss()]).process(withoutAnimateImport, {
      from: "src/styles/global.css",
    });
    withoutAnimateImportParses = true;
  } catch (isolationError) {
    console.error("Tailwind still fails with tw-animate-css import removed:", isolationError?.message);
  }

  console.error("Tailwind CSS parse diagnostic:");
  console.error({
    rawCssParses,
    withoutAnimateImportParses,
    inputKeys: Object.keys(error?.input ?? {}),
    inputFile: error?.input?.file,
    inputLine: error?.input?.line,
    inputColumn: error?.input?.column,
    inputOffset: error?.input?.offset,
    inputSourceLength: error?.input?.source?.length ?? -1,
    inputSourceContext: typeof error?.input?.source === "string"
      ? error.input.source.slice(Math.max(0, (error.input.offset ?? 0) - 240), (error.input.offset ?? 0) + 240)
      : undefined,
    originalLine: error?.originalLine,
    originalColumn: error?.originalColumn,
    sourceURL: error?.sourceURL,
    endLine: error?.endLine,
    endColumn: error?.endColumn,
    reason,
    file: cause?.file ?? error?.file ?? error?.input?.file,
    line: lineNumber,
    column,
    lineLength: line.length,
    absoluteOffset: offset,
    generatedContext: sourceText.slice(start, end),
    inputCssLength: error?.input?.css?.length ?? -1,
    inputCssStart: error?.input?.css?.slice(0, 160),
    errorKeys: Object.getOwnPropertyNames(error ?? {}),
    causeKeys: Object.getOwnPropertyNames(cause ?? {}),
    sourceLength: typeof generated === "string" ? generated.length : -1,
    context: line.slice(Math.max(0, column - 240), Math.min(line.length, column + 240)),
  });

  throw error;
}
