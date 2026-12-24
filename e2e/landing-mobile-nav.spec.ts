import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
});

test.describe("Landing page mobile navigation", () => {
  test("remains interactive after scrolling, supports link navigation, backdrop tap, close button, and repeated open/close cycles", async ({
    page,
  }) => {
    await page.goto("/");

    // Scroll down until PublicHeader enters its scrolled state (scrollY > 12).
    await page.evaluate(() => window.scrollTo(0, 400));
    const headerBar = page.locator("header [data-scrolled]");
    await expect(headerBar).toHaveAttribute("data-scrolled", "true");

    const openMenuButton = page.getByRole("button", {
      name: "Open navigation menu",
    });
    const mobileNav = page.getByRole("navigation", {
      name: "Mobile navigation",
    });
    const closeMenuButton = page.getByRole("button", {
      name: "Close navigation menu",
    });

    // 1. Open mobile navigation while scrolled and click Documentation link.
    await openMenuButton.click();
    await expect(mobileNav).toBeVisible();
    await mobileNav.getByRole("link", { name: "Documentation" }).click();
    await expect(page).toHaveURL(/\/docs$/);

    // Return to landing page and scroll down again.
    await page.goto("/");
    await page.evaluate(() => window.scrollTo(0, 400));
    await expect(headerBar).toHaveAttribute("data-scrolled", "true");

    // 2. Open menu, tap outside the drawer (left backdrop area) to dismiss.
    await openMenuButton.click();
    await expect(mobileNav).toBeVisible();
    await page.touchscreen.tap(20, 200);
    await expect(mobileNav).toBeHidden();
    await expect(openMenuButton).toHaveAttribute("aria-expanded", "false");

    // 3. Reopen menu and dismiss via close button.
    await openMenuButton.click();
    await expect(mobileNav).toBeVisible();
    await closeMenuButton.click();
    await expect(mobileNav).toBeHidden();
    await expect(openMenuButton).toHaveAttribute("aria-expanded", "false");

    // 4. Repeat open/close cycle and click Features anchor link.
    await openMenuButton.click();
    await expect(mobileNav).toBeVisible();
    await mobileNav.getByRole("link", { name: "Features" }).click();
    await expect(mobileNav).toBeHidden();
    await expect(page).toHaveURL(/\/#capabilities$/);
  });
});
