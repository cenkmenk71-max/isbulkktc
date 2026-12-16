import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const isLocalStack = /(127\.0\.0\.1|localhost|\[::1\])/.test(supabaseUrl);

const serviceHeaders = {
  apikey: serviceRoleKey,
  Authorization: `Bearer ${serviceRoleKey}`,
  "Content-Type": "application/json",
  Prefer: "return=minimal",
};

async function createConfirmedEmployer(
  request: APIRequestContext,
  email: string,
): Promise<string> {
  const response = await request.post(`${supabaseUrl}/auth/v1/admin/users`, {
    headers: serviceHeaders,
    data: {
      email,
      password: "Employer-pass-2026",
      email_confirm: true,
      user_metadata: { locale: "en", display_name: "E2E Employer" },
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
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

async function deleteUser(request: APIRequestContext, id: string): Promise<void> {
  const response = await request.delete(`${supabaseUrl}/auth/v1/admin/users/${id}`, {
    headers: serviceHeaders,
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

test("anonymous visitors cannot open employer job management or admin moderation", async ({
  page,
}) => {
  await page.goto("/en/company/jobs");
  await expect(page).toHaveURL(/\/en\/login\?audience=employer/);
  await expect(page.locator(".employer-jobs-page")).toHaveCount(0);

  await page.goto("/en/admin/jobs");
  await expect(page.locator(".admin-job-review-page")).toHaveCount(0);
});

test("an employer can create and submit a listing using the current form values", async ({
  page,
  request,
}) => {
  test.skip(
    !isLocalStack || !serviceRoleKey,
    "The employer job-management E2E needs the local Supabase stack and service-role key.",
  );
  test.setTimeout(120_000);

  const stamp = Date.now();
  const email = `e2e-job-employer-${stamp}@example.com`;
  const companyName = `E2E Employer ${stamp}`;
  const jobTitle = `E2E Operations Manager ${stamp}`;
  let userId: string | null = null;
  let companyId: string | null = null;
  let packageId: string | null = null;

  try {
    console.info("[employer-job-e2e] creating confirmed employer");
    userId = await createConfirmedEmployer(request, email);
    console.info("[employer-job-e2e] employer created");

    await page.goto("/en/login?audience=employer");
    await page.getByLabel("Account email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("Employer-pass-2026");
    await setLocalTurnstileToken(page);
    await page.getByRole("button", { name: "Employer sign in" }).click();
    console.info("[employer-job-e2e] sign-in submitted");
    await expect(page).toHaveURL(/\/en\/company\/(dashboard|new)/, {
      timeout: 20_000,
    });
    await page.goto("/en/company/new");
    console.info("[employer-job-e2e] company form loaded");

    await page.getByLabel("Company name").fill(companyName);
    await page.getByRole("button", { name: "Create company workspace" }).click();
    console.info("[employer-job-e2e] company create submitted");
    await expect(page).toHaveURL(/\/en\/company\/dashboard\?company=/, {
      timeout: 20_000,
    });
    companyId = new URL(page.url()).searchParams.get("company");
    console.info("[employer-job-e2e] company created");
    expect(companyId).toMatch(/^[0-9a-f-]{36}$/i);

    // The review RPC intentionally requires a verified employer. The local E2E
    // fixture grants that prerequisite through the service-role API only.
    const verification = await request.patch(
      `${supabaseUrl}/rest/v1/companies?id=eq.${companyId}`,
      {
        headers: serviceHeaders,
        data: { verification_status: "verified" },
      },
    );
    expect(verification.ok(), await verification.text()).toBeTruthy();
    console.info("[employer-job-e2e] company verified in fixture");

    await page.goto(`/en/company/jobs?company=${companyId}`);
    console.info("[employer-job-e2e] employer jobs page loaded");
    await expect(page.locator(".employer-jobs-entitlement--empty")).toContainText(
      "does not have an active listing package",
    );

    const packageCode = `e2e-package-${stamp}`;
    const packageName = `E2E Package ${stamp}`;
    const packageResponse = await request.post(
      `${supabaseUrl}/rest/v1/job_packages?select=id`,
      {
        headers: { ...serviceHeaders, Prefer: "return=representation" },
        data: {
          code: packageCode,
          display_name: packageName,
          description: "Synthetic employer entitlement fixture.",
          max_active_jobs: 3,
          job_duration_days: 7,
          is_active: true,
        },
      },
    );
    expect(packageResponse.ok(), await packageResponse.text()).toBeTruthy();
    console.info("[employer-job-e2e] package created");
    packageId = ((await packageResponse.json()) as { id: string }[])[0]?.id ?? null;
    expect(packageId).toMatch(/^[0-9a-f-]{36}$/i);

    const assignmentResponse = await request.post(
      `${supabaseUrl}/rest/v1/company_job_package_assignments`,
      {
        headers: serviceHeaders,
        data: {
          company_id: companyId,
          package_id: packageId,
          max_active_jobs_snapshot: 3,
          job_duration_days_snapshot: 7,
          assigned_by: userId,
        },
      },
    );
    expect(assignmentResponse.ok(), await assignmentResponse.text()).toBeTruthy();
    console.info("[employer-job-e2e] package assigned");

    await page.reload();
    await expect(page.locator(".employer-jobs-entitlement")).toContainText(packageName);
    await expect(page.locator(".employer-jobs-entitlement")).toContainText(
      "New listings run for 7 days",
    );
    await expect(page.locator(".employer-jobs-entitlement")).toContainText("0 / 3");
    await expect(
      page.getByRole("heading", { name: "My job listings" }),
    ).toBeVisible();
    await page.locator(".employer-jobs-heading-row").getByRole("link", { name: "Create a listing" }).click();
    await expect(page).toHaveURL(/\/en\/company\/jobs\/new/);

    await page.getByLabel("Job title").fill(jobTitle);
    await page.getByLabel("Listing URL slug").fill(`e2e-operations-manager-${stamp}`);
    await page
      .getByLabel("Short summary")
      .fill("Lead daily operations and improve measurable team outcomes.");
    await page
      .getByLabel("Job description")
      .fill(
        "Own operational planning, coordinate cross-functional teams, and deliver measurable improvements across the business.",
      );
    await page.getByLabel("Requirements").fill("At least five years of relevant experience.");
    await page
      .getByLabel("Responsibilities")
      .fill("Coordinate daily work, improve processes, and report outcomes.");
    await page.getByLabel("Employment type").selectOption("full_time");
    await page.getByLabel("Workplace model").selectOption("on_site");
    await page.getByLabel("District").selectOption("Lefkoşa");

    // Do not save first: this proves the submit button persists the latest
    // visible form values before changing the row to pending_review.
    await page.getByRole("button", { name: "Submit for review" }).click();
    await expect(page.getByText("Listing submitted for review.")).toBeVisible({
      timeout: 20_000,
    });

    await page.goto(`/en/company/jobs?company=${companyId}`);
    console.info("[employer-job-e2e] job list reloaded after submit");
    const listing = page.locator(".employer-job-card").filter({ hasText: jobTitle });
    await expect(listing).toBeVisible();
    await expect(listing).toContainText("In review");
    await expect(listing).toContainText(
      "Lead daily operations and improve measurable team outcomes.",
    );
    await expect(listing.getByRole("link", { name: "Edit listing" })).toHaveCount(0);
  } finally {
    if (packageId) {
      await request.delete(
        `${supabaseUrl}/rest/v1/company_job_package_assignments?package_id=eq.${packageId}`,
        { headers: serviceHeaders },
      );
      await request.delete(
        `${supabaseUrl}/rest/v1/job_packages?id=eq.${packageId}`,
        { headers: serviceHeaders },
      );
    }
    if (companyId) {
      await request.delete(`${supabaseUrl}/rest/v1/jobs?company_id=eq.${companyId}`, {
        headers: serviceHeaders,
      });
      await request.delete(`${supabaseUrl}/rest/v1/company_members?company_id=eq.${companyId}`, {
        headers: serviceHeaders,
      });
      await request.delete(`${supabaseUrl}/rest/v1/companies?id=eq.${companyId}`, {
        headers: serviceHeaders,
      });
    }
    if (userId) await deleteUser(request, userId);
  }
});
