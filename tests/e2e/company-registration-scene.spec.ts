import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Regression coverage for the employer company-registration page's scene panel.
 *
 * `/company/new` renders through `EditorialFormPage`, whose dark scene column is
 * only mounted when the caller passes `sceneMediaLabel` and
 * `sceneVideoUnavailable`. Those two props were optional and `/company/new`
 * omitted them, so the page rendered a bare column with no photos and no video
 * controls — and nothing caught it: the props were optional, TypeScript was
 * happy, and no E2E spec rendered the authenticated route. This suite signs in
 * as a confirmed employer and asserts the scene media actually mounts.
 *
 * It creates the account through GoTrue's admin API rather than the mail
 * round-trip so the assertion does not depend on the mail catcher. Against the
 * hosted project the local service-role key is absent, so the suite is skipped.
 */
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const isLocalStack = /(127\.0\.0\.1|localhost|\[::1\])/.test(supabaseUrl);

test.skip(
  !isLocalStack || !serviceRoleKey,
  "Company registration E2E needs the local Supabase stack and its service-role key.",
);

const adminHeaders = {
  apikey: serviceRoleKey,
  Authorization: `Bearer ${serviceRoleKey}`,
  "Content-Type": "application/json",
};

/**
 * Creates a confirmed employer through GoTrue's admin API and returns its id.
 *
 * `email_confirm: true` makes the account a confirmed, active profile — exactly
 * the shape `list_engagement_recipients` selects. The caller deletes the row
 * again so a local `npm run test:db` after `npm run test:e2e` still sees a clean
 * database (the engagement digest suite asserts an exact recipient count).
 */
async function createConfirmedEmployer(
  request: APIRequestContext,
  address: string,
): Promise<string> {
  const response = await request.post(`${supabaseUrl}/auth/v1/admin/users`, {
    headers: adminHeaders,
    data: {
      email: address,
      password: "Employer-pass-2026",
      email_confirm: true,
      user_metadata: { locale: "en", display_name: "E2E Employer" },
    },
  });
  expect(
    response.ok(),
    `The admin user creation must succeed (got ${response.status()}).`,
  ).toBeTruthy();
  const { id } = (await response.json()) as { id: string };
  return id;
}

async function setLocalTurnstileToken(page: Page): Promise<void> {
  const captchaResponse = page.locator(
    'form.editorial-form input[name="cf-turnstile-response"]',
  );
  await expect(captchaResponse).toHaveCount(1, { timeout: 15_000 });
  await captchaResponse.evaluate((input) => {
    if (!(input instanceof HTMLInputElement)) {
      throw new Error("The local Turnstile response field was not an input.");
    }
    input.value = "local-auth-captcha-disabled";
  });
  await expect(captchaResponse).toHaveValue("local-auth-captcha-disabled");
}

async function deleteUser(
  request: APIRequestContext,
  id: string,
): Promise<void> {
  await request.delete(`${supabaseUrl}/auth/v1/admin/users/${id}`, {
    headers: adminHeaders,
  });
}

async function createEmployerCompany(
  request: APIRequestContext,
  userId: string,
  stamp: number,
): Promise<string> {
  const response = await request.post(supabaseUrl + "/rest/v1/companies", {
    headers: { ...adminHeaders, Prefer: "return=representation" },
    data: {
      name: "E2E Directory Picker Company " + stamp,
      slug: "e2e-directory-picker-company-" + stamp,
      verification_status: "pending",
      profile_description: "E2E employer company profile for directory picker regression coverage.",
      categories: ["Education"],
    },
  });
  if (!response.ok()) {
    throw new Error("The company fixture must be created (got " + response.status() + ").");
  }

  const [company] = (await response.json()) as Array<{ id: string }>;
  const membershipResponse = await request.post(supabaseUrl + "/rest/v1/company_members", {
    headers: adminHeaders,
    data: {
      company_id: company.id,
      user_id: userId,
      membership_role: "owner",
      status: "active",
    },
  });
  if (!membershipResponse.ok()) {
    throw new Error("The employer membership fixture must be created (got " + membershipResponse.status() + ").");
  }

  return company.id;
}

async function deleteEmployerCompany(
  request: APIRequestContext,
  companyId: string,
): Promise<void> {
  // company_members has a restrictive FK to companies; remove the synthetic
  // membership first so cleanup cannot leave orphaned fixture data or mask
  // the actual directory-picker assertion failure with a 409.
  const membershipResponse = await request.delete(
    supabaseUrl + "/rest/v1/company_members?company_id=eq." + encodeURIComponent(companyId),
    { headers: adminHeaders },
  );
  if (!membershipResponse.ok()) {
    throw new Error(
      "The company membership fixture cleanup must succeed (got " +
        membershipResponse.status() +
        ").",
    );
  }

  const response = await request.delete(
    supabaseUrl + "/rest/v1/companies?id=eq." + encodeURIComponent(companyId),
    { headers: adminHeaders },
  );
  if (!response.ok()) {
    throw new Error("The company fixture cleanup must succeed (got " + response.status() + ").");
  }
}

test("the employer registration page renders the account scene media", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const address = `e2e-employer-scene-${stamp}@example.com`;
  const userId = await createConfirmedEmployer(request, address);

  try {
    await page.goto("/en/login?audience=employer");
    await page.getByLabel("Account email address").fill(address);
    await page
      .getByLabel("Password", { exact: true })
      .fill("Employer-pass-2026");
    await setLocalTurnstileToken(page);
    await page.getByRole("button", { name: "Employer sign in" }).click();
    // An employer with no company yet is redirected straight through
    // `/company/dashboard` to `/company/new`, so asserting on the dashboard URL
    // races that redirect. Assert the authenticated destination instead.
    await expect(page).toHaveURL(/\/en\/company\/(dashboard|new)/, {
      timeout: 20_000,
    });

    await page.goto("/en/company/new");

    // The regression: without the two props the scene section never mounted, so
    // this locator resolved to zero elements and the column rendered empty.
    const scene = page.locator(".editorial-page-scene-media");
    await expect(scene).toHaveCount(1);
    await expect(scene).toHaveAttribute(
      "aria-label",
      "Northern Cyprus in pictures and video",
    );

    // Four slideshow photos, each carrying a real source.
    const slides = scene.locator(".editorial-page-scene-slide");
    await expect(slides).toHaveCount(4);
    for (let index = 0; index < 4; index += 1) {
      await expect(slides.nth(index)).toHaveAttribute(
        "src",
        /\/images\/account-gallery\/.+\.webp/,
      );
    }

    // Three video controls, and selecting one swaps the poster for a <video>.
    const controls = scene.locator(
      ".editorial-page-scene-video-controls button",
    );
    await expect(controls).toHaveCount(3);
    await expect(controls.first()).toBeEnabled();
    await expect(scene.locator("video")).toHaveCount(0);

    await controls.first().click();
    const video = scene.locator("video");
    await expect(video).toHaveCount(1);
    await expect(video.locator('source[type*="av01"]')).toHaveCount(1);
    await expect(video.locator('source[type*="avc1"]')).toHaveCount(1);
    await expect(controls.first()).toHaveAttribute("aria-pressed", "true");

    // Employers enter only the company name. The URL is generated for them.
    const companyName = page.getByLabel("Company name");
    await companyName.fill("Northstar Software");
    await expect(companyName).toHaveCount(1);
    await expect(companyName).toHaveAttribute("name", "name");
    await expect(page.locator(".editorial-form input[name='slug']")).toHaveCount(0);
    await expect(page.locator(".editorial-form-note code")).toHaveText("northstar-software");

    // The scene copy and the form both survive alongside the media.
    await expect(page.locator("#editorial-page-title")).toBeVisible();
  } finally {
    await deleteUser(request, userId);
  }
});

test("employer can change or clear a directory branch and enter a company name manually", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);

  const stamp = Date.now();
  const address = "e2e-employer-directory-picker-" + stamp + "@example.com";
  const userId = await createConfirmedEmployer(request, address);
  let companyId: string | null = null;

  try {
    companyId = await createEmployerCompany(request, userId, stamp);

    await page.goto("/en/login?audience=employer");
    await page.getByLabel("Account email address").fill(address);
    await page
      .getByLabel("Password", { exact: true })
      .fill("Employer-pass-2026");
    await setLocalTurnstileToken(page);
    await page.getByRole("button", { name: "Employer sign in" }).click();
    await expect(page).toHaveURL(new RegExp("/en/company/dashboard"), {
      timeout: 20_000,
    });

    await page.goto("/en/company/dashboard?company=" + companyId);
    await expect(page.locator("#company-profile-title")).toBeVisible();

    const directorySearch = page.getByRole("combobox", {
      name: "Find your company in the directory",
    });
    const options = page.locator('[role="listbox"] [role="option"]');

    // A one-character query must never render the full directory.
    await directorySearch.fill("a");
    await expect.poll(() => options.count()).toBeGreaterThan(0);
    expect(await options.count()).toBeLessThanOrEqual(8);

    // Select a wrong branch, then correct it by searching for another company.
    await directorySearch.fill("19 Mayıs Türk Maarif Koleji");
    const wrongCompany = options.filter({
      hasText: "19 Mayıs Türk Maarif Koleji",
    }).first();
    await expect(wrongCompany).toBeVisible();
    await wrongCompany.click();
    const directoryTarget = page.locator('input[name="directoryTarget"]');
    const firstSelection = await directoryTarget.inputValue();
    expect(firstSelection).toContain(":");

    await directorySearch.fill("2H Design");
    const correctCompany = options.filter({ hasText: "2H Design" }).first();
    await expect(correctCompany).toBeVisible();
    await directorySearch.press("ArrowDown");
    const keyboardActiveOption = page.locator('[role="option"][data-active="true"]');
    await expect(keyboardActiveOption).toContainText("2H Design");
    await directorySearch.press("Enter");
    const secondSelection = await directoryTarget.inputValue();
    expect(secondSelection).toContain(":");
    expect(secondSelection).not.toBe(firstSelection);

    // The independently editable company name survives clearing the match.
    const companyName = page.locator('input[name="companyName"]');
    await companyName.fill("Manuel Şirket Adı Ltd.");
    await page.getByRole("button", { name: "Clear directory selection" }).click();
    await expect(directoryTarget).toHaveValue("");
    await expect(companyName).toHaveValue("Manuel Şirket Adı Ltd.");

    await directorySearch.fill("No Such Directory Match 493827");
    await expect(page.getByText(/No matching branch found/i)).toBeVisible();
  } finally {
    if (companyId) await deleteEmployerCompany(request, companyId);
    await deleteUser(request, userId);
  }
});
