export const MAX_RESUME_VISION_PAGES = 4;
export const MIN_RESUME_VISION_BYTES_PER_PAGE = 180_000;
export const MAX_RESUME_ACTION_PAYLOAD_BYTES = 3_600_000;

export type ResumeVisionPageSelection = {
  pageNumbers: number[];
  perPageBudget: number;
  imageBudget: number;
};

/**
 * Selects up to four evenly spaced pages for visual CV analysis while
 * reserving the original PDF bytes inside the server-action request budget.
 */
export function selectResumeVisionPages(
  totalPages: number,
  fileSizeBytes: number,
): ResumeVisionPageSelection {
  if (
    !Number.isSafeInteger(totalPages) ||
    totalPages < 1 ||
    !Number.isSafeInteger(fileSizeBytes) ||
    fileSizeBytes < 0
  ) {
    return { pageNumbers: [], perPageBudget: 0, imageBudget: 0 };
  }

  const imageBudget = Math.max(
    0,
    MAX_RESUME_ACTION_PAYLOAD_BYTES - fileSizeBytes,
  );
  if (imageBudget < MIN_RESUME_VISION_BYTES_PER_PAGE) {
    return { pageNumbers: [], perPageBudget: 0, imageBudget };
  }

  const selectedCount = Math.min(
    MAX_RESUME_VISION_PAGES,
    totalPages,
    Math.max(1, Math.floor(imageBudget / MIN_RESUME_VISION_BYTES_PER_PAGE)),
  );
  const pageNumbers = Array.from({ length: selectedCount }, (_, index) =>
    selectedCount === 1
      ? 1
      : Math.round((index * (totalPages - 1)) / (selectedCount - 1)) + 1,
  );

  return {
    pageNumbers,
    perPageBudget: Math.floor(imageBudget / selectedCount),
    imageBudget,
  };
}
