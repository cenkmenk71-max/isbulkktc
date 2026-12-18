import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const appUrl = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const isLocalSupabase = /^(http:\/\/)?(127\.0\.0\.1|localhost)(:\d+)?\/?$/i.test(
  supabaseUrl,
);
const isLocalApp = /^(http:\/\/)?(127\.0\.0\.1|localhost)(:\d+)?\/?$/i.test(
  appUrl,
);

const serviceHeaders = {
  apikey: serviceRoleKey,
  Authorization: `Bearer ${serviceRoleKey}`,
  "Content-Type": "application/json",
  Prefer: "return=representation",
};

const candidatePassword = "Candidate-pass-2026";
const employerPassword = "Employer-pass-2026";
const otherPassword = "Other-employer-pass-2026";

type IdRow = { id: string };
type ResumeCleanupRow = { id: string; storage_path: string };

function restUrl(table: string, query: Record<string, string> = {}) {
  const search = new URLSearchParams(query);
  return `${supabaseUrl}/rest/v1/${table}${search.size ? `?${search}` : ""}`;
}

async function createConfirmedUser(
  request: APIRequestContext,
  email: string,
  password: string,
  displayName: string,
): Promise<string> {
  const response = await request.post(`${supabaseUrl}/auth/v1/admin/users`, {
    headers: serviceHeaders,
    data: {
      email,
      password,
      email_confirm: true,
      user_metadata: { locale: "en", display_name: displayName },
    },
  });
  if (!response.ok()) throw new Error(`Local test user creation failed: ${response.status()}`);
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
  if (!response.ok()) throw new Error(`Local fixture insert failed for ${table}: ${response.status()}`);
  const rows = (await response.json()) as T[];
  return rows[0];
}

async function readRows<T>(
  request: APIRequestContext,
  table: string,
  query: Record<string, string>,
): Promise<T[]> {
  const response = await request.get(restUrl(table, query), { headers: serviceHeaders });
  if (!response.ok()) throw new Error(`Local fixture read failed for ${table}: ${response.status()}`);
  return (await response.json()) as T[];
}

async function deleteRows(
  request: APIRequestContext,
  table: string,
  query: Record<string, string>,
): Promise<void> {
  const response = await request.delete(restUrl(table, query), { headers: serviceHeaders });
  if (!response.ok()) throw new Error(`Local fixture cleanup failed for ${table}: ${response.status()}`);
}

async function deleteTestUser(request: APIRequestContext, userId: string): Promise<void> {
  const response = await request.delete(
    `${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`,
    { headers: serviceHeaders },
  );
  if (!response.ok() && response.status() !== 404) {
    throw new Error(`Local test user cleanup failed: ${response.status()}`);
  }
}

function inFilter(ids: string[]) {
  return `in.(${ids.join(",")})`;
}

async function cleanupApplication(
  request: APIRequestContext,
  applicationId: string,
): Promise<void> {
  await deleteRows(request, "direct_application_whatsapp_outbox", {
    application_id: `eq.${applicationId}`,
  });
  await deleteRows(request, "direct_application_email_outbox", {
    application_id: `eq.${applicationId}`,
  });
  const events = await readRows<IdRow>(request, "application_events", {
    application_id: `eq.${applicationId}`,
    select: "id",
  });
  const eventIds = events.map((event) => event.id);
  if (eventIds.length > 0) {
    const notifications = await readRows<IdRow>(request, "notifications", {
      application_event_id: inFilter(eventIds),
      select: "id",
    });
    const notificationIds = notifications.map((notification) => notification.id);
    if (notificationIds.length > 0) {
      await deleteRows(request, "notification_email_outbox", {
        notification_id: inFilter(notificationIds),
      });
      await deleteRows(request, "notifications", { id: inFilter(notificationIds) });
    }
    await deleteRows(request, "application_events", {
      application_id: `eq.${applicationId}`,
    });
  }
  await deleteRows(request, "applications", { id: `eq.${applicationId}` });
}

async function cleanupResumeFiles(
  request: APIRequestContext,
  candidateId: string,
): Promise<void> {
  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const resumes = await readRows<ResumeCleanupRow>(request, "resumes", {
    candidate_id: `eq.${candidateId}`,
    select: "id,storage_path",
  });
  for (const resume of resumes) {
    const { error: storageError } = await service.storage
      .from("private-resumes")
      .remove([resume.storage_path]);
    if (storageError) {
      throw new Error(`Local Storage cleanup failed: ${storageError.name}`);
    }
    await deleteRows(request, "resumes", { id: `eq.${resume.id}` });
  }
}

async function signIn(
  page: Page,
  audience: "candidate" | "employer",
  emailLabel: string,
  email: string,
  password: string,
  buttonName: string,
) {
  await page.goto(`/en/login?audience=${audience}`);
  await page.getByLabel(emailLabel).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  if (!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) return;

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

test("candidate uploads and attaches a CV; only the employer can download that application CV", async ({
  page,
  request,
}) => {
  test.skip(
    !isLocalSupabase || !isLocalApp || !serviceRoleKey,
    "This stateful journey runs only with a local Supabase stack and local app URL.",
  );
  test.setTimeout(180_000);

  const stamp = Date.now();
  const candidateEmail = `e2e-candidate-application-${stamp}@example.test`;
  const employerEmail = `e2e-resume-employer-${stamp}@example.test`;
  const otherEmail = `e2e-unrelated-employer-${stamp}@example.test`;
  const companySlug = `e2e-resume-company-${stamp}`;
  const jobSlug = `e2e-resume-role-${stamp}`;
  const sourceJobSlug = `e2e-source-role-${stamp}`;
  const phoneOnlyCompanySlug = `e2e-admin-phone-company-${stamp}`;
  const phoneOnlyJobSlug = `e2e-admin-phone-role-${stamp}`;
  const resumeFilename = `e2e-candidate-cv-${stamp}.pdf`;
  let candidateId: string | null = null;
  let employerId: string | null = null;
  let otherEmployerId: string | null = null;
  let companyId: string | null = null;
  let jobId: string | null = null;
  let sourceJobId: string | null = null;
  let phoneOnlyCompanyId: string | null = null;
  let phoneOnlyJobId: string | null = null;
  let candidateDataCleaned = true;

  try {
    candidateId = await createConfirmedUser(
      request,
      candidateEmail,
      candidatePassword,
      `E2E Candidate ${stamp}`,
    );
    employerId = await createConfirmedUser(
      request,
      employerEmail,
      employerPassword,
      `E2E Employer ${stamp}`,
    );
    otherEmployerId = await createConfirmedUser(
      request,
      otherEmail,
      otherPassword,
      `E2E Other Employer ${stamp}`,
    );
    // This legacy row must not grant employer contacts after the user selects
    // the employer account mode at sign-in.
    await insertRow<IdRow>(request, "candidate_profiles", {
      user_id: otherEmployerId,
    });

    const company = await insertRow<IdRow>(request, "companies", {
      name: `E2E Resume Company ${stamp}`,
      slug: companySlug,
      verification_status: "verified",
      profile_description:
        "A verified local employer profile. Contact: +90 548 850 53 09; member@example.test; Açık adres: 12 Example Sokak, Girne.",
      categories: ["Retail"],
      website: "https://example.test",
      source_profile_url: "https://isbulkibris.com/firmalar/e2e-resume-company",
      logo_url: "https://api.isbulkibris.com/api/employer/logo/2fbccd9f-9949-4297-bdcc-a951f0a759a3",
      phone: "+90 548 850 53 09",
      public_email: "member@example.test",
      address: "12 Example Sokak",
      municipality: "Girne",
    });
    companyId = company.id;
    await insertRow<IdRow>(request, "company_members", {
      company_id: companyId,
      user_id: employerId,
      membership_role: "owner",
      status: "active",
    });

    const now = new Date();
    const publishedAt = now.toISOString();
    const job = await insertRow<IdRow>(request, "jobs", {
      company_id: companyId,
      created_by: employerId,
      title: `E2E CV Application Role ${stamp}`,
      slug: jobSlug,
      summary:
        "A verified local role for the candidate CV application flow. Contact: +90 548 850 53 09; member@example.test; Açık adres: 12 Example Sokak, Girne.",
      description:
        "A synthetic listing used to verify candidate upload, application attachment, and employer-authorized download end to end. Daily duties include coordinating inventory. WhatsApp CV Başvuru: +90 548 850 53 09. E-posta: member@example.test. Açık adres: 12 Example Sokak, Girne.",
      requirements:
        "Synthetic test requirement. Contact: 0533 987 65 43; requirements@example.test; Address: 12 Example Sokak.",
      responsibilities:
        "Synthetic test responsibility. 0533 987 65 43; work@example.test; Full address: 12 Example Sokak.",
      job_type: "full_time",
      workplace_mode: "remote",
      district: "Lefkoşa",
      status: "published",
      reviewed_by: employerId,
      reviewed_at: publishedAt,
      published_at: publishedAt,
      expires_at: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      publication_source: "platform",
    });
    jobId = job.id;

    const sourceJobExpiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const sourceJob = await insertRow<IdRow>(request, "jobs", {
      company_id: companyId,
      created_by: null,
      title: `E2E Imported Contact Role ${stamp}`,
      slug: sourceJobSlug,
      summary:
        "An imported source listing keeps its public role information. Contact: 0533 987 65 43; source-member@example.test; Address: 12 Example Sokak.",
      description:
        "Imported role duties remain public. WhatsApp: 0533 987 65 43. E-mail: source-member@example.test. Açık adres: 12 Example Sokak, Girne.",
      requirements:
        "Imported role requirement remains public. Tel: 0533 987 65 43; source-requirements@example.test; Address: 12 Example Sokak.",
      responsibilities:
        "Imported role responsibilities remain public. 0533 987 65 43; source-work@example.test; Full address: 12 Example Sokak.",
      job_type: "full_time",
      workplace_mode: "on_site",
      district: "Girne",
      status: "published",
      reviewed_by: null,
      reviewed_at: null,
      published_at: publishedAt,
      expires_at: sourceJobExpiresAt,
      publication_source: "source_site",
    });
    sourceJobId = sourceJob.id;
    await insertRow<IdRow>(request, "job_source_imports", {
      job_id: sourceJobId,
      source: "isbulkibris",
      source_job_id: sourceJobId,
      source_published_at: publishedAt,
      source_expires_at: sourceJobExpiresAt,
    });

    // An administrator-managed, unverified-company listing with only a public
    // phone must accept the application and expose a candidate-led WhatsApp
    // handoff. This must not enqueue a paid WhatsApp Business API message.
    const phoneOnlyCompany = await insertRow<IdRow>(request, "companies", {
      name: `E2E Admin Phone Company ${stamp}`,
      slug: phoneOnlyCompanySlug,
      verification_status: "pending",
      profile_description: "Synthetic admin-managed company for the free WhatsApp CV handoff test.",
      categories: ["Retail"],
      phone: "+90 533 999 88 77",
      public_email: null,
    });
    phoneOnlyCompanyId = phoneOnlyCompany.id;
    const phoneOnlyJob = await insertRow<IdRow>(request, "jobs", {
      company_id: phoneOnlyCompanyId,
      created_by: employerId,
      title: `E2E Admin WhatsApp Handoff ${stamp}`,
      slug: phoneOnlyJobSlug,
      summary: "A synthetic admin-managed listing with a public telephone number and no e-mail destination.",
      description: "A synthetic listing to verify that candidates can finish CV delivery through their own WhatsApp app.",
      job_type: "full_time",
      workplace_mode: "on_site",
      district: "Girne",
      status: "published",
      admin_published: true,
      admin_application_delivery: false,
      reviewed_by: employerId,
      reviewed_at: publishedAt,
      published_at: publishedAt,
      expires_at: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      publication_source: "platform",
    });
    phoneOnlyJobId = phoneOnlyJob.id;

    await page.context().addCookies([
      { name: "ib_consent", value: "0:0", url: appUrl },
    ]);

    // Guests see the full public job information but no employer contacts.
    // The hidden contact fragments disappear without replacement text.
    await page.goto(`/en/jobs/${jobSlug}`);
    await expect(page.getByRole("heading", { name: `E2E CV Application Role ${stamp}` })).toBeVisible();
    await expect(page.locator(".job-detail-main")).toContainText("Daily duties include coordinating inventory.");
    await expect(page.locator(".job-detail-main")).toContainText("Synthetic test requirement.");
    await expect(page.locator(".job-detail-main")).toContainText("Synthetic test responsibility.");
    await expect(page.locator(".job-detail-company")).toHaveText(`E2E Resume Company ${stamp}`);
    await expect(page.locator(".job-detail-card")).toContainText("A verified local role for the candidate CV application flow.");
    await expect(page.locator(".job-detail-employer-logo")).toHaveCount(0);
    await expect(page.locator(".job-detail-employer-category")).toContainText("Retail");
    await expect(page.locator(".job-detail-page")).not.toContainText("+90 548 850 53 09");
    await expect(page.locator(".job-detail-page")).not.toContainText("0533 987 65 43");
    await expect(page.locator(".job-detail-page")).not.toContainText("member@example.test");
    await expect(page.locator(".job-detail-page")).not.toContainText("requirements@example.test");
    await expect(page.locator(".job-detail-page")).not.toContainText("work@example.test");
    await expect(page.locator(".job-detail-page")).not.toContainText("12 Example Sokak");
    await expect(page.locator(".job-detail-page")).not.toContainText("üyeler için gizlidir");
    await expect(page.locator(".job-detail-page")).not.toContainText("[Telefon");
    await expect(page.locator(".job-detail-company-card")).toBeVisible();
    await expect(page.locator(".job-detail-company-card")).toContainText("A verified local employer profile.");
    await expect(page.locator(".job-detail-company-card")).toContainText("Company location: Girne");
    await expect(page.locator('.job-detail-company-card a[href^="https://example.test"]')).toBeVisible();
    await expect(page.locator(".job-detail-company-card")).toContainText("example.test");
    await expect(page.locator(".job-detail-section--bullets")).toHaveCount(2);
    await expect(page.getByRole("heading", { name: "Join to view company contact details and apply" })).toBeVisible();
    await page.goto("/en/companies");
    await expect(page.locator(".company-directory-page")).toContainText(`E2E Resume Company ${stamp}`);
    await expect(page.locator(".company-directory-page")).not.toContainText("+90 548 850 53 09");
    await expect(page.locator(".company-directory-page")).not.toContainText("member@example.test");
    await expect(page.locator(".company-directory-page")).not.toContainText("12 Example Sokak");

    // Imported source jobs use the same public-data / private-contact boundary.
    await page.goto(`/en/jobs/${sourceJobSlug}`);
    await expect(page.getByRole("heading", { name: `E2E Imported Contact Role ${stamp}` })).toBeVisible();
    await expect(page.locator(".job-detail-main")).toContainText("Imported role duties remain public.");
    await expect(page.locator(".job-detail-main")).toContainText("Imported role requirement remains public.");
    await expect(page.locator(".job-detail-main")).toContainText("Imported role responsibilities remain public.");
    await expect(page.locator(".job-detail-company")).toContainText(`E2E Resume Company ${stamp}`);
    await expect(page.locator(".job-detail-company-card")).not.toContainText(`E2E Resume Company ${stamp}`);
    await expect(page.locator(".job-detail-company-card")).toContainText("A verified local employer profile.");
    await expect(page.locator(".job-detail-company-card")).toContainText("example.test");
    await expect(page.locator(".job-detail-employer-category")).toContainText("Retail");
    await expect(page.locator(".job-detail-employer-logo")).toBeVisible();
    await expect(page.locator(`a[href="https://isbulkibris.com/firmalar/e2e-resume-company"]`)).toBeVisible();
    await expect(page.locator(".job-detail-page")).not.toContainText("+90 548 850 53 09");
    await expect(page.locator(".job-detail-page")).not.toContainText("0533 987 65 43");
    await expect(page.locator(".job-detail-page")).not.toContainText("member@example.test");
    await expect(page.locator(".job-detail-page")).not.toContainText("source-member@example.test");
    await expect(page.locator(".job-detail-page")).not.toContainText("source-requirements@example.test");
    await expect(page.locator(".job-detail-page")).not.toContainText("source-work@example.test");
    await expect(page.locator(".job-detail-page")).not.toContainText("12 Example Sokak");
    await expect(page.locator(".job-detail-page")).not.toContainText("üyeler için gizlidir");
    await expect(page.locator(".job-detail-page")).not.toContainText("[Telefon");

    await signIn(page, "candidate", "Email address", candidateEmail, candidatePassword, "Candidate sign in");
    await expect(page).toHaveURL(/\/en\/profile\/dashboard/, { timeout: 20_000 });
    const candidateProfileRows = await readRows<IdRow>(request, "candidate_profiles", {
      user_id: `eq.${candidateId}`,
      select: "user_id",
    });
    expect(candidateProfileRows).toHaveLength(1);
    await page.goto("/en/companies");
    await expect(page.locator(".company-directory-page")).toContainText(`E2E Resume Company ${stamp}`);
    await expect(page.locator(".company-directory-page")).toContainText("+90 548 850 53 09");
    await expect(page.locator(".company-directory-page")).toContainText("member@example.test");
    await expect(page.locator(".company-directory-page")).toContainText("12 Example Sokak");

    // A candidate cannot submit an application until a CV is available.
    await page.goto(`/en/jobs/${jobSlug}`);
    await expect(page.locator(".job-application-resume-card--empty")).toBeVisible();
    await expect(page.locator(".job-application-submit")).toHaveCount(0);

    await page.goto("/en/profile/cvs");
    const resumeContents = Buffer.from("%PDF-1.4\nSynthetic CV fixture\n%%EOF\n", "ascii");
    await page.locator('input[name="resumeFile"]').setInputFiles({
      name: resumeFilename,
      mimeType: "application/pdf",
      buffer: resumeContents,
    });
    await page.getByRole("button", { name: "Upload CV" }).click();
    // Distinguish an upload/action failure from a stale server-rendered list.
    await expect(page.locator(".candidate-cv-success")).toContainText(
      "CV uploaded",
      { timeout: 20_000 },
    );
    const resumeItem = page.locator(".candidate-cv-list-item").filter({ hasText: resumeFilename });
    await expect(resumeItem).toBeVisible({ timeout: 20_000 });
    await expect(resumeItem.locator(".candidate-cv-status")).toHaveClass(
      /candidate-cv-status--uploaded/,
    );
    await expect(resumeItem.locator(".candidate-cv-status")).toHaveText("Uploaded");

    await page.goto(`/en/jobs/${sourceJobSlug}`);
    await expect(page.getByRole("heading", { name: `E2E Imported Contact Role ${stamp}` })).toBeVisible();
    await expect(page.locator(".job-detail-company-card")).toContainText("+90 548 850 53 09");
    await expect(page.locator(".job-detail-company-card")).toContainText("member@example.test");
    await expect(page.locator(".job-detail-company-card")).toContainText("12 Example Sokak, Girne");
    await expect(page.locator(".job-detail-company-card")).toContainText("A verified local employer profile.");
    await expect(page.locator(".job-detail-main")).toContainText("source-member@example.test");
    await expect(page.locator(".job-detail-main")).toContainText("Imported role requirement remains public.");
    await expect(page.locator(".job-detail-main")).toContainText("Imported role responsibilities remain public.");
    await expect(page.locator(".job-detail-main")).toContainText("Imported role duties remain public.");

    await page.goto(`/en/jobs/${jobSlug}`);
    await expect(page.getByRole("heading", { name: `E2E CV Application Role ${stamp}` })).toBeVisible();
    await expect(page.locator(".job-detail-company-card")).toContainText("+90 548 850 53 09");
    await expect(page.locator(".job-detail-company-card")).toContainText("member@example.test");
    await expect(page.locator(".job-detail-company-card")).toContainText("12 Example Sokak, Girne");
    await expect(page.locator(".job-detail-main")).toContainText("WhatsApp CV Başvuru: +90 548 850 53 09");
    await expect(page.locator(".job-detail-main")).toContainText("member@example.test");
    await expect(page.locator(".job-detail-main")).toContainText("12 Example Sokak, Girne");
    await expect(page.locator(".job-detail-section--bullets")).toHaveCount(2);
    await page.getByLabel("Cover letter (optional)").fill("I am applying with my selected CV.");
    await page.getByLabel("CV / résumé (required)").selectOption({ label: resumeFilename });
    await page.getByRole("button", { name: "Submit application" }).click();
    await expect(page.getByRole("heading", { name: "Application received" })).toBeVisible();
    await expect(page.locator(".job-application-form")).toHaveCount(0);
    await expect(page.locator(".job-application-transparency")).toHaveCount(0);
    await expect(page.locator(".job-application-confirmation-job")).toContainText(
      `E2E Resume Company ${stamp}`,
    );

    const confirmation = await page.locator(".job-application-confirmation").innerText();
    const applicationId = confirmation.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0];
    expect(applicationId).toBeTruthy();
    await expect(page.locator(".job-application-reference code")).toHaveText(applicationId!);
    await expect(page.locator(".job-application-confirmation-actions a")).toBeVisible();

    const savedApplications = await readRows<{
      candidate_id: string;
      cover_letter: string;
      resume_id: string | null;
    }>(request, "applications", {
      id: `eq.${applicationId}`,
      select: "candidate_id,cover_letter,resume_id",
    });
    expect(savedApplications).toHaveLength(1);
    expect(savedApplications[0]).toMatchObject({
      candidate_id: candidateId,
      cover_letter: "I am applying with my selected CV.",
    });
    const savedResumes = await readRows<IdRow>(request, "resumes", {
      candidate_id: `eq.${candidateId}`,
      original_filename: `eq.${resumeFilename}`,
      select: "id",
    });
    expect(savedResumes).toHaveLength(1);
    expect(savedApplications[0].resume_id).toBe(savedResumes[0].id);

    const submittedEvents = await readRows<IdRow>(request, "application_events", {
      application_id: `eq.${applicationId}`,
      event_type: "eq.submitted",
      select: "id",
    });
    expect(submittedEvents).toHaveLength(1);
    const queuedNotifications = await readRows<{ id: string; user_id: string }>(
      request,
      "notifications",
      {
        application_event_id: `eq.${submittedEvents[0].id}`,
        select: "id,user_id",
      },
    );
    expect(queuedNotifications.map((row) => row.user_id).sort()).toEqual(
      [candidateId as string, employerId as string].sort(),
    );
    const queuedEmails = await readRows<{ notification_id: string }>(
      request,
      "notification_email_outbox",
      {
        notification_id: inFilter(queuedNotifications.map((row) => row.id)),
        select: "notification_id",
      },
    );
    expect(queuedEmails.map((row) => row.notification_id).sort()).toEqual(
      queuedNotifications.map((row) => row.id).sort(),
    );

    // Phone-only admin listing: application commits, the private CV remains
    // owner-authorized, and the candidate gets an unverified manual handoff.
    await page.goto(`/en/jobs/${phoneOnlyJobSlug}`);
    await expect(page.getByRole("heading", { name: `E2E Admin WhatsApp Handoff ${stamp}` })).toBeVisible();
    await expect(page.locator(".job-detail-company-card")).toContainText("+90 533 999 88 77");
    await page.getByLabel("Cover letter (optional)").fill("I will send my CV through WhatsApp.");
    await page.getByLabel("CV / résumé (required)").selectOption({ label: resumeFilename });
    await page.getByRole("button", { name: "Submit application" }).click();
    await expect(page.getByRole("heading", { name: "Application received" })).toBeVisible();
    await expect(page.locator(".job-application-confirmation-next")).toContainText(
      "There is no application email for this listing",
    );
    const phoneHandoffLink = page.locator('.job-application-confirmation-actions a[href^="https://wa.me/"]');
    await expect(phoneHandoffLink).toBeVisible();
    const phoneHandoffUrl = new URL((await phoneHandoffLink.getAttribute("href"))!);
    expect(phoneHandoffUrl.hostname).toBe("wa.me");
    expect(phoneHandoffUrl.pathname).toBe("/905339998877");
    expect(phoneHandoffUrl.searchParams.get("text")).toContain("E2E Admin WhatsApp Handoff");
    const ownCvDownload = page.locator('.job-application-confirmation-actions a[href^="/api/resumes/"]');
    await expect(ownCvDownload).toBeVisible();

    const phoneConfirmation = await page.locator(".job-application-confirmation").innerText();
    const phoneApplicationId = phoneConfirmation.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0];
    expect(phoneApplicationId).toBeTruthy();
    const phoneApplications = await readRows<{
      candidate_id: string;
      resume_id: string | null;
    }>(request, "applications", {
      id: `eq.${phoneApplicationId}`,
      select: "candidate_id,resume_id",
    });
    expect(phoneApplications).toHaveLength(1);
    expect(phoneApplications[0].candidate_id).toBe(candidateId);
    expect(phoneApplications[0].resume_id).toBe(savedResumes[0].id);
    expect(await readRows<IdRow>(request, "direct_application_email_outbox", {
      application_id: `eq.${phoneApplicationId}`,
      select: "id",
    })).toHaveLength(0);
    expect(await readRows<IdRow>(request, "direct_application_whatsapp_outbox", {
      application_id: `eq.${phoneApplicationId}`,
      select: "id",
    })).toHaveLength(0);

    await page.goto("/en/profile/dashboard");
    const phoneApplicationCard = page.locator(".candidate-application-card").filter({
      hasText: `E2E Admin WhatsApp Handoff ${stamp}`,
    });
    await expect(phoneApplicationCard.locator('[data-delivery-state="candidate_action_required"]')).toBeVisible();
    await expect(phoneApplicationCard.locator('a[href^="https://wa.me/905339998877"]')).toBeVisible();
    await expect(phoneApplicationCard.locator('a[href^="/api/resumes/"]')).toBeVisible();
    await expect(phoneApplicationCard).toContainText("Opening WhatsApp does not mean your CV was sent");

    // An employer account without a company membership cannot view contacts
    // on another employer's job listing.
    await page.context().clearCookies();
    await page.context().addCookies([
      { name: "ib_consent", value: "0:0", url: appUrl },
    ]);
    await signIn(page, "employer", "Account email address", otherEmail, otherPassword, "Employer sign in");
    await expect(page).toHaveURL(/\/en\/company\/(dashboard|new)/, { timeout: 20_000 });
    await page.goto("/en/companies");
    await expect(page.locator(".company-directory-page")).toContainText(`E2E Resume Company ${stamp}`);
    await expect(page.locator(".company-directory-page")).not.toContainText("+90 548 850 53 09");
    await expect(page.locator(".company-directory-page")).not.toContainText("member@example.test");
    await expect(page.locator(".company-directory-page")).not.toContainText("12 Example Sokak");
    await page.goto(`/en/jobs/${sourceJobSlug}`);
    await expect(page.locator(".job-detail-company-card")).not.toContainText("+90 548 850 53 09");
    await expect(page.locator(".job-application-form")).toHaveCount(0);
    await expect(page.locator(".job-detail-company-card")).not.toContainText("member@example.test");
    await expect(page.locator(".job-detail-company-card")).not.toContainText("12 Example Sokak, Girne");

    await page.context().clearCookies();
    await page.context().addCookies([
      { name: "ib_consent", value: "0:0", url: appUrl },
    ]);
    await signIn(page, "employer", "Account email address", employerEmail, employerPassword, "Employer sign in");
    await expect(page).toHaveURL(/\/en\/company\/(dashboard|new)/, {
      timeout: 20_000,
    });
    await page.goto("/en/companies");
    await expect(page.locator(".company-directory-page")).toContainText(`E2E Resume Company ${stamp}`);
    await expect(page.locator(".company-directory-page")).not.toContainText("+90 548 850 53 09");
    await expect(page.locator(".company-directory-page")).not.toContainText("member@example.test");
    await expect(page.locator(".company-directory-page")).not.toContainText("12 Example Sokak");
    await page.goto(`/en/jobs/${sourceJobSlug}`);
    await expect(page.locator(".job-application-form")).toHaveCount(0);
    await expect(page.locator(".job-detail-company-card")).not.toContainText("+90 548 850 53 09");
    await expect(page.locator(".job-detail-company-card")).not.toContainText("member@example.test");
    await expect(page.locator(".job-detail-company-card")).not.toContainText("12 Example Sokak, Girne");

    await page.goto(`/en/company/dashboard/applications/${applicationId}`);
    await expect(page.getByRole("heading", { name: `E2E CV Application Role ${stamp}` })).toBeVisible();
    await expect(
      page.getByText("I am applying with my selected CV.", { exact: true }),
    ).toBeVisible();
    const resumeLink = page.locator(`a[href*="/api/resumes/"][href*="applicationId=${applicationId}"]`);
    await expect(resumeLink).toBeVisible();
    const resumeHref = await resumeLink.getAttribute("href");
    expect(resumeHref).toBeTruthy();
    const fileResponse = await page.request.get(
      new URL(resumeHref as string, appUrl).toString(),
      { timeout: 15_000 },
    );
    expect(fileResponse.status()).toBe(200);
    expect(fileResponse.headers()["content-type"]).toContain("application/pdf");
    expect(await fileResponse.body()).toEqual(resumeContents);

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      resumeLink.click(),
    ]);
    expect(download.suggestedFilename()).toBe(resumeFilename);

    await page.context().clearCookies();
    await page.context().addCookies([
      { name: "ib_consent", value: "0:0", url: appUrl },
    ]);
    await signIn(page, "employer", "Account email address", otherEmail, otherPassword, "Employer sign in");
    await expect(page).toHaveURL(/\/en\/company\/(dashboard|new)/, {
      timeout: 20_000,
    });
    const denied = await page.goto(new URL(resumeHref as string, appUrl).toString());
    expect(denied?.status()).toBe(403);
  } finally {
    if (candidateId && (jobId || phoneOnlyJobId)) {
      try {
        const allApplicationJobIds = [jobId, phoneOnlyJobId].filter(
          (value): value is string => value !== null,
        );
        const applications = await readRows<IdRow>(request, "applications", {
          candidate_id: `eq.${candidateId}`,
          job_id: inFilter(allApplicationJobIds),
          select: "id",
        });
        for (const application of applications) {
          await cleanupApplication(request, application.id);
        }
      } catch {
        candidateDataCleaned = false;
        console.error("Synthetic application cleanup failed.");
      }
    }
    if (candidateId) {
      try {
        await cleanupResumeFiles(request, candidateId);
      } catch {
        candidateDataCleaned = false;
        console.error("Synthetic resume cleanup failed; candidate account retained for retry.");
      }
    }
    if (sourceJobId) {
      try {
        await deleteRows(request, "job_source_imports", { job_id: `eq.${sourceJobId}` });
        await deleteRows(request, "jobs", { id: `eq.${sourceJobId}` });
      } catch {
        console.error("Synthetic source job cleanup failed.");
      }
    }
    if (phoneOnlyJobId) {
      try {
        await deleteRows(request, "jobs", { id: `eq.${phoneOnlyJobId}` });
      } catch {
        console.error("Synthetic admin phone-only job cleanup failed.");
      }
    }
    if (jobId) {
      try {
        await deleteRows(request, "jobs", { id: `eq.${jobId}` });
      } catch {
        console.error("Synthetic job cleanup failed.");
      }
    }
    if (phoneOnlyCompanyId) {
      try {
        await deleteRows(request, "companies", { id: `eq.${phoneOnlyCompanyId}` });
      } catch {
        console.error("Synthetic admin phone company cleanup failed.");
      }
    }
    if (companyId) {
      try {
        await deleteRows(request, "company_members", { company_id: `eq.${companyId}` });
        await deleteRows(request, "companies", { id: `eq.${companyId}` });
      } catch {
        console.error("Synthetic company cleanup failed.");
      }
    }
    if (candidateId && candidateDataCleaned) await deleteTestUser(request, candidateId);
    if (employerId) await deleteTestUser(request, employerId);
    if (otherEmployerId) await deleteTestUser(request, otherEmployerId);
  }
});