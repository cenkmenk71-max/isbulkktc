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
  const line = String(generated).split(/\r?\n/)[lineNumber - 1] ?? "";
  const start = Math.max(0, column - 240);
  const end = Math.min(line.length, column + 240);

  console.error("Tailwind CSS parse diagnostic:");
  console.error({
    reason,
    file: cause?.file ?? error?.file ?? error?.input?.file,
    line: lineNumber,
    column,
    lineLength: line.length,
    errorKeys: Object.getOwnPropertyNames(error ?? {}),
    causeKeys: Object.getOwnPropertyNames(cause ?? {}),
    sourceLength: typeof generated === "string" ? generated.length : -1,
    context: line.slice(start, end),
  });

  throw error;
}
