import {
  getNorthernCyprusDistrictForLocation,
  resolveNorthernCyprusDistrict,
} from "@/features/locations/northern-cyprus-districts";
import { companyWebsiteDomain } from "./website-domain";

export type CompanyDirectoryLocation = {
  address: string | null;
  municipality: string | null;
  phone: string | null;
  website: string | null;
  email?: string | null;
};

export type CompanyDirectoryEntry = {
  id: string;
  name: string;
  categories: string[];
  locations: CompanyDirectoryLocation[];
  description?: string | null;
  logo?: string | null;
  /** Natural width / height of `logo`, used to pick the right tile shape. */
  logoAspect?: number | null;
};

export type CompanyDirectoryContact = {
  kind: "phone" | "email";
  label: string;
  href: string | null;
};

export type CompanyDirectoryOverride = {
  directory_entry_id: string;
  directory_location_index: number;
  company_name: string;
  profile_description: string;
  categories: string[];
  website: string | null;
  phone: string | null;
  public_email: string | null;
  address: string | null;
  municipality: string | null;
};

export function getCompanyDirectoryContacts(
  location: Pick<CompanyDirectoryLocation, "phone" | "email">,
): CompanyDirectoryContact[] {
  const contacts: CompanyDirectoryContact[] = [];
  if (location.phone) {
    const phoneNumber = location.phone.replace(/[^\d+]/g, "");
    contacts.push({
      kind: "phone",
      label: location.phone,
      href: phoneNumber ? `tel:${phoneNumber}` : null,
    });
  }
  if (location.email) {
    contacts.push({
      kind: "email",
      label: location.email,
      href: `mailto:${location.email}`,
    });
  }
  return contacts;
}

export function applyCompanyDirectoryOverrides(
  entries: readonly CompanyDirectoryEntry[],
  overrides: readonly CompanyDirectoryOverride[],
): CompanyDirectoryEntry[] {
  const overridesByEntry = new Map<string, CompanyDirectoryOverride[]>();
  for (const override of overrides) {
    const current = overridesByEntry.get(override.directory_entry_id) ?? [];
    current.push(override);
    overridesByEntry.set(override.directory_entry_id, current);
  }

  return entries.map((entry) => {
    let updated = entry;
    for (const override of overridesByEntry.get(entry.id) ?? []) {
      if (!updated.locations[override.directory_location_index]) continue;

      updated = {
        ...updated,
        name: override.company_name,
        description: override.profile_description || null,
        categories: [...override.categories],
        locations: updated.locations.map((location, index) =>
          index === override.directory_location_index
            ? {
                address: override.address,
                municipality: override.municipality,
                phone: override.phone,
                website: override.website,
                email: override.public_email,
              }
            : location,
        ),
      };
    }

    return updated;
  });
}

/**
 * Removes contact-only fields from the public company directory response.
 * Preserve the recognised district so guests can still understand the general
 * area without receiving a street address, phone number or e-mail address.
 */
export function redactCompanyDirectoryContacts(
  entries: readonly CompanyDirectoryEntry[],
  canViewContacts: boolean,
): CompanyDirectoryEntry[] {
  return entries.map((entry) => ({
    ...entry,
    description: canViewContacts
      ? entry.description ?? null
      : redactCompanyDirectoryText(entry.description ?? null),
    locations: entry.locations.map((location) => {
      if (canViewContacts) return { ...location };

      const district = getNorthernCyprusDistrictForLocation(location);
      return {
        ...location,
        address: null,
        municipality: district,
        phone: null,
        email: null,
      };
    }),
  }));
}

function redactCompanyDirectoryText(value: string | null): string | null {
  if (!value) return value;
  return value
    .replace(
      /(^|[^\\p{L}\\p{N}_])(?:Açık\\s+adres|Açık\\s+konum|Tam\\s+adres|Şirket(?:in)?\\s+adresi|İş\\s*yeri\\s+adresi|İşyeri\\s+adresi|Adres|Full\\s+address|Office\\s+address|Company\\s+address|Registered\\s+address|Head\\s+office)\\s*[:：-]\\s*[^;.!?\\r\\n]+/giu,
      "$1",
    )
    .replace(
      /(^|[^\\p{L}\\p{N}_])(?:E-?posta|E-?mail|Email)\\s*[:：-]\\s*/giu,
      "$1",
    )
    .replace(
      /(^|[^\\p{L}\\p{N}_])(?:İletişim(?:\\s+ve\\s+başvuru)?|Başvuru(?:\\s+Tel)?|WhatsApp(?:\\s+CV)?(?:\\s+Başvuru)?|Telefon(?:\\s+numarası)?|Tel\\.?|GSM|Phone(?:\\s+number)?|Telephone|Call)\\s*[:：-]\\s*[^;.!?\\r\\n]+/giu,
      "$1",
    )
    .replace(/[\\p{L}\\p{N}._%+-]+@[\\p{L}\\p{N}.-]+\\.[\\p{L}]{2,}/gu, "")
    .replace(
      /(^|[^\\d])((?:\\+|00)[\\s()./-]*[1-9]\\d{0,2}[\\s()./-]*\\d[\\d\\s()./-]{4,}\\d|(?:90|357)[\\s()./-]*\\d[\\d\\s()./-]{5,}\\d|0?5\\d{2}[\\s()./-]*\\d{3}[\\s()./-]*\\d{2}[\\s()./-]*\\d{2}|0?392[\\s()./-]*\\d{3}[\\s()./-]*\\d{2}[\\s()./-]*\\d{2})(?=$|[^\\d])/gu,
      "$1",
    )
    .replace(/[ \\t]{2,}/g, " ")
    .replace(/([.!?][ \\t]*){2,}/g, ". ")
    .replace(/^[\\s.,;:|/-]+|[\\s.,;:|/-]+$/g, "")
    .trim();
}

export function normalizeCompanySearchText(value: string): string {
  return value
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function sameLocation(
  current: CompanyDirectoryLocation,
  incoming: CompanyDirectoryLocation,
): boolean {
  const currentAddress = normalizeCompanySearchText(current.address ?? "");
  const incomingAddress = normalizeCompanySearchText(incoming.address ?? "");

  if (currentAddress && incomingAddress) {
    return currentAddress === incomingAddress;
  }

  const currentPhone = current.phone?.replace(/\D/g, "");
  const incomingPhone = incoming.phone?.replace(/\D/g, "");
  const currentWebsite = companyWebsiteDomain(current.website);
  const incomingWebsite = companyWebsiteDomain(incoming.website);

  return Boolean(
    (currentPhone && currentPhone === incomingPhone) ||
    (currentWebsite && currentWebsite === incomingWebsite) ||
    (!currentAddress &&
      !incomingAddress &&
      !current.phone &&
      !incoming.phone &&
      !current.website &&
      !incoming.website),
  );
}

function mergeLocations(
  current: readonly CompanyDirectoryLocation[],
  incoming: readonly CompanyDirectoryLocation[],
): CompanyDirectoryLocation[] {
  const locations = current.map((location) => ({ ...location }));

  for (const location of incoming) {
    const existingIndex = locations.findIndex((candidate) =>
      sameLocation(candidate, location),
    );

    if (existingIndex === -1) {
      locations.push({ ...location });
      continue;
    }

    locations[existingIndex] = {
      ...locations[existingIndex],
      address: locations[existingIndex].address || location.address,
      municipality:
        locations[existingIndex].municipality || location.municipality,
      phone: locations[existingIndex].phone || location.phone,
      website: locations[existingIndex].website || location.website,
    };
  }

  return locations;
}

function getCompanyIdentityKeys(entry: CompanyDirectoryEntry): string[] {
  const name = normalizeCompanySearchText(entry.name);
  const keys = new Set<string>();

  for (const location of entry.locations) {
    const domain = companyWebsiteDomain(location.website);
    if (domain) {
      keys.add(`${name}|website:${domain}`);
    }

    const phone = location.phone?.replace(/\D/g, "");
    if (phone) keys.add(`${name}|phone:${phone}`);

    const district = getNorthernCyprusDistrictForLocation(location);
    if (district) keys.add(`${name}|district:${district}`);
  }

  return [...keys];
}

function profileRichness(entry: CompanyDirectoryEntry): number {
  return entry.locations.reduce(
    (score, location) =>
      score +
      (location.address ? 1 : 0) +
      (location.phone ? 1 : 0) +
      (location.website ? 1 : 0),
    0,
  );
}

function mergeEntries(
  current: CompanyDirectoryEntry,
  incoming: CompanyDirectoryEntry,
): CompanyDirectoryEntry {
  const categories = new Map(
    current.categories.map((category) => [
      normalizeCompanySearchText(category),
      category,
    ]),
  );

  for (const category of incoming.categories) {
    const key = normalizeCompanySearchText(category);
    if (!categories.has(key)) categories.set(key, category);
  }

  const preferred =
    profileRichness(incoming) > profileRichness(current) ? incoming : current;

  return {
    ...current,
    name: preferred.name,
    categories: [...categories.values()],
    locations: mergeLocations(current.locations, incoming.locations),
  };
}

export function deduplicateCompanyDirectory(
  entries: readonly CompanyDirectoryEntry[],
): CompanyDirectoryEntry[] {
  const unique: CompanyDirectoryEntry[] = [];
  const byId = new Map<string, number>();
  const byLocation = new Map<string, number>();
  const byCompanyIdentity = new Map<string, number>();

  for (const entry of entries) {
    const normalizedName = normalizeCompanySearchText(entry.name);
    const locationKeys = entry.locations.flatMap((location) => {
      const normalizedAddress = location.address
        ? normalizeCompanySearchText(location.address)
        : "";
      return normalizedName && normalizedAddress
        ? [`${normalizedName}|${normalizedAddress}`]
        : [];
    });
    const identityKeys = getCompanyIdentityKeys(entry);
    const existingIndex =
      byId.get(entry.id) ??
      locationKeys
        .map((key) => byLocation.get(key))
        .find((index) => index !== undefined) ??
      identityKeys
        .map((key) => byCompanyIdentity.get(key))
        .find((index) => index !== undefined);

    if (existingIndex !== undefined) {
      unique[existingIndex] = mergeEntries(unique[existingIndex], entry);
      byId.set(entry.id, existingIndex);
      for (const locationKey of locationKeys) {
        byLocation.set(locationKey, existingIndex);
      }
      for (const identityKey of identityKeys) {
        byCompanyIdentity.set(identityKey, existingIndex);
      }
      for (const identityKey of getCompanyIdentityKeys(unique[existingIndex])) {
        byCompanyIdentity.set(identityKey, existingIndex);
      }
      continue;
    }

    const index =
      unique.push({
        ...entry,
        categories: [...entry.categories],
        locations: entry.locations.map((location) => ({ ...location })),
      }) - 1;
    byId.set(entry.id, index);
    for (const locationKey of locationKeys) {
      byLocation.set(locationKey, index);
    }
    for (const identityKey of identityKeys) {
      byCompanyIdentity.set(identityKey, index);
    }
  }

  return unique;
}

export function searchCompanyDirectory(
  entries: readonly CompanyDirectoryEntry[],
  {
    query,
    category,
    location,
  }: {
    query: string;
    category?: string;
    location?: string;
  },
): CompanyDirectoryEntry[] {
  const normalizedCategory = normalizeCompanySearchText(category ?? "");
  const selectedDistrict = location
    ? resolveNorthernCyprusDistrict(location)
    : null;

  if (location && !selectedDistrict) return [];

  return entries.flatMap((entry) => {
    if (
      normalizedCategory &&
      !entry.categories.some(
        (value) => normalizeCompanySearchText(value) === normalizedCategory,
      )
    ) {
      return [];
    }

    const locations = selectedDistrict
      ? entry.locations.filter(
          (entryLocation) =>
            getNorthernCyprusDistrictForLocation(entryLocation) ===
            selectedDistrict,
        )
      : entry.locations;
    if (selectedDistrict && locations.length === 0) return [];

    return companyDirectoryMatchScore(entry.name, query) >= 0
      ? [{ ...entry, locations }]
      : [];
  });
}

// Scores a company name against the query for both filtering and ordering.
// Every whitespace-separated query token must appear somewhere in the name
// (so "ada market" matches "Ada Market Ltd."), and the score is the sum of the
// earliest match offsets: the smaller the score, the earlier the name matches,
// which floats prefix hits ("Ada…") above names that merely contain the token.
export function companyDirectoryMatchScore(name: string, query: string): number {
  const normalizedName = normalizeCompanySearchText(name);
  const tokens = normalizeCompanySearchText(query).split(" ").filter(Boolean);
  if (tokens.length === 0) return 0;

  let score = 0;
  for (const token of tokens) {
    const index = normalizedName.indexOf(token);
    if (index === -1) return -1;
    score += index;
  }
  return score;
}

export function sortCompanyDirectory(
  entries: readonly CompanyDirectoryEntry[],
  direction: "ascending" | "descending" = "ascending",
  query = "",
): CompanyDirectoryEntry[] {
  const collator = new Intl.Collator("tr", {
    sensitivity: "base",
    numeric: true,
    ignorePunctuation: true,
  });
  const multiplier = direction === "ascending" ? 1 : -1;
  const normalizedQuery = normalizeCompanySearchText(query);

  return [...entries].sort((left, right) => {
    // While searching, names that match earliest (prefix hits) come first; the
    // selected A-Z / Z-A direction stays meaningful as the tie-breaker.
    if (normalizedQuery) {
      const scoreDifference =
        companyDirectoryMatchScore(left.name, normalizedQuery) -
        companyDirectoryMatchScore(right.name, normalizedQuery);
      if (scoreDifference !== 0) return scoreDifference;
    }
    return multiplier * collator.compare(left.name, right.name);
  });
}
