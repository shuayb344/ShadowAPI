import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

import { deleteTestUserByEmail } from "./helpers/test-db.ts";

test.describe("Authentication lifecycle", () => {
  const uniqueSuffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const testName = "E2E Auth User";
  const testEmail = `e2e-auth-${uniqueSuffix}@example.com`;
  const testPassword = "E2EPassword123!";

  test.afterEach(async () => {
    await deleteTestUserByEmail(testEmail);
  });

  test("registers, verifies httpOnly session cookie, signs out, signs in, persists across reload, and guards protected routes", async ({
    page,
    context,
    baseURL,
  }) => {
    if (!baseURL) {
      throw new Error("Playwright baseURL must be configured");
    }

    // Track all browser requests to ensure everything stays on the same origin.
    const unexpectedOrigins: string[] = [];
    const expectedOrigin = new URL(baseURL).origin;
    page.on("request", (req) => {
      const url = req.url();
      if (url.startsWith("http://") || url.startsWith("https://")) {
        const origin = new URL(url).origin;
        if (origin !== expectedOrigin) {
          unexpectedOrigins.push(url);
        }
      }
    });

    // 1. Navigate to the public landing page.
    await page.goto("/");
    await expect(
      page.getByRole("link", { name: "Get Started" }).first(),
    ).toBeVisible();

    // 2. Navigate to sign-up.
    await page.getByRole("link", { name: "Get Started" }).first().click();
    await expect(page).toHaveURL(/\/sign-up$/);

    // 3. Register a unique test user.
    await page.getByLabel("Name").fill(testName);
    await page.getByLabel("Email").fill(testEmail);
    await page.locator("#password").fill(testPassword);
    await page.getByRole("button", { name: "Sign up" }).click();

    // 4. Verify successful authentication and dashboard access.
    await expect(page).toHaveURL(/\/dashboard$/);

    // 5. Verify the authenticated shell displays the expected user.
    const userMenuButton = page.getByRole("button", {
      name: `Account menu for ${testName}, ${testEmail}`,
      exact: true,
    });
    await expect(userMenuButton).toBeVisible();
    await userMenuButton.click();
    await expect(page.getByRole("menu", { name: "Account menu" })).toContainText(
      testEmail,
    );

    // 6. Inspect the browser cookie and confirm the session cookie is httpOnly.
    const cookies = await context.cookies(expectedOrigin);
    const sessionCookie = cookies.find((cookie) =>
      cookie.name.includes("session_token"),
    );
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie?.httpOnly).toBe(true);
    expect(sessionCookie?.value.length).toBeGreaterThan(0);

    // 7. Sign out and verify the session cookie is cleared.
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    const cookiesAfterFirstSignOut = await context.cookies(expectedOrigin);
    const remainingSessionAfterFirstSignOut = cookiesAfterFirstSignOut.find(
      (cookie) =>
        cookie.name.includes("session_token") && cookie.value.length > 0,
    );
    expect(remainingSessionAfterFirstSignOut).toBeUndefined();

    // 8. Sign in again using the same credentials.
    await page.getByLabel("Email").fill(testEmail);
    await page.locator("#password").fill(testPassword);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(userMenuButton).toBeVisible();

    // 9. Reload the page.
    await page.reload();

    // 10. Verify the session persists.
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(userMenuButton).toBeVisible();

    // 11. Sign out again and verify the session cookie is cleared.
    await userMenuButton.click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    const cookiesAfterSecondSignOut = await context.cookies(expectedOrigin);
    const remainingSessionAfterSecondSignOut = cookiesAfterSecondSignOut.find(
      (cookie) =>
        cookie.name.includes("session_token") && cookie.value.length > 0,
    );
    expect(remainingSessionAfterSecondSignOut).toBeUndefined();

    // 12. Navigate directly to a protected page.
    await page.goto("/dashboard");

    // 13. Verify unauthenticated access is redirected to sign-in.
    await expect(page).toHaveURL(/\/sign-in$/);

    expect(unexpectedOrigins).toEqual([]);
  });
});
