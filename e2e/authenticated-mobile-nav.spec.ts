import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

import { deleteTestUserByEmail } from "./helpers/test-db.ts";

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
});

test.describe("Authenticated mobile navigation", () => {
  const uniqueSuffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const testName = "E2E Mobile User";
  const testEmail = `e2e-mobile-${uniqueSuffix}@example.com`;
  const testPassword = "E2EMobilePassword123!";

  test.afterEach(async () => {
    await deleteTestUserByEmail(testEmail);
  });

  test("opens the shell navigation drawer, navigates, and closes it", async ({
    page,
  }) => {
    test.setTimeout(120_000);

    await page.goto("/sign-up");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Name").fill(testName);
    await page.getByLabel("Email").fill(testEmail);
    await page.locator("#password").fill(testPassword);
    await page.getByRole("button", { name: "Sign up" }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    const openButton = page.getByRole("button", { name: "Open navigation" });
    await expect(openButton).toBeVisible();
    await openButton.click();

    const mobileNav = page.getByRole("navigation", {
      name: "Mobile navigation",
    });
    await expect(mobileNav).toBeVisible();
    await mobileNav.getByRole("link", { name: "Endpoints" }).click();
    await expect(page).toHaveURL(/\/endpoints$/, { timeout: 30_000 });
    await expect(mobileNav).toBeHidden();

    // Reopen and dismiss with the drawer close button.
    await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(mobileNav).toBeVisible();

    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Close navigation" }).click();
    await expect(mobileNav).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Open navigation" }),
    ).toBeVisible();
  });
});
