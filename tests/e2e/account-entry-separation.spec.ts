import { expect, test } from "@playwright/test";

test.describe("candidate and employer entry separation", () => {
  test("the unqualified sign-in route requires an explicit workspace choice", async ({ page }) => {
    await page.goto("/en/login");

    await expect(page.getByRole("heading", {
      name: "Which workspace do you want to sign in to?",
    })).toBeVisible();
    await expect(page.getByTestId("account-entry-login-candidate")).toHaveAttribute(
      "href",
      /\/candidate\/login$/,
    );
    await expect(page.getByTestId("account-entry-login-employer")).toHaveAttribute(
      "href",
      /\/employer\/login$/,
    );
    await expect(page.locator(".editorial-form")).toHaveCount(0);
  });

  test("the unqualified registration route shows independent candidate and employer journeys", async ({ page }) => {
    await page.goto("/en/register");

    await expect(page.getByRole("heading", {
      name: "Which workspace would you like to join?",
    })).toBeVisible();
    await expect(page.getByTestId("account-entry-register-candidate")).toHaveAttribute(
      "href",
      /\/candidate\/register$/,
    );
    await expect(page.getByTestId("account-entry-register-employer")).toHaveAttribute(
      "href",
      /\/employer\/register$/,
    );
    await expect(page.locator(".editorial-form")).toHaveCount(0);
  });

  test("candidate sign-in stays within candidate authentication", async ({ page }) => {
    await page.goto("/en/candidate/login");

    await expect(page.locator('[data-testid="auth-audience-context"][data-audience="candidate"]')).toBeVisible();
    await expect(page.locator(".site-header")).toHaveCount(0);
    await expect(page.locator(".editorial-form a[href$='/candidate/register']")).toBeVisible();
    await expect(page.locator(".editorial-form a[href$='/employer/login']")).toHaveCount(0);
    await expect(page.locator(".editorial-form a[href$='/employer/register']")).toHaveCount(0);
  });

  test("employer sign-in stays within employer authentication", async ({ page }) => {
    await page.goto("/en/employer/login");

    await expect(page.locator('[data-testid="auth-audience-context"][data-audience="employer"]')).toBeVisible();
    await expect(page.locator(".site-header")).toHaveCount(0);
    await expect(page.locator(".editorial-form a[href$='/employer/register']")).toBeVisible();
    await expect(page.locator(".editorial-form a[href$='/candidate/login']")).toHaveCount(0);
    await expect(page.locator(".editorial-form a[href$='/candidate/register']")).toHaveCount(0);
  });

  test("legacy audience query URLs resolve to the fixed workspace routes", async ({ page }) => {
    await page.goto("/en/login?audience=employer");
    await expect(page).toHaveURL(/\/en\/employer\/login$/);

    await page.goto("/en/register?audience=candidate");
    await expect(page).toHaveURL(/\/en\/candidate\/register$/);
  });
});
