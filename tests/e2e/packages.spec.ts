import { expect, test } from "@playwright/test";

const locales = [
  {
    path: "/tr/packages",
    locale: "tr",
    direction: "ltr",
    title: "Firmanız için en uygun ilan paketini seçin.",
    removedCatalog: "İlan yayınlama hakları",
  },
  {
    path: "/en/packages",
    locale: "en",
    direction: "ltr",
    title: "Choose the right job package for your company.",
    removedCatalog: "Job posting rights",
  },
  {
    path: "/ru/packages",
    locale: "ru",
    direction: "ltr",
    title: "Выберите подходящий пакет вакансий для вашей компании.",
    removedCatalog: "Права на публикацию вакансий",
  },
  {
    path: "/el/packages",
    locale: "el",
    direction: "ltr",
    title: "Επιλέξτε το κατάλληλο πακέτο αγγελιών για την εταιρεία σας.",
    removedCatalog: "Δικαιώματα δημοσίευσης θέσεων",
  },
  {
    path: "/fa/packages",
    locale: "fa",
    direction: "rtl",
    title: "بسته آگهی شغلی مناسب برای شرکت خود انتخاب کنید.",
    removedCatalog: "حقوق انتشار آگهی شغلی",
  },
  {
    path: "/de/packages",
    locale: "de",
    direction: "ltr",
    title: "Wählen Sie das passende Stellenanzeigen-Paket für Ihr Unternehmen.",
    removedCatalog: "Rechte für Stellenanzeigen",
  },
  {
    path: "/he/packages",
    locale: "he",
    direction: "rtl",
    title: "בחרו את חבילת המשרות המתאימה לחברה שלכם.",
    removedCatalog: "זכויות פרסום משרות",
  },
];

test("package proposals and the interactive vending machine are public", async ({
  page,
}) => {
  test.setTimeout(180_000);
  for (const copy of locales) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(copy.path);

    await expect(page.locator("html")).toHaveAttribute("lang", copy.locale);
    await expect(page.locator("html")).toHaveAttribute("dir", copy.direction);
    await expect(page.locator(".packages-hero-image")).toHaveAttribute(
      "fetchpriority",
      "high",
    );
    await expect(
      page.getByRole("heading", { level: 1, name: copy.title }),
    ).toBeVisible();
    await expect(page.locator(".packages-vend-copy h2")).toBeVisible();
    // The below-fold Three.js scene must not mount on the initial page load.
    // The lightweight package content and controls remain server-rendered.
    await expect(page.locator(".packages-vend-stage")).toHaveAttribute(
      "data-scene-started",
      "false",
    );
    await expect(page.locator(".packages-vend-canvas")).toHaveCount(0);
    await expect(page.locator(".package-proposal-status")).toHaveCount(0);
    await expect(page.locator(".package-proposal-prices")).toHaveCount(3);
    await expect(page.locator(".packages-vend-stage")).toBeVisible();

    // The database-backed "job posting rights" catalog was removed; only the
    // static proposal grid and the interactive machine remain.
    await expect(
      page.locator('section[aria-labelledby="package-catalog-title"]'),
    ).toHaveCount(0);
    await expect(page.locator(".package-catalog-empty")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { level: 2, name: copy.removedCatalog }),
    ).toHaveCount(0);
  }

  await page.goto("/packages");
  const machine = page.locator(".packages-vend-stage");
  const fallback = page.locator(".packages-vend-fallback");
  const canvas = page.locator(".packages-vend-canvas canvas");

  // Prove the heavy 3D scene is deferred until the visitor approaches it.
  await expect(machine).toHaveAttribute("data-scene-started", "false");
  await expect(page.locator(".packages-vend-canvas")).toHaveCount(0);
  await machine.scrollIntoViewIfNeeded();
  await expect(machine).toHaveAttribute("data-scene-started", "true");

  // Both paths are valid: render the machine where WebGL 2 is supported, and
  // provide fully working package controls if the browser/GPU cannot create it.
  await expect
    .poll(async () => (await fallback.isVisible()) || (await canvas.isVisible()), {
      timeout: 20_000,
    })
    .toBe(true);

  if (await fallback.isVisible()) {
    await expect(page.locator(".packages-vend-fallback-controls button")).toHaveCount(4);
    await page.locator(".packages-vend-fallback-controls button").nth(1).click();
    await expect(machine).toHaveAttribute("data-selected-package", "growth");
    // Panel opening is driven by the 3D frame loop; software renderers need slack.
    await expect(page.locator(".vend-panel")).toBeVisible({ timeout: 15_000 });
  } else {
    await expect(
      page.locator(".packages-vend-accessible-controls button"),
    ).toHaveCount(5);
    await expect(canvas).toBeVisible();

    // A visible stage or hidden accessibility buttons do not prove the WebGL
    // scene rendered. Sample the actual canvas framebuffer for non-uniform pixels.
    // Do not call canvas.getContext() here: probing before React Three Fiber
    // mounts its renderer would create the context first, without
    // preserveDrawingBuffer, and every later readback would be blank.
    await page.waitForFunction(
      () => {
        const canvasElement = document.querySelector<HTMLCanvasElement>(
          ".packages-vend-canvas canvas",
        );
        if (
          !canvasElement ||
          canvasElement.width < 32 ||
          canvasElement.height < 32
        ) {
          return false;
        }

        // Downsample the preserved WebGL output to a tiny 32x32 probe. This verifies
        // real non-uniform pixels without allocating a full-resolution framebuffer copy
        // on every poll (which can be tens of megabytes on HiDPI displays).
        const probe = document.createElement("canvas");
        probe.width = 32;
        probe.height = 32;
        const context = probe.getContext("2d");
        if (!context) return false;
        context.drawImage(canvasElement, 0, 0, probe.width, probe.height);
        const pixels = context.getImageData(0, 0, probe.width, probe.height).data;
        const colors = new Set<string>();
        for (let offset = 0; offset < pixels.length; offset += 4) {
          colors.add(`${pixels[offset]},${pixels[offset + 1]},${pixels[offset + 2]}`);
        }
        return colors.size > 10;
      },
      undefined,
      { polling: 250, timeout: 30_000 },
    );

    await page.locator(".packages-vend-accessible-controls button").nth(1).focus();
    await page.keyboard.press("Enter");
    await expect(machine).toHaveAttribute("data-selected-package", "growth");

    await page.locator(".packages-vend-accessible-controls button").last().focus();
    await page.keyboard.press("Enter");
    await expect(machine).toHaveAttribute("data-duration", "1");
  }
});


test("package pricing opens an external request with the selected term when WebGL 2 is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value: function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        if (type === "webgl2") return null;
        return Reflect.apply(originalGetContext, this, [type, ...args]);
      },
    });
  });

  await page.goto("/packages");
  const machine = page.locator(".packages-vend-stage");
  await machine.scrollIntoViewIfNeeded();
  await expect(page.locator(".packages-vend-fallback")).toBeVisible({
    timeout: 20_000,
  });
  await page.locator(".packages-vend-fallback-controls button").nth(1).click();
  await expect(machine).toHaveAttribute("data-selected-package", "growth");
  await expect(page.locator(".vend-panel")).toBeVisible({ timeout: 15_000 });

  const requestForm = page.locator(".vend-panel-package-request");
  const whatsappButton = requestForm.locator('button[name="channel"][value="whatsapp"]');
  const emailButton = requestForm.locator('button[name="channel"][value="email"]');
  await expect(whatsappButton).toBeVisible();
  await expect(emailButton).toBeVisible();
  await expect(requestForm.locator('input[name="packageCode"]')).toHaveValue("buyume");
  await expect(requestForm.locator('input[name="durationDays"]')).toHaveValue("30");
  await expect(requestForm.locator('input[name="locale"]')).toHaveValue("tr");

  let openedUrl = "";
  await page.route("https://wa.me/**", async (route) => {
    openedUrl = route.request().url();
    await route.fulfill({ status: 200, contentType: "text/html", body: "WhatsApp request captured." });
  });
  await whatsappButton.click();
  await expect.poll(() => openedUrl).toContain("https://wa.me/905391316421?text=");

  const draft = new URL(openedUrl).searchParams.get("text") ?? "";
  expect(draft).toContain("Büyüme");
  expect(draft).toContain("30 gün");
  expect(draft).toContain("₺2.790");
  expect(draft).toContain("Talep numarası ekip tarafından süreç başlatılırken paylaşılacak");
});

test("package vending machine remains usable when label canvas allocation fails", async ({ page }) => {
  await page.addInitScript(() => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value: function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        // Simulate a preview/browser where large 2D label canvases cannot be
        // allocated. The app should keep the 3D geometry with tiny DataTextures.
        if (type === "2d" && this.width >= 512 && this.height >= 192) return null;
        return Reflect.apply(originalGetContext, this, [type, ...args]);
      },
    });
  });

  await page.goto("/packages");
  const machine = page.locator(".packages-vend-stage");
  const fallback = page.locator(".packages-vend-fallback");
  const canvas = page.locator(".packages-vend-canvas canvas");
  await machine.scrollIntoViewIfNeeded();

  // Label allocation failure must not make package selection unusable. Where
  // WebGL initializes, keep and verify the 3D scene with low-memory labels.
  // Where the browser/GPU cannot initialize WebGL, the app must expose its
  // fully functional accessible package controls within the readiness window.
  await expect
    .poll(async () => (await fallback.isVisible()) || (await canvas.isVisible()), {
      timeout: 20_000,
    })
    .toBe(true);

  if (await fallback.isVisible()) {
    await expect(page.locator(".packages-vend-fallback-controls button")).toHaveCount(4);
    await page.locator(".packages-vend-fallback-controls button").nth(1).click();
    await expect(machine).toHaveAttribute("data-selected-package", "growth");
    await expect(page.locator(".vend-panel")).toBeVisible({ timeout: 15_000 });
    return;
  }

  await expect(fallback).toHaveCount(0);
  await expect(canvas).toBeVisible();

  await page.waitForFunction(
    () => {
      const element = document.querySelector<HTMLCanvasElement>(".packages-vend-canvas canvas");
      if (!element || element.width < 32 || element.height < 32) return false;
      const probe = document.createElement("canvas");
      probe.width = 32;
      probe.height = 32;
      const context = probe.getContext("2d");
      if (!context) return false;
      context.drawImage(element, 0, 0, 32, 32);
      const pixels = context.getImageData(0, 0, 32, 32).data;
      const colors = new Set<string>();
      for (let offset = 0; offset < pixels.length; offset += 4) {
        colors.add(`${pixels[offset]},${pixels[offset + 1]},${pixels[offset + 2]}`);
      }
      return colors.size > 10;
    },
    undefined,
    { polling: 250, timeout: 30_000 },
  );

  // The accessibility twins are 1px, clipped, keyboard-only controls (pointer
  // users click the 3D machine itself), so activate them the way they are used.
  await page.locator(".packages-vend-accessible-controls button").nth(1).focus();
  await page.keyboard.press("Enter");
  await expect(machine).toHaveAttribute("data-selected-package", "growth");
  // Panel opening is driven by the 3D frame loop; software renderers need slack.
  await expect(page.locator(".vend-panel")).toBeVisible({ timeout: 15_000 });
});
