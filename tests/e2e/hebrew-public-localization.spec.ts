import { expect, test } from "@playwright/test";

const publicPages = [
  {
    path: "/he",
    selector: "#home-title",
    heading: "משרות בצפון קפריסין",
  },
  {
    path: "/he/jobs",
    selector: ".jobs-hero h1",
    heading: "מצאו את התפקיד הבא שלכם.",
  },
  {
    path: "/he/companies",
    selector: ".company-directory-hero-copy h1",
    heading: "מצאו את החברה שאתם מחפשים.",
  },
  {
    path: "/he/packages",
    selector: "#packages-title",
    heading: "בחרו את חבילת המשרות המתאימה לחברה שלכם.",
  },
] as const;

test("Hebrew public pages render translated copy with RTL direction on mobile", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });

  for (const route of publicPages) {
    await page.goto(route.path);

    await expect(page.locator("html")).toHaveAttribute("lang", "he");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator(route.selector)).toContainText(route.heading);

    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
  }
});
