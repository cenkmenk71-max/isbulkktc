import { z } from "zod";
import { northernCyprusDistrictValues } from "@/features/locations/northern-cyprus-districts";
import { ProficiencyCodeSchema } from "@/features/candidates/language-extraction";
import { mapProficiencyToCEFR } from "@/features/candidates/cefr-alignment";

const text = (max: number) =>
  z.string().max(max).nullish().transform((v) => v ?? "").catch("");

const date = z
  .string()
  .max(7)
  .regex(/^(?:\d{4}(?:-(?:0[1-9]|1[0-2]))?)?$/)
  .nullish()
  .transform((v) => v ?? "")
  .catch("");

const experienceSchema = z
  .object({
    role: text(140),
    organization: text(160),
    location: text(120),
    startDate: date,
    endDate: date,
    description: text(1_800),
  })
  .catchall(z.unknown())
  .transform((obj) => ({
    role: obj.role ?? "",
    organization: obj.organization ?? "",
    location: obj.location ?? "",
    startDate: obj.startDate ?? "",
    endDate: obj.endDate ?? "",
    description: obj.description ?? "",
  }));

const educationSchema = z
  .object({
    institution: text(160),
    qualification: text(140),
    field: text(140),
    startDate: date,
    endDate: date,
    description: text(1_200),
  })
  .catchall(z.unknown())
  .transform((obj) => ({
    institution: obj.institution ?? "",
    qualification: obj.qualification ?? "",
    field: obj.field ?? "",
    startDate: obj.startDate ?? "",
    endDate: obj.endDate ?? "",
    description: obj.description ?? "",
  }));

const languageSchema = z
  .object({
    name: z.string().min(1).max(80).nullish().transform((v) => v ?? "").catch(""),
    proficiency: ProficiencyCodeSchema.nullish().transform((v) => v ?? "B1").catch("B1"),
  })
  .catchall(z.unknown())
  .transform((obj) => ({
    name: obj.name ?? "",
    proficiency: obj.proficiency ?? "B1",
  }));

const certificationSchema = z
  .object({
    name: text(160),
    issuer: text(160),
    issueDate: date,
    expiryDate: date,
  })
  .catchall(z.unknown())
  .transform((obj) => ({
    name: obj.name ?? "",
    issuer: obj.issuer ?? "",
    issueDate: obj.issueDate ?? "",
    expiryDate: obj.expiryDate ?? "",
  }));

const linkSchema = z
  .object({
    label: text(120),
    url: text(600),
  })
  .catchall(z.unknown())
  .transform((obj) => ({
    label: obj.label ?? "",
    url: obj.url ?? "",
  }));

const baseParserOutputSchema = z.object({
  phone: z.string().max(80).nullish().transform((v) => v?.trim() || null).catch(null),
  headline: z.string().max(140).nullish().transform((v) => v ?? null).catch(null),
  location: z.enum(northernCyprusDistrictValues).nullish().transform((v) => v ?? null).catch(null),
  skills: z.array(z.string().max(60)).max(40).catch([]),
  experience: z.array(experienceSchema).max(12).catch([]),
  education: z.array(educationSchema).max(12).catch([]),
  languages: z.array(languageSchema).max(12).catch([]),
  certifications: z.array(certificationSchema).max(12).catch([]),
  summary: z.string().max(2_000).nullish().transform((v) => v ?? null).catch(null),
  links: z.array(linkSchema).max(12).catch([]),
}).catchall(z.unknown());

export const cvParserOutputSchema = baseParserOutputSchema.transform((obj) => ({
  phone: obj.phone ?? null,
  headline: obj.headline ?? null,
  location: obj.location ?? null,
  skills: obj.skills ?? [],
  experience: obj.experience ?? [],
  education: obj.education ?? [],
  languages: obj.languages ?? [],
  certifications: obj.certifications ?? [],
  summary: obj.summary ?? null,
  links: obj.links ?? [],
}));

const baseResumeDraftSchema = baseParserOutputSchema.extend({
  cvFullText: z.string().max(100_000).nullish().transform((v) => v ?? null).catch(null),
});

export const cvResumeDraftSchema = baseResumeDraftSchema.transform((obj) => ({
  phone: obj.phone ?? null,
  headline: obj.headline ?? null,
  location: obj.location ?? null,
  skills: obj.skills ?? [],
  experience: obj.experience ?? [],
  education: obj.education ?? [],
  languages: obj.languages ?? [],
  certifications: obj.certifications ?? [],
  summary: obj.summary ?? null,
  links: obj.links ?? [],
  cvFullText: obj.cvFullText ?? null,
}));

// JSON schema for Gemini API - use the base schema without transforms
const jsonSchemaBase = z.object({
  phone: z.string().max(80).nullable(),
  headline: z.string().max(140).nullable(),
  location: z.enum(northernCyprusDistrictValues).nullable(),
  skills: z.array(z.string().max(60)).max(40),
  experience: z.array(
    z.object({
      role: z.string().max(140),
      organization: z.string().max(160),
      location: z.string().max(120),
      startDate: z.string().max(7).regex(/^(?:\d{4}(?:-(?:0[1-9]|1[0-2]))?)?$/),
      endDate: z.string().max(7).regex(/^(?:\d{4}(?:-(?:0[1-9]|1[0-2]))?)?$/),
      description: z.string().max(1_800),
    })
  ).max(12),
  education: z.array(
    z.object({
      institution: z.string().max(160),
      qualification: z.string().max(140),
      field: z.string().max(140),
      startDate: z.string().max(7).regex(/^(?:\d{4}(?:-(?:0[1-9]|1[0-2]))?)?$/),
      endDate: z.string().max(7).regex(/^(?:\d{4}(?:-(?:0[1-9]|1[0-2]))?)?$/),
      description: z.string().max(1_200),
    })
  ).max(12),
  languages: z.array(
    z.object({
      name: z.string().min(1).max(80),
      proficiency: ProficiencyCodeSchema,
    })
  ).max(12),
  certifications: z.array(
    z.object({
      name: z.string().max(160),
      issuer: z.string().max(160),
      issueDate: z.string().max(7).regex(/^(?:\d{4}(?:-(?:0[1-9]|1[0-2]))?)?$/),
      expiryDate: z.string().max(7).regex(/^(?:\d{4}(?:-(?:0[1-9]|1[0-2]))?)?$/),
    })
  ).max(12),
  summary: z.string().max(2_000).nullable(),
  links: z.array(
    z.object({
      label: z.string().max(120),
      url: z.string().max(600),
    })
  ).max(12),
});

export type CVParserOutput = z.infer<typeof cvParserOutputSchema>;
export type CVResumeDraft = z.infer<typeof cvResumeDraftSchema>;

export const cvParserJsonSchema = z.toJSONSchema(jsonSchemaBase);

type JsonRecord = Record<string, unknown>;

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pickString(record: JsonRecord, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (value === undefined || value === null) continue;
    const candidate = String(value).trim();
    if (candidate) return candidate;
  }
  return "";
}

function pickPopulatedValue(record: JsonRecord, keys: string[]): unknown {
  let emptyValue: unknown;

  for (const key of keys) {
    const value = record[key];
    if (value === undefined || value === null) continue;

    if (Array.isArray(value)) {
      if (value.length > 0) return value;
      emptyValue = value;
      continue;
    }

    if (typeof value === "string") {
      if (value.trim()) return value;
      emptyValue = value;
      continue;
    }

    return value;
  }

  return emptyValue;
}

// Splits "2019 - 2023", "2019/2023", "2019 to 2023" into start/end. A lone
// year becomes the start date only.
function splitPeriod(value: string): { start: string; end: string } {
  const parts = value.split(/[-–—/]| to /i).map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return { start: "", end: "" };
  if (parts.length === 1) return { start: parts[0], end: "" };
  return { start: parts[0], end: parts[1] };
}

// Splits "Türkçe (Anadil)" / "İngilizce - İleri" into { name, level }.
function splitLanguageNameLevel(value: string): { name: string; level: string } {
  const match = value.match(/^\s*(.*?)\s*[\(\[\-–—/]\s*([^\]\)]+?)\s*[\]\)]?\s*$/);
  if (!match) return { name: value.trim(), level: "" };
  return { name: match[1].trim(), level: match[2].trim() };
}

/**
 * Tolerant field normalization for AI CV JSON before Zod validation.
 *
 * AI models often return synonym keys instead of the canonical schema keys
 * (`position` instead of `role`, `university` instead of `institution`,
 * `language` instead of `name`, plain string arrays for languages/certifications,
 * a single `period` string instead of `startDate`/`endDate`, or a multi-line
 * `highlights` string instead of `description`). This normalizes every known
 * synonym into the canonical shape so Zod accepts payloads the strict schema
 * would otherwise reject. Unknown keys pass through unchanged; arrays that are
 * not arrays pass through unchanged so Zod's `.catch([])` handles them.
 */
export function normalizeRawAiCvPayload(raw: unknown): unknown {
  if (!isJsonRecord(raw)) return raw;

  const result: JsonRecord = { ...raw };

  // Phone aliases vary between providers. Accept only explicit phone fields;
  // a generic `mobile` key is intentionally excluded because it can describe
  // a job specialty rather than contact information.
  const contactObject = [raw.contactInfo, raw.contact_info, raw.contact]
    .find(isJsonRecord);
  const topLevelPhone = pickPopulatedValue(raw, [
    "phone", "phoneNumber", "phone_number", "telephone", "telephoneNumber",
    "telephone_number", "tel", "gsm", "mobileNumber", "mobile_number",
    "cellPhone", "cell_phone", "contactNumber", "contact_number",
  ]);
  const hasTopLevelPhone =
    (typeof topLevelPhone === "string" && Boolean(topLevelPhone.trim())) ||
    typeof topLevelPhone === "number";
  const rawPhone = hasTopLevelPhone
    ? topLevelPhone
    : isJsonRecord(contactObject)
      ? pickPopulatedValue(contactObject, ["phone", "phoneNumber", "telephone", "mobileNumber", "number", "value"])
      : undefined;
  if (typeof rawPhone === "string" || typeof rawPhone === "number") {
    result.phone = String(rawPhone).trim() || null;
  } else if (isJsonRecord(rawPhone)) {
    result.phone = pickString(rawPhone, ["number", "value", "phone", "phoneNumber"]) || null;
  }

  // Normalize common top-level synonyms before schema validation. Provider
  // responses vary even when the prompt requests a strict canonical shape.
  const headline = pickString(raw, ["headline", "professionalTitle", "professional_title", "title", "position"]);
  if (headline) result.headline = headline;

  const location = pickString(raw, ["location", "district", "city", "currentLocation", "current_location"]);
  if (location) result.location = location;

  const summary = pickString(raw, ["summary", "professionalSummary", "professional_summary", "profileSummary", "about", "objective"]);
  if (summary) result.summary = summary;

  // AI providers do not consistently use the canonical skills key or a flat
  // string array. Flatten common aliases and grouped structures without
  // copying descriptions or arbitrary object values into the skills field.
  const skillAliasKeys = [
    "skills",
    "technicalSkills",
    "technical_skills",
    "keySkills",
    "key_skills",
    "coreSkills",
    "core_skills",
    "coreCompetencies",
    "core_competencies",
    "professionalSkills",
    "professional_skills",
    "skillSet",
    "skill_set",
    "competencies",
    "technicalCompetencies",
    "technical_competencies",
    "softSkills",
    "soft_skills",
    "hardSkills",
    "hard_skills",
    "areasOfExpertise",
    "areas_of_expertise",
    "expertiseAreas",
    "expertise_areas",
    "skillsAndTools",
    "skills_and_tools",
    "skillCategories",
    "skill_categories",
    "relevantSkills",
    "relevant_skills",
    "strengths",
    "capabilities",
    "abilities",
    "tools",
    "technologies",
    "technologyStack",
    "technology_stack",
  ];
  const skillCandidates: unknown[] = [];
  for (const key of skillAliasKeys) {
    const value = raw[key];
    if (typeof value === "string") {
      skillCandidates.push(...value.split(/[,;،؛|•●▪◦\n]+/));
    } else if (Array.isArray(value)) {
      skillCandidates.push(...value);
    } else if (isJsonRecord(value)) {
      const nested = pickPopulatedValue(value, [
        "skills", "items", "values", "list", "names", "tools",
        "technologies", "competencies", "technical", "soft", "hard",
      ]);
      if (typeof nested === "string") {
        skillCandidates.push(...nested.split(/[,;،؛|•●▪◦\n]+/));
      } else if (Array.isArray(nested)) {
        skillCandidates.push(...nested);
      }
    }
  }

  const normalizedSkills: string[] = [];
  const seenSkills = new Set<string>();
  const appendSkill = (candidate: unknown) => {
    const values = typeof candidate === "string"
      ? candidate.split(/[,;،؛|•●▪◦\n]+/)
      : isJsonRecord(candidate)
        ? [
            pickString(candidate, [
              "name", "skill", "title", "label", "value",
              "technology", "tool", "competency", "item",
            ]),
            ...[
              "skills", "items", "values", "list", "names",
              "tools", "technologies", "competencies",
            ].flatMap((key) => {
              const nested = candidate[key];
              if (typeof nested === "string") return nested.split(/[,;،؛|•●▪◦\n]+/);
              return Array.isArray(nested) ? nested.flatMap((item) =>
                typeof item === "string"
                  ? [item]
                  : isJsonRecord(item)
                    ? [pickString(item, ["name", "skill", "title", "label", "value", "technology", "tool"])]
                    : [],
              ) : [];
            }),
          ]
        : [];

    for (const value of values) {
      if (typeof value !== "string") continue;
      const skill = value.trim().replace(/^\s*(?:[•●▪◦*-]|\d+[.)])\s*/, "").slice(0, 60);
      const key = skill.normalize("NFKC").toLocaleLowerCase();
      if (!skill || seenSkills.has(key)) continue;
      seenSkills.add(key);
      normalizedSkills.push(skill);
      if (normalizedSkills.length >= 40) return;
    }
  };

  for (const candidate of skillCandidates) {
    appendSkill(candidate);
    if (normalizedSkills.length >= 40) break;
  }
  if (normalizedSkills.length > 0) {
    result.skills = normalizedSkills;
  }

  const rawExperience = pickPopulatedValue(raw, [
    "experience",
    "workExperience",
    "work_experience",
    "employmentHistory",
    "employment_history",
  ]);
  if (Array.isArray(rawExperience)) {
    result.experience = rawExperience.map((entry) => {
      if (!isJsonRecord(entry)) return entry;
      const period = pickString(entry, ["period", "dates", "duration"]);
      const { start, end } = period
        ? splitPeriod(period)
        : {
            start: pickString(entry, ["startDate", "start_date", "from"]),
            end: pickString(entry, ["endDate", "end_date", "to"]),
          };
      const highlights = entry.highlights ?? entry.description ?? entry.summary ?? entry.responsibilities;
      const description =
        typeof highlights === "string"
          ? highlights.split(/\n/).filter(Boolean).join("\n")
          : Array.isArray(highlights)
            ? highlights.filter((item): item is string => typeof item === "string").join("\n")
            : String(highlights ?? "");
      return {
        role: pickString(entry, ["role", "title", "position", "job_title", "jobTitle"]),
        organization: pickString(entry, ["company", "organization", "employer", "companyName"]),
        location: pickString(entry, ["location", "city"]),
        startDate: start,
        endDate: end,
        description,
      };
    });
  }

  const rawEducation = pickPopulatedValue(raw, [
    "education",
    "educationHistory",
    "education_history",
    "academicBackground",
    "academic_background",
  ]);
  if (Array.isArray(rawEducation)) {
    result.education = rawEducation.map((entry) => {
      if (!isJsonRecord(entry)) return entry;
      const year = pickString(entry, ["year", "period", "dates", "graduationYear", "graduation_year"]);
      const { start, end } = year
        ? splitPeriod(year)
        : {
            start: pickString(entry, ["startDate", "start_date", "from"]),
            end: pickString(entry, ["endDate", "end_date", "to"]),
          };
      return {
        institution: pickString(entry, ["school", "institution", "university", "college"]),
        qualification: pickString(entry, ["qualification", "degree", "title", "department", "program", "level"]),
        field: pickString(entry, ["field", "fieldOfStudy", "field_of_study", "major", "specialization", "subject"]),
        startDate: start,
        endDate: end,
        description: pickString(entry, ["description", "details"]),
      };
    });
  }

  const rawLanguages = pickPopulatedValue(raw, ["languages", "languageSkills", "language_skills"]);
  if (Array.isArray(rawLanguages)) {
    result.languages = rawLanguages.map((entry) => {
      if (typeof entry === "string") {
        const { name, level } = splitLanguageNameLevel(entry);
        return { name, proficiency: mapProficiencyToCEFR(level || name) };
      }
      if (!isJsonRecord(entry)) return entry;
      return {
        name: pickString(entry, ["name", "language", "title"]),
        proficiency: mapProficiencyToCEFR(
          pickString(entry, ["proficiency", "level", "fluency", "skillLevel"]),
        ),
      };
    });
  }

  const rawCertifications = pickPopulatedValue(raw, [
    "certifications",
    "certificates",
    "licenses",
    "courses",
  ]);
  if (Array.isArray(rawCertifications)) {
    result.certifications = rawCertifications.map((entry) => {
      if (typeof entry === "string")
        return { name: entry, issuer: "", issueDate: "", expiryDate: "" };
      if (!isJsonRecord(entry)) return entry;
      return {
        name: pickString(entry, ["name", "title", "certificate", "certification", "course"]),
        issuer: pickString(entry, ["issuer", "organization", "provider", "issuingOrganization"]),
        issueDate: pickString(entry, ["issueDate", "issue_date", "year", "date"]),
        expiryDate: pickString(entry, ["expiryDate", "expiry_date", "expirationDate"]),
      };
    });
  }

  const rawLinks = pickPopulatedValue(raw, ["links", "profileLinks", "profile_links", "websites"]);
  if (Array.isArray(rawLinks)) {
    result.links = rawLinks.map((entry) => {
      if (typeof entry === "string") {
        return { label: "", url: entry };
      }
      if (!isJsonRecord(entry)) return entry;
      return {
        label: pickString(entry, ["label", "name", "platform", "title"]),
        url: pickString(entry, ["url", "href", "link", "website"]),
      };
    });
  }

  return result;
}
