import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const appUrl = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const isLocalSupabase = /^(http:\/\/)?(127\.0\.0\.1|localhost)(:\d+)?\/?$/i.test(supabaseUrl);
const isLocalApp = /^(http:\/\/)?(127\.0\.0\.1|localhost)(:\d+)?\/?$/i.test(appUrl);

const serviceHeaders = {
  apikey: serviceRoleKey,
  Authorization: \`Bearer \${serviceRoleKey}\`,
  "Content-Type": "application/json",
  Prefer: "return=representation",
};

const password = "Talent-pool-e2e-2026";

type IdRow = { id: string };

function restUrl(table: string, query: Record<string, string> = {}) {
  const search = new URLSearchParams(query);
  return \`\${supabaseUrl}/rest/v1/\${table}\${search.size ? \`?\${search}\` : ""}\`;
}

async function createConfirmedUser(
  request: APIRequestContext,
  email: string,
  displayName: string,
): Promise<string> {
  const response = await request.post(\`\${supabaseUrl}/auth/v1/admin/users\`, {
    headers: serviceHeaders,
    data: {
      email,
      password,
      email_confirm: true,
      user_metadata: { locale: "en", display_name: displayName },
    },
  });
  if (!response.ok()) throw new Error(\`Local test user creation failed: \${response.status()}\`);
  const user = (await response.json()) as { id: string };
  return user.id;
}

async function insertRow<T extends IdRow>(
  request: APIRequestContext,
  table: string,
  row: Record<string, unknown>,
): Promise<T> {
  const response = await request.post(restUrl(table), {
    headers: serviceHeaders,
    data: row,
  });
  if (!response.ok()) throw new Error(\`Local fixture insert failed for \${table}: \${response.status()}\`);
  const rows = (await response.json()) as T[];
  return rows[0];
}

async function deleteRows(
  request: APIRequestContext,
  table: string,
  query: Record<string, string>,
): Promise<void> {
  const response = await request.delete(restUrl(table, query), { headers: serviceHeaders });
  if (!response.ok() && response.status() !== 404) {
    throw new Error(\`Local fixture cleanup failed for \${table}: \${response.status()}\`);
  }
}

async function deleteTestUser(request: APIRequestContext, userId: string): Promise<void> {
  const response = await request.delete(
    \`\${supabaseUrl}/auth/v1/admin/users/\${encodeURIComponent(userId)}\`,
    { headers: serviceHeaders },
  );
  if (!response.ok() && response.status() !== 404) {
    throw new Error(\`Local test user cleanup failed: \${response.status()}\`);
  }
}

async function signIn(
  page: Page,
  audience: "candidate" | "employer",
  emailLabel: string,
  email: string,
  buttonName: string,
) {
  await page.goto(\`/en/login?audience=\${audience}\`);
  await page.getByLabel(emailLabel).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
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
  await page.getByRole("button", { name: buttonName }).click();
}

test("candidate consent controls the employer masked preview and withdrawal removes the profile", async ({
  browser,
  request,
}) => {
  test.skip(
    !isLocalSupabase || !isLocalApp || !serviceRoleKey,
    "This stateful journey runs only with a local Supabase stack and local app URL.",
  );
  test.setTimeout(120_000);

  const stamp = Date.now();
  const candidateEmail = \`e2e-talent-candidate-\${stamp}@example.test\`;
  const employerEmail = \`e2e-talent-employer-\${stamp}@example.test\`;
  const companySlug = \`e2e-talent-company-\${stamp}\`;
  const candidateName = \`E2E Talent Candidate \${stamp}\`;
  const headline = "E2E Talent Pool Engineer";
  let candidateId: string | null = null;
  let employerId: string | null = null;
  let companyId: string | null = null;
  let candidateContext: Awaited<ReturnType<Browser["newContext"]>> | null = null;
  let employerContext: Awaited<ReturnType<Browser["newContext"]>> | null = null;

  try {
    candidateId = await createConfirmedUser(request, candidateEmail, candidateName);
    employerId = await createConfirmedUser(request, employerEmail, \`E2E Talent Employer \${stamp}\`);

    await insertRow<IdRow>(request, "candidate_profiles", {
      user_id: candidateId,
      headline,
      location: "Lefkoşa",
      skills: ["React", "TypeScript"],
      summary: "Experienced software engineer for a browser-based talent-pool consent test.",
      experience: [
        {
          role: "Software Engineer",
          organization: "E2E Test Studio",
          startDate: "2021",
          endDate: "2026",
        },
      ],
    });

    const company = await insertRow<IdRow>(request, "companies", {
      name: \`E2E Talent Company \${stamp}\`,
      slug: companySlug,
      verification_status: "verified",
    });
    companyId = company.id;
    await insertRow<IdRow>(request, "company_members", {
      company_id: companyId,
      user_id: employerId,
      membership_role: "owner",
      status: "active",
    });

    candidateContext = await browser.newContext();
    employerContext = await browser.newContext();
    const candidatePage = await candidateContext.newPage();
    const employerPage = await employerContext.newPage();

    await candidatePage.context().addCookies([
      { name: "ib_consent", value: "0:0", url: appUrl },
    ]);
    await signIn(
      candidatePage,
      "candidate",
      "Email address",
      candidateEmail,
      "Candidate sign in",
    );
    await expect(candidatePage).toHaveURL(/\/en\/profile\/dashboard/, { timeout: 20_000 });

    const privacyCard = candidatePage.locator(".candidate-privacy-card");
    await expect(privacyCard).toContainText("Your profile is private");
    await privacyCard.getByRole("checkbox", { name: /I agree to show my professional profile/ }).check();
    candidatePage.on("dialog", async (dialog) => {
      await dialog.accept();
    });
    await privacyCard.getByRole("button", { name: "Make visible to employers" }).click();
    await expect(privacyCard.locator(".candidate-privacy-feedback")).toContainText(
      "Your profile is now visible in the talent pool.",
      { timeout: 20_000 },
    );
    await expect(privacyCard).toContainText("Your profile is visible to employers");

    await signIn(
      employerPage,
      "employer",
      "Account email address",
      employerEmail,
      "Employer sign in",
    );
    await expect(employerPage).toHaveURL(/\/en\/company\/(dashboard|new)/, { timeout: 20_000 });
    await employerPage.goto(\`/en/company/talent-pool?company=\${companyId}\`);

    const maskedCard = employerPage.locator(".company-candidate-card--masked");
    await expect(employerPage.getByRole("heading", { name: "Search Talent in the Candidate Pool" })).toBeVisible();
    await expect(maskedCard).toHaveCount(1);
    await expect(maskedCard).toContainText(headline);
    await expect(maskedCard).not.toContainText(candidateName);
    await expect(employerPage.locator(".company-candidate-contact")).toHaveCount(0);
    await expect(employerPage.getByText("Full access requires a verified company", { exact: false })).toBeVisible();

    // The masked preview applies filters, but it never reveals the candidate identity.
    await employerPage.getByRole("searchbox", { name: "Search name, title, skill or keyword…" }).fill("React");
    await employerPage.getByRole("button", { name: "Apply filters" }).click();
    await expect(employerPage.locator(".company-candidate-card--masked")).toHaveCount(1);
    await expect(employerPage.locator(".company-candidate-card--masked")).not.toContainText(candidateName);

    await privacyCard.getByRole("button", { name: "Remove from talent pool" }).click();
    await expect(privacyCard.locator(".candidate-privacy-feedback")).toContainText(
      "Your permission was withdrawn and your profile was removed from candidate search.",
      { timeout: 20_000 },
    );
    await employerPage.reload();
    await expect(employerPage.locator(".company-candidate-card--masked")).toHaveCount(0);
    await expect(employerPage.getByText("No candidates match your criteria.")).toBeVisible();
  } finally {
    await candidateContext?.close();
    await employerContext?.close();
    if (companyId) {
      await deleteRows(request, "company_members", { company_id: \`eq.\${companyId}\` });
      await deleteRows(request, "companies", { id: \`eq.\${companyId}\` });
    }
    if (candidateId) await deleteTestUser(request, candidateId);
    if (employerId) await deleteTestUser(request, employerId);
  }
});
