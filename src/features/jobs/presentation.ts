export type JobTypeMessageKey =
  | "jobTypes.full_time"
  | "jobTypes.part_time"
  | "jobTypes.contract"
  | "jobTypes.temporary"
  | "jobTypes.internship"
  | "jobTypes.freelance"
  | "jobTypes.unspecified";

export type WorkplaceModeMessageKey =
  | "workplaceModes.on_site"
  | "workplaceModes.hybrid"
  | "workplaceModes.remote"
  | "workplaceModes.unspecified";

export type DistrictMessageKey =
  | "districts.lefkosia"
  | "districts.magusa"
  | "districts.girne"
  | "districts.guzelyurt"
  | "districts.iskele"
  | "districts.lefke";

export type ApplicationStatus =
  | "submitted"
  | "reviewing"
  | "shortlisted"
  | "rejected"
  | "hired"
  | "withdrawn";

export type ApplicationStatusMessageKey =
  | `applicationStatuses.${ApplicationStatus}`;

export function isApplicationStatus(value: string): value is ApplicationStatus {
  return (
    value === "submitted" ||
    value === "reviewing" ||
    value === "shortlisted" ||
    value === "rejected" ||
    value === "hired" ||
    value === "withdrawn"
  );
}

export function getApplicationStatusMessageKey(
  value: string,
): ApplicationStatusMessageKey {
  switch (value) {
    case "submitted":
    case "reviewing":
    case "shortlisted":
    case "rejected":
    case "hired":
    case "withdrawn":
      return `applicationStatuses.${value}`;
    default:
      throw new Error("An application has an unsupported status.");
  }
}

export function getJobTypeMessageKey(value: string): JobTypeMessageKey {
  switch (value) {
    case "full_time":
      return "jobTypes.full_time";
    case "part_time":
      return "jobTypes.part_time";
    case "contract":
      return "jobTypes.contract";
    case "temporary":
      return "jobTypes.temporary";
    case "internship":
      return "jobTypes.internship";
    case "freelance":
      return "jobTypes.freelance";
    case "unspecified":
      return "jobTypes.unspecified";
    default:
      throw new Error("A published job has an unsupported employment type.");
  }
}

export function getWorkplaceModeMessageKey(
  value: string,
): WorkplaceModeMessageKey {
  switch (value) {
    case "on_site":
      return "workplaceModes.on_site";
    case "hybrid":
      return "workplaceModes.hybrid";
    case "remote":
      return "workplaceModes.remote";
    case "unspecified":
      return "workplaceModes.unspecified";
    default:
      throw new Error("A published job has an unsupported workplace mode.");
  }
}

export function getDistrictMessageKey(value: string): DistrictMessageKey {
  switch (value) {
    case "Lefkoşa":
      return "districts.lefkosia";
    case "Mağusa":
      return "districts.magusa";
    case "Girne":
      return "districts.girne";
    case "Güzelyurt":
      return "districts.guzelyurt";
    case "İskele":
      return "districts.iskele";
    case "Lefke":
      return "districts.lefke";
    default:
      throw new Error("A published job has an unsupported district.");
  }
}

// Source listings reuse the first sentences of the description as the summary.
// Rendering both the header summary and the description then repeats the same
// paragraph, so callers hide the summary when the description already opens with it.
export function isRedundantJobSummary(
  summary: string | null | undefined,
  description: string | null | undefined,
): boolean {
  if (!summary || !description) return false;
  const normalize = (value: string) => value.replace(/\s+/g, " ").trim();
  const stem = normalize(summary).replace(/[\s.…]+$/, "");
  if (!stem) return false;
  return normalize(description).startsWith(stem);
}


const internalJobCopyPatterns = [
  /\bkaynak\s+(?:ilanda|ilanında|afişte|afişinde|paylaşımında)\b/i,
  /\bresm[iî]\s+iletişim\s+sayfasıyla\s+eşleş/i,
  /\b(?:doğrulama|teyit)\s+bekliyor/i,
  /\b(?:işveren|işletme)(?:in)?\s+(?:adı|unvanı).*?(?:belirtilmemiş|doğrulanmamış|teyit)/i,
  /\baçık\s+adres(?:i|inin).*?(?:belirtilmemiş|kaynak)/i,
  /\bnumaranın.*?(?:eşleş|doğrulan)/i,
  /(?:^|[\s:])(?:telefon|tel\.?|gsm|cep telefonu|e-?posta|email|mail|whatsapp)\s*[:：-]\s*[^\n]{4,}/i,
  /\b(?:\+?\d[\d\s().-]{7,}\d)\b/,
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\b(?:işveren|işletme|pozisyonun)\b.{0,100}\b(?:güncelliği|teyit|doğrula).{0,60}\b(?:teyit|doğrula|edilmelidir|beklemektedir)/i,
];

function normalizeJobCopyKey(value: string): string {
  return value.normalize("NFC").replace(/\s+/g, " ").trim().replace(/[.!?…]+$/, "").toLocaleLowerCase("tr");
}

/** Remove internal source-verification notes and repeated sentences from public job copy. */
export function cleanPublicJobText(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  const seen = new Set<string>();
  const sentences = value
    .replace(/\r/g, "")
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+(?=[A-ZÇĞİÖŞÜ0-9“"'])/u))
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .filter((line) => !internalJobCopyPatterns.some((pattern) => pattern.test(line)))
    .filter((line) => {
      const key = normalizeJobCopyKey(line);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return sentences.length > 0 ? sentences.join("\n") : null;
}


export type PublicJobCopySections = {
  description: string | null;
  responsibilities: string[];
  requirements: string[];
};

const publicJobSectionHeadings = [
  {
    key: "responsibilities" as const,
    pattern: /(?:^|\s)(?:görev(?:ler)?\s+ve\s+sorumluluklar|sorumluluklar|responsibilities)\s*[:•–—-]\s*/iu,
  },
  {
    key: "requirements" as const,
    pattern: /(?:^|\s)(?:aranan\s+nitelikler|gereklilikler|nitelikler|requirements)\s*[:•–—-]\s*/iu,
  },
];

/**
 * Turns imported inline headings and bullet-separated copy into real sections.
 * The source text itself is retained; only labels and repeated items are
 * separated into their intended places on the public job detail page.
 */
export function splitPublicJobCopySections(
  value: string | null | undefined,
): PublicJobCopySections {
  const cleaned = cleanPublicJobText(value);
  if (!cleaned) {
    return { description: null, responsibilities: [], requirements: [] };
  }

  const matches = publicJobSectionHeadings
    .map(({ key, pattern }) => {
      const match = pattern.exec(cleaned);
      return match
        ? { key, index: match.index, contentStart: match.index + match[0].length }
        : null;
    })
    .filter((item): item is { key: "responsibilities" | "requirements"; index: number; contentStart: number } => item !== null)
    .sort((a, b) => a.index - b.index);

  if (matches.length === 0) {
    return { description: cleaned, responsibilities: [], requirements: [] };
  }

  const firstHeadingIndex = matches[0]!.index;
  const description = cleaned.slice(0, firstHeadingIndex).trim() || null;
  const responsibilities: string[] = [];
  const requirements: string[] = [];
  const seen = new Set<string>();

  for (let index = 0; index < matches.length; index += 1) {
    const current = matches[index]!;
    const next = matches[index + 1];
    const end = next?.index ?? cleaned.length;
    const sectionText = cleaned.slice(current.contentStart, end);
    const entries = sectionText
      .split(/(?:\s*•\s*|\n+)/)
      .map((entry) => entry.replace(/^[\s:–—-]+|[\s:–—-]+$/g, "").trim())
      .filter(Boolean)
      .filter((entry) => {
        const key = normalizeJobCopyKey(entry);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

    (current.key === "responsibilities" ? responsibilities : requirements).push(...entries);
  }

  return { description, responsibilities, requirements };
}
