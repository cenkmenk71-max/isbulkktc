import { expect, test } from "@playwright/test";

const responsiveRoutes = [
  "/",
  "/jobs",
  "/companies",
  "/freelance",
  "/packages",
  "/login",
  "/register",
  "/forgot-password",
  "/contact",
] as const;

/**
 * Cover the actual CSS change points as well as common phone/tablet widths.
 * 980px and 1024px are intentional: iOS "Request Desktop Website" and narrow
 * browser windows can use a desktop layout viewport on a physical phone.
 */
const responsiveWidths = [
  320, 359, 360, 375, 390, 393, 412, 430, 480, 540, 640, 740, 741, 768,
  820, 900, 980, 1024, 1060, 1061, 1120, 1200, 1201, 1280, 1440, 1600, 1920,
] as const;

function watchBrowserAssets(page: import("@playwright/test").Page) {
  const events: string[] = [];
  const matches = (url: string) =>
    /\.css(?:[?#]|$)|\/_next\/image|isbul-logo-mark|Girne|Gazimağusa|güzelyurt|iskele|lefkoşa|lefke/i.test(url);

  const onFailed = (request: import("@playwright/test").Request) => {
    if (matches(request.url())) {
      events.push(`request-failed ${request.url()} :: ${request.failure()?.errorText ?? "unknown"}`);
    }
  };
  const onResponse = (response: import("@playwright/test").Response) => {
    if (matches(response.url())) {
      events.push(
        `response ${response.status()} ${response.headers()["content-type"] ?? "no-content-type"} ${response.url()}`,
      );
    }
  };

  page.on("requestfailed", onFailed);
  page.on("response", onResponse);

  return {
    events,
    async snapshot(label: string) {
      const dom = await page.evaluate(() => {
        const describeImage = (image: HTMLImageElement) => {
          const style = getComputedStyle(image);
          const rect = image.getBoundingClientRect();
          return {
            className: image.className,
            src: image.getAttribute("src"),
            currentSrc: image.currentSrc,
            complete: image.complete,
            naturalWidth: image.naturalWidth,
            naturalHeight: image.naturalHeight,
            display: style.display,
            visibility: style.visibility,
            opacity: style.opacity,
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          };
        };

        const stylesheets = Array.from(document.styleSheets).map((sheet) => {
          try {
            return {
              href: sheet.href,
              disabled: sheet.disabled,
              rules: sheet.cssRules.length,
              sample: Array.from(sheet.cssRules)
                .filter((rule) => /brand-waveform|home-hero-slide--secondary/.test(rule.cssText))
                .slice(0, 8)
                .map((rule) => rule.cssText.slice(0, 500)),
            };
          } catch (error) {
            return { href: sheet.href, error: String(error) };
          }
        });

        const stylesheetLinks = Array.from(
          document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
        ).map((link) => ({
          href: link.href,
          media: link.media,
          disabled: link.disabled,
          hasSheet: Boolean(link.sheet),
        }));

        const images = Array.from(document.images)
          .filter((image) =>
            /brand-waveform|home-hero-slide/.test(image.className),
          )
          .map(describeImage);

        const cssResources = performance
          .getEntriesByType("resource")
          .filter((entry) => /\.css(?:[?#]|$)/i.test(entry.name))
          .map((entry) => entry.name);

        return {
          href: location.href,
          readyState: document.readyState,
          viewport: { width: innerWidth, height: innerHeight },
          stylesheets,
          stylesheetLinks,
          cssResources,
          images,
        };
      });

      console.error(
        "[mobile-browser-asset-diagnostic]",
        JSON.stringify({ label, events, dom }),
      );
    },
    dispose() {
      page.off("requestfailed", onFailed);
      page.off("response", onResponse);
    },
  };
}

async function waitForBrandStyles(
  page: import("@playwright/test").Page,
  context: string,
  watcher: ReturnType<typeof watchBrowserAssets>,
) {
  const logo = page.locator(".header-brand .brand-waveform").first();
  try {
    await expect(logo, `${context}: visible brand mark`).toBeVisible();
    await expect(logo, `${context}: block-level brand mark`).toHaveCSS("display", "block");
    await expect
      .poll(
        () => logo.evaluate((image) => (image as HTMLImageElement).naturalWidth),
        { timeout: 20_000, message: `${context}: brand image must decode` },
      )
      .toBeGreaterThan(0);
  } catch (error) {
    await watcher.snapshot(context);
    throw error;
  }
}

test("mobile and desktop-request layouts never clip the page or shared header", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const watcher = watchBrowserAssets(page);

  // Run the exhaustive breakpoint sweep on the homepage, jobs and the
  // directory page changed by this PR. Other routes still receive a compact
  // phone/tablet/desktop smoke matrix. Repeating all 27 widths on all nine
  // routes across three browser engines exceeded the CI test's 240s budget
  // without adding meaningful breakpoint coverage.
  const exhaustiveRoutes = new Set(["/", "/jobs", "/companies"]);
  const smokeWidths = [320, 390, 430, 740, 980, 1201, 1920] as const;

  for (const route of responsiveRoutes) {
    const response = await page.goto(route, { waitUntil: "domcontentloaded" });
    const host = new URL(page.url()).hostname;
    if (["localhost", "127.0.0.1", "::1"].includes(host)) {
      const responseHeaders = response?.headers() ?? {};
      expect(
        responseHeaders["strict-transport-security"],
        `${route}: local HTTP must never teach the browser HSTS`,
      ).toBeUndefined();
      const localCsp = responseHeaders["content-security-policy"] ?? "";
      expect(
        localCsp,
        `${route}: local HTTP must retain the baseline defensive CSP`,
      ).toMatch(/default-src 'self'/i);
      expect(
        localCsp,
        `${route}: local HTTP CSP must not upgrade relative assets to HTTPS`,
      ).not.toMatch(/(?:^|;\s*)upgrade-insecure-requests(?:\s*;|\s*$)/i);
    }
    await waitForBrandStyles(page, `responsive ${route}`, watcher);
    await expect(page.locator("main")).toBeVisible();

    const widths = exhaustiveRoutes.has(route) ? responsiveWidths : smokeWidths;
    for (const width of widths) {
      // Short and tall mobile heights exercise both address-bar and landscape
      // layouts. Desktop widths use a conventional viewport height.
      const height = width <= 740 ? 844 : width <= 1024 ? 768 : 900;
      await page.setViewportSize({ width, height });
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
      );

      const metrics = await page.evaluate(() => {
        const root = document.documentElement;
        const header = document.querySelector<HTMLElement>(".header-inner");
        const brand = document.querySelector<HTMLElement>(".header-brand");
        const actions = document.querySelector<HTMLElement>(".header-actions");
        const brandRect = brand?.getBoundingClientRect();
        const actionsRect = actions?.getBoundingClientRect();
        const overflowNodes =
          root.scrollWidth > root.clientWidth + 1
            ? Array.from(document.body.querySelectorAll<HTMLElement>("*"))
                .map((element) => {
                  const rect = element.getBoundingClientRect();
                  const style = getComputedStyle(element);
                  return {
                    tag: element.tagName.toLowerCase(),
                    id: element.id,
                    className:
                      typeof element.className === "string"
                        ? element.className.slice(0, 100)
                        : "",
                    left: Math.round(rect.left),
                    right: Math.round(rect.right),
                    width: Math.round(rect.width),
                    scrollWidth: element.scrollWidth,
                    clientWidth: element.clientWidth,
                    display: style.display,
                    position: style.position,
                    overflowX: style.overflowX,
                    text: (element.innerText ?? "").replace(/\\s+/g, " ").slice(0, 70),
                  };
                })
                .filter(
                  (element) =>
                    element.display !== "none" &&
                    element.width > 0 &&
                    (element.right > root.clientWidth + 1 || element.left < -1),
                )
                .sort((a, b) => b.right - a.right)
                .slice(0, 12)
            : [];
        const headerChildren = header
          ? Array.from(header.children).map((element) => {
              const rect = element.getBoundingClientRect();
              return {
                tag: element.tagName.toLowerCase(),
                className: (element as HTMLElement).className,
                left: Math.round(rect.left),
                right: Math.round(rect.right),
                width: Math.round(rect.width),
                scrollWidth: (element as HTMLElement).scrollWidth,
                clientWidth: (element as HTMLElement).clientWidth,
              };
            })
          : [];

        return {
          viewport: root.clientWidth,
          document: root.scrollWidth,
          body: document.body.scrollWidth,
          headerClient: header?.clientWidth ?? 0,
          headerScroll: header?.scrollWidth ?? 0,
          brandLeft: brandRect?.left ?? 0,
          brandRight: brandRect?.right ?? 0,
          actionsLeft: actionsRect?.left ?? 0,
          actionsRight: actionsRect?.right ?? 0,
          overflowNodes,
          headerChildren,
        };
      });

      const label = `${route} at ${width}px`;
      const overflowDebug = JSON.stringify(metrics.overflowNodes);
      expect(
        metrics.document,
        `${label}: document horizontal overflow; offenders=${overflowDebug}`,
      ).toBeLessThanOrEqual(metrics.viewport);
      expect(metrics.body, `${label}: body horizontal overflow`).toBeLessThanOrEqual(
        metrics.viewport,
      );
      expect(
        metrics.headerScroll,
        `${label}: header content is clipped; children=${JSON.stringify(metrics.headerChildren)}`,
      ).toBeLessThanOrEqual(metrics.headerClient + 1);
      if (width <= 430) {
        const compactCta = await page.evaluate(() => {
          const actions = document.querySelector<HTMLElement>(".header-actions");
          const signOut = actions?.querySelector<HTMLElement>(":scope > form.header-signout");
          const primary = actions?.querySelector<HTMLElement>(":scope > .header-post");
          const cta = signOut ?? primary;
          return cta ? getComputedStyle(cta).display : "missing";
        });
        expect(compactCta, `${label}: registration/sign-out must remain in the mobile menu`).toBe("none");
        await expect(page.locator("#mobile-primary-navigation .mobile-nav-primary")).toHaveCount(1);
      }
      expect(metrics.brandLeft, `${label}: brand leaves the viewport`).toBeGreaterThanOrEqual(-1);
      expect(metrics.brandRight, `${label}: brand/action overlap`).toBeLessThanOrEqual(
        metrics.actionsLeft + 1,
      );
      expect(metrics.actionsRight, `${label}: header actions leave the viewport`).toBeLessThanOrEqual(
        metrics.viewport + 1,
      );
    }
  }
  const upgradedLocalAssets = watcher.events.filter((event) =>
    /https:\/\/localhost(?::\d+)?\//i.test(event),
  );
  expect(
    upgradedLocalAssets,
    "local stylesheets/images must not be upgraded to HTTPS by HSTS or CSP",
  ).toEqual([]);
  watcher.dispose();
});

test("mobile header logo is singular and stable; short landscape navigation remains reachable", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const watcher = watchBrowserAssets(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login", { waitUntil: "load" });

  const logo = page.locator(".header-brand .brand-waveform");
  await expect(logo).toHaveCount(1);
  await waitForBrandStyles(page, "login header", watcher);
  await expect(logo).toBeVisible();
  await expect(page.locator(".header-brand .brand-lockup")).toHaveCSS(
    "animation-name",
    "none",
  );

  const isNativeMobileProject = ["chromium-mobile", "webkit-mobile"].includes(
    test.info().project.name,
  );
  if (isNativeMobileProject) {
    const pointerProfile = await page.evaluate(() => ({
      hover: window.matchMedia("(hover: hover)").matches,
      fine: window.matchMedia("(pointer: fine)").matches,
      coarse: window.matchMedia("(pointer: coarse)").matches,
    }));
    expect(pointerProfile).toEqual({ hover: false, fine: false, coarse: true });
  }

  const menuButton = page.locator(".mobile-menu-button");
  const mobileNavigation = page.locator("#mobile-primary-navigation");
  await expect(menuButton).toBeVisible();

  const touchTarget = await menuButton.boundingBox();
  expect(touchTarget?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(touchTarget?.height ?? 0).toBeGreaterThanOrEqual(44);

  await menuButton.click();
  await expect(mobileNavigation).toBeVisible();

  if (isNativeMobileProject) {
    // Let hydration and the lazy effect settle. Touch browsers should retain
    // native scrolling and never download/activate the desktop motion layer.
    await page.waitForTimeout(1200);
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.documentElement.classList.contains("motion-ready"),
        ),
      )
      .toBe(false);
  }

  // A phone held horizontally has little vertical space. The menu must become
  // its own scroll area, and the final registration/account links must remain
  // reachable rather than falling below the physical viewport.
  await page.setViewportSize({ width: 844, height: 390 });
  const landscapeMenu = await mobileNavigation.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      top: rect.top,
      bottom: rect.bottom,
      height: rect.height,
      maxHeight: Number.parseFloat(getComputedStyle(element).maxHeight),
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
    };
  });
  expect(landscapeMenu.bottom).toBeLessThanOrEqual(391);
  expect(landscapeMenu.maxHeight).toBeLessThanOrEqual(310);
  expect(landscapeMenu.height).toBeLessThanOrEqual(landscapeMenu.maxHeight + 1);

  const lastNavigationLink = mobileNavigation.locator("a").last();
  await lastNavigationLink.scrollIntoViewIfNeeded();
  await expect(lastNavigationLink).toBeVisible();

  await menuButton.click();
  await page.setViewportSize({ width: 1201, height: 390 });
  await expect(page.locator(".desktop-nav")).toBeVisible();
  await expect(menuButton).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    )
    .toBe(true);
  watcher.dispose();
});

test("compact mobile homepage uses one immediately visible hero frame", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const watcher = watchBrowserAssets(page);
  for (const width of [320, 360, 390, 412, 430, 540, 640, 740]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/", { waitUntil: "load" });

    const slides = await page.locator(".home-hero-slide").evaluateAll((images) =>
      images.map((image) => ({
        district: (image as HTMLImageElement).dataset.homeHeroPhoto,
        isPrimary: image.classList.contains("home-hero-slide--primary"),
        isSecondary: image.classList.contains("home-hero-slide--secondary"),
        display: getComputedStyle(image).display,
        opacity: getComputedStyle(image).opacity,
        animationName: getComputedStyle(image).animationName,
        loading: (image as HTMLImageElement).loading,
      })),
    );

    expect(slides).toHaveLength(6);
    expect(slides[0]).toMatchObject({
      district: "girne",
      isPrimary: true,
      isSecondary: false,
      display: "block",
      opacity: "1",
      animationName: "none",
      loading: "eager",
    });
    if (slides.some((slide) => slide.display !== "none" && slide.isSecondary)) {
      await watcher.snapshot(`hero at ${width}px`);
    }
    for (const slide of slides.slice(1)) {
      expect(slide.isSecondary, `${slide.district} must have the secondary hero role`).toBe(true);
      expect(slide.display, `${slide.district} must not occupy the mobile hero`).toBe("none");
      expect(slide.animationName).toBe("none");
      expect(slide.loading, `${slide.district} must be lazy loaded on compact screens`).toBe("lazy");
    }

    const metrics = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(metrics.scrollWidth, `mobile hero overflow at ${width}px`).toBeLessThanOrEqual(
      metrics.width,
    );

    const heroCopy = await page
      .locator(".home-page .hero-copy h1 .hero-title-line")
      .first()
      .evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          opacity: style.opacity,
          animationName: style.animationName,
          transform: style.transform,
        };
      });
    expect(heroCopy, `hero copy must be stable on mobile at ${width}px`).toEqual({
      opacity: "1",
      animationName: "none",
      transform: "none",
    });
  }
  watcher.dispose();
});
