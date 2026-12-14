export type CvParserFieldCounts = {
  phone: number;
  headline: number;
  location: number;
  skills: number;
  experience: number;
  education: number;
  languages: number;
  certifications: number;
  summary: number;
  links: number;
};

/**
 * Provider warnings describe model/API failures. These additional warnings
 * describe extraction quality and application-level field limits separately.
 */
export function buildCvParserWarnings(
  providerWarnings: readonly string[],
  extractedText: string,
  fieldCounts: CvParserFieldCounts,
): string[] {
  const warnings = [...providerWarnings];

  if (!extractedText.trim()) {
    warnings.push(
      "No searchable PDF text was extracted; verify the source document and all supplied vision pages.",
    );
  }

  if (fieldCounts.skills >= 40) {
    warnings.push(
      "The 40-skill profile limit was reached; verify whether the source CV contains additional skills.",
    );
  }

  return [...new Set(warnings)];
}
