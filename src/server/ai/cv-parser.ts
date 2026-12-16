import "server-only";

import {
  DocumentImportError,
  extractResumeDocument,
} from "./cv-text-extractor";
import { parseResumeWithFallback, type ParseDiagnostics } from "./cv-parser-core";
import { buildCvParserWarnings } from "./cv-parser-diagnostics";

export { DocumentImportError };
export type { ParseDiagnostics };

export async function parseResumeFile(file: File, pageImages?: string[]) {
  const text = await extractResumeDocument(file);
  const hasGeminiKey = !!process.env.GEMINI_API_KEY;
  const { draft, diagnostics } = await parseResumeWithFallback(file, text, {
    geminiApiKey: process.env.GEMINI_API_KEY,
    geminiModel: process.env.GEMINI_CV_MODEL,
    geminiFallbackModel: process.env.GEMINI_CV_FALLBACK_MODEL,
    groqApiKey: process.env.GROQ_API_KEY,
    groqModel: process.env.GROQ_CV_MODEL,
    groqVisionModel: process.env.GROQ_CV_VISION_MODEL,
  }, pageImages);

  if (!draft) {
    if (!text.trim() && !hasGeminiKey) {
      throw new DocumentImportError("unreadable");
    }
    // Log diagnostics for debugging
    console.warn("[cv-parser] Parse failed or produced no draft", {
      providerUsed: diagnostics.providerUsed,
      fallbackReason: diagnostics.fallbackReason,
      warnings: diagnostics.warnings,
      textQuality: diagnostics.textQuality,
    });
    return null;
  }

  // Log every supported profile field; an HTTP/model success alone is not proof
  // that every supported CV section was extracted.
  const fieldCounts = {
    phone: Number(Boolean(draft.phone?.trim())),
    headline: Number(Boolean(draft.headline?.trim())),
    location: Number(Boolean(draft.location?.trim())),
    skills: draft.skills?.length ?? 0,
    experience: draft.experience?.length ?? 0,
    education: draft.education?.length ?? 0,
    languages: draft.languages?.length ?? 0,
    certifications: draft.certifications?.length ?? 0,
    summary: Number(Boolean(draft.summary?.trim())),
    links: draft.links?.length ?? 0,
  };
  const emptyFields = Object.entries(fieldCounts)
    .filter(([, count]) => count === 0)
    .map(([field]) => field);

  const extractionWarnings = buildCvParserWarnings(
    diagnostics.warnings,
    text,
    fieldCounts,
  );

  console.info("[cv-parser] Parse completed", {
    providerUsed: diagnostics.providerUsed,
    providersUsed: diagnostics.providersUsed,
    fallbackReason: diagnostics.fallbackReason,
    warnings: extractionWarnings,
    providerWarnings: diagnostics.warnings,
    textExtractionSucceeded: Boolean(text.trim()),
    extractedTextCharacters: text.length,
    extractedTextLines: diagnostics.textQuality.totalLines,
    visionPageCount: pageImages?.length ?? 0,
    skillsLimitReached: fieldCounts.skills >= 40,
    fieldCounts,
    emptyFields,
  });

  return draft;
}
