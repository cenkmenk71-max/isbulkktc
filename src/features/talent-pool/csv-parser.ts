export type TalentPoolCsvEntry = {
  full_name: string;
  email: string;
  phone?: string;
  headline?: string;
  location?: string;
  skills: string[];
  summary?: string;
};

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/i;
const DELIMITERS = [",", ";", "\t", "|"] as const;

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

function chooseDelimiter(input: string): string {
  let quoted = false;
  const counts = new Map<string, number>(DELIMITERS.map((item) => [item, 0]));
  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (character === '"') {
      if (quoted && input[index + 1] === '"') {
        index += 1;
        continue;
      }
      quoted = !quoted;
      continue;
    }
    if (!quoted && (character === "\n" || character === "\r")) break;
    if (!quoted && counts.has(character)) {
      counts.set(character, (counts.get(character) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1])[0]?.[0] ?? ",";
}

function parseDelimitedRows(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const delimiter = chooseDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }

    if (!quoted && character === delimiter) {
      row.push(field.trim());
      field = "";
      continue;
    }

    if (!quoted && (character === "\n" || character === "\r")) {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
      continue;
    }

    field += character;
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

function splitSkills(value: string | undefined): string[] {
  if (!value) return [];
  const seen = new Set<string>();
  const skills: string[] = [];
  for (const raw of value.split(/[,;|]+/)) {
    const skill = raw.trim().replace(/\s+/g, " ").slice(0, 60);
    const key = skill.toLocaleLowerCase("tr-TR");
    if (skill && !seen.has(key)) {
      seen.add(key);
      skills.push(skill);
    }
    if (skills.length >= 40) break;
  }
  return skills;
}

function clean(value: string | undefined, maximum: number): string | undefined {
  const result = (value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return result ? result.slice(0, maximum) : undefined;
}

function hasHeader(row: string[]): boolean {
  const headers = new Set([
    "full name", "name", "candidate name", "ad soyad", "ad",
    "email", "e posta", "eposta", "mail", "phone", "telefon",
    "headline", "title", "position", "unvan", "baslik", "location",
    "district", "ilce", "konum", "skills", "skill", "beceriler",
    "yetenekler", "summary", "description", "ozet", "about", "hakkinda",
  ]);
  return row.some((field) => headers.has(normalizeHeader(field)));
}

function headerIndex(headers: string[], aliases: string[]): number {
  return headers.findIndex((header) => aliases.includes(normalizeHeader(header)));
}

function valueAt(row: string[], headers: string[] | null, aliases: string[], fallback: number): string {
  const index = headers ? headerIndex(headers, aliases) : fallback;
  return index >= 0 ? (row[index] ?? "") : "";
}

export function parseTalentPoolCsv(rawText: string): TalentPoolCsvEntry[] {
  const rows = parseDelimitedRows(rawText).filter((row) => row.some((cell) => cell.trim()));
  if (rows.length === 0) return [];

  const hasColumnHeader = hasHeader(rows[0]);
  const headers = hasColumnHeader ? rows[0] : null;
  const dataRows = hasColumnHeader ? rows.slice(1) : rows;
  const seenEmails = new Set<string>();
  const entries: TalentPoolCsvEntry[] = [];

  for (const row of dataRows) {
    const fields = {
      full_name: valueAt(row, headers, ["full name", "name", "candidate name", "ad soyad", "ad"], 0),
      email: valueAt(row, headers, ["email", "e posta", "eposta", "mail"], 1),
      phone: valueAt(row, headers, ["phone", "telefon", "mobile", "gsm"], 2),
      headline: valueAt(row, headers, ["headline", "title", "position", "unvan", "baslik", "meslek"], 3),
      location: valueAt(row, headers, ["location", "district", "ilce", "konum"], 4),
      skills: valueAt(row, headers, ["skills", "skill", "beceriler", "yetenekler"], 5),
      summary: valueAt(row, headers, ["summary", "description", "ozet", "about", "hakkinda"], 6),
    };

    let email = clean(fields.email, 254)?.toLowerCase();
    let fullName = clean(fields.full_name, 80);

    // Also support unstructured single-column lines such as "Name <name@example.com>".
    if (!email) {
      const joined = row.join(" ");
      const match = joined.match(EMAIL_PATTERN);
      if (match) {
        email = match[0].toLowerCase();
        const nameSource = fullName ?? joined;
        fullName = clean(
          nameSource.replace(match[0], "").replace(/[<>()[\]]/g, " ").replace(/\s+/g, " "),
          80,
        );
      }
    }

    if (!email || !EMAIL_PATTERN.test(email) || !fullName || fullName.length < 2) continue;
    if (seenEmails.has(email)) continue;
    seenEmails.add(email);

    entries.push({
      full_name: fullName,
      email,
      ...(clean(fields.phone, 80) ? { phone: clean(fields.phone, 80) } : {}),
      ...(clean(fields.headline, 140) ? { headline: clean(fields.headline, 140) } : {}),
      ...(clean(fields.location, 120) ? { location: clean(fields.location, 120) } : {}),
      skills: splitSkills(fields.skills),
      ...(clean(fields.summary, 2000) ? { summary: clean(fields.summary, 2000) } : {}),
    });
    if (entries.length >= 50) break;
  }

  return entries;
}
