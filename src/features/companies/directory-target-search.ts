export type DirectorySearchTarget = {
  name: string;
  locationLabel: string;
  categories?: readonly string[];
};

export type DirectoryTargetSearchResult<T> = {
  results: T[];
  total: number;
};

/** Normalizes Turkish and accented text so equivalent keyboard input matches. */
export function normalizeDirectorySearchText(value: string): string {
  return value
    .normalize("NFKD")
    .toLocaleLowerCase("tr")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/ı/g, "i")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function fieldScore(field: string, token: string, weight: number): number | null {
  let best: number | null = null;
  let index = field.indexOf(token);

  while (index !== -1) {
    const atWordStart = index === 0 || field[index - 1] === " ";
    const positionScore =
      index === 0 ? -100 : atWordStart ? index : 20 + index;
    const score = weight + positionScore;
    best = best === null ? score : Math.min(best, score);
    index = field.indexOf(token, index + 1);
  }

  return best;
}

function targetScore(target: DirectorySearchTarget, tokens: readonly string[]): number | null {
  const name = normalizeDirectorySearchText(target.name);
  const location = normalizeDirectorySearchText(target.locationLabel);
  const categories = (target.categories ?? []).map(normalizeDirectorySearchText);
  let total = 0;

  for (const token of tokens) {
    const scores = [
      fieldScore(name, token, 0),
      fieldScore(location, token, 100),
      ...categories.map((category) => fieldScore(category, token, 200)),
    ].filter((score): score is number => score !== null);

    if (scores.length === 0) return null;
    total += Math.min(...scores);
  }

  return total;
}

/**
 * Returns only the strongest matches. An empty query intentionally returns no
 * rows, so opening the picker never mounts the full directory.
 */
export function searchDirectoryTargets<T extends DirectorySearchTarget>(
  targets: readonly T[],
  query: string,
  limit = 8,
): DirectoryTargetSearchResult<T> {
  const normalizedQuery = normalizeDirectorySearchText(query);
  const tokens = normalizedQuery.split(" ").filter(Boolean);
  if (tokens.length === 0) return { results: [], total: 0 };

  const collator = new Intl.Collator("tr", {
    sensitivity: "base",
    numeric: true,
    ignorePunctuation: true,
  });

  const ranked = targets.flatMap((target) => {
    const score = targetScore(target, tokens);
    return score === null ? [] : [{ target, score }];
  });

  ranked.sort((left, right) => {
    if (left.score !== right.score) return left.score - right.score;
    const nameOrder = collator.compare(left.target.name, right.target.name);
    if (nameOrder !== 0) return nameOrder;
    return collator.compare(left.target.locationLabel, right.target.locationLabel);
  });

  const safeLimit = Number.isFinite(limit)
    ? Math.max(1, Math.floor(limit))
    : 8;

  return {
    results: ranked.slice(0, safeLimit).map(({ target }) => target),
    total: ranked.length,
  };
}
