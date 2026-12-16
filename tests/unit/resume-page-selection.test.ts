import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_RESUME_ACTION_PAYLOAD_BYTES,
  MAX_RESUME_VISION_PAGES,
  MIN_RESUME_VISION_BYTES_PER_PAGE,
  selectResumeVisionPages,
} from "../../src/features/candidates/resume-page-selection";

test("selects every page when a short multi-page CV fits the vision budget", () => {
  const selection = selectResumeVisionPages(3, 500_000);
  assert.deepEqual(selection.pageNumbers, [1, 2, 3]);
  assert.ok(selection.perPageBudget >= MIN_RESUME_VISION_BYTES_PER_PAGE);
});

test("samples at most four evenly spaced pages from a long CV", () => {
  const selection = selectResumeVisionPages(12, 500_000);
  assert.equal(selection.pageNumbers.length, MAX_RESUME_VISION_PAGES);
  assert.deepEqual(selection.pageNumbers, [1, 5, 8, 12]);
});

test("reduces the selected page count when the remaining payload budget is tight", () => {
  const fileSize = MAX_RESUME_ACTION_PAYLOAD_BYTES -
    MIN_RESUME_VISION_BYTES_PER_PAGE * 2;
  const selection = selectResumeVisionPages(8, fileSize);
  assert.deepEqual(selection.pageNumbers, [1, 8]);
});

test("does not submit images when the remaining payload budget is below one page", () => {
  const fileSize = MAX_RESUME_ACTION_PAYLOAD_BYTES -
    MIN_RESUME_VISION_BYTES_PER_PAGE + 1;
  const selection = selectResumeVisionPages(4, fileSize);
  assert.deepEqual(selection.pageNumbers, []);
  assert.equal(selection.perPageBudget, 0);
});

test("rejects invalid page counts and file sizes without throwing", () => {
  assert.deepEqual(selectResumeVisionPages(0, 100), {
    pageNumbers: [],
    perPageBudget: 0,
    imageBudget: 0,
  });
  assert.deepEqual(selectResumeVisionPages(4, -1), {
    pageNumbers: [],
    perPageBudget: 0,
    imageBudget: 0,
  });
});
