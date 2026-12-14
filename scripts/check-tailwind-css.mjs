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
  const generated = error?.input?.css ?? error?.source ?? "";
  const lineNumber = error?.line ?? error?.input?.line ?? 1;
  const column = error?.column ?? error?.input?.column ?? 1;
  const line = String(generated).split(/\r?\n/)[lineNumber - 1] ?? "";
  const start = Math.max(0, column - 240);
  const end = Math.min(line.length, column + 240);

  console.error("Tailwind CSS parse diagnostic:");
  console.error({
    reason: error?.reason ?? error?.message,
    file: error?.file ?? error?.input?.file,
    line: lineNumber,
    column,
    lineLength: line.length,
    context: line.slice(start, end),
  });
  throw error;
}
