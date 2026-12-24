import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

import { E2E_API_ORIGIN } from "./helpers/constants.ts";
import { deleteTestUserByEmail } from "./helpers/test-db.ts";

test.describe("CORS rule lifecycle", () => {
  const uniqueSuffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const testName = "E2E CORS User";
  const testEmail = `e2e-cors-${uniqueSuffix}@example.com`;
  const testPassword = "E2ECorsPassword123!";
  const projectName = `E2E CORS Project ${uniqueSuffix}`;
  const endpointName = `CORS API ${uniqueSuffix.slice(0, 8)}`;
  const routePath = "/cors-check";
  const allowedOrigin = "https://cors-e2e.example.com";

  test.afterEach(async () => {
    await deleteTestUserByEmail(testEmail);
  });

  test("creates a CORS rule, allows cross-origin preflight and responses, and removes the rule", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);

    await page.goto("/sign-up");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Name").fill(testName);
    await page.getByLabel("Email").fill(testEmail);
    await page.locator("#password").fill(testPassword);
    await page.getByRole("button", { name: "Sign up" }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    // Create project.
    await page.getByRole("button", { name: "Create Project" }).first().click();
    const createProjectDialog = page.getByRole("dialog", {
      name: "Create Project",
    });
    await expect(createProjectDialog).toBeVisible();
    await createProjectDialog.getByLabel(/Project Name/i).fill(projectName);
    await createProjectDialog
      .getByRole("button", { name: "Create Project" })
      .click();
    await expect(createProjectDialog).toBeHidden();

    // Create endpoint.
    await page.getByRole("link", { name: "Endpoints" }).first().click();
    await expect(page).toHaveURL(/\/endpoints$/, { timeout: 30_000 });
    await page.getByRole("button", { name: "Create Endpoint" }).first().click();
    const createEndpointDialog = page.getByRole("dialog", {
      name: "Create Endpoint",
    });
    await expect(createEndpointDialog).toBeVisible();
    await createEndpointDialog.getByLabel(/Endpoint Name/i).fill(endpointName);
    await createEndpointDialog
      .getByRole("button", { name: "Create Endpoint" })
      .click();
    await expect(createEndpointDialog).toBeHidden();

    const endpointLink = page.getByRole("link", { name: endpointName });
    await expect(endpointLink).toBeVisible();
    await endpointLink.click();
    await expect(page).toHaveURL(/\/endpoints\/[0-9a-f-]+$/i);

    const publicIdCode = page.locator("code", { hasText: /^ep_/ }).first();
    await expect(publicIdCode).toBeVisible();
    const publicId = (await publicIdCode.textContent())?.trim() ?? "";
    expect(publicId).toMatch(/^ep_/);

    // Add a route so ordinary mock requests can succeed.
    const sectionNav = page.getByRole("navigation", {
      name: "Endpoint sections",
    });
    await sectionNav.getByRole("link", { name: "Routes" }).click();
    await page.getByRole("button", { name: "Add Route" }).first().click();
    const addRouteDialog = page.getByRole("dialog", { name: "Add Route" });
    await expect(addRouteDialog).toBeVisible();
    await addRouteDialog.getByRole("textbox", { name: "Path" }).fill(routePath);
    await addRouteDialog.getByRole("button", { name: "Add Route" }).click();
    await expect(addRouteDialog).toBeHidden();

    // Add the CORS rule in the Access section.
    await sectionNav.getByRole("link", { name: "Access" }).click();
    await page.getByRole("button", { name: "Add CORS Rule" }).click();
    const createCorsDialog = page.getByRole("dialog", {
      name: "Add CORS Rule",
    });
    await expect(createCorsDialog).toBeVisible();
    await createCorsDialog.getByLabel(/Allowed origin/i).fill(allowedOrigin);
    await createCorsDialog
      .getByRole("button", { name: "Add CORS Rule" })
      .click();
    await expect(createCorsDialog).toBeHidden();

    await expect(page.getByText(allowedOrigin)).toBeVisible();
    await expect(page.getByText("No credentials").first()).toBeVisible();

    const mockUrl = `${E2E_API_ORIGIN}/mock/${publicId}${routePath}`;

    // Preflight from the allowed origin succeeds with the matching header.
    const preflight = await request.fetch(mockUrl, {
      method: "OPTIONS",
      headers: {
        Origin: allowedOrigin,
        "Access-Control-Request-Method": "GET",
      },
    });
    expect(preflight.status()).toBe(204);
    expect(preflight.headers()["access-control-allow-origin"]).toBe(allowedOrigin);
    expect(preflight.headers()["access-control-allow-credentials"]).toBeUndefined();

    // Actual request from the allowed origin carries the CORS header.
    const allowedResponse = await request.get(mockUrl, {
      headers: { Origin: allowedOrigin },
    });
    expect(allowedResponse.status()).toBe(200);
    expect(allowedResponse.headers()["access-control-allow-origin"]).toBe(
      allowedOrigin,
    );

    // Preflight from an unlisted origin does not receive an allow-origin header.
    const disallowedOrigin = "https://evil.example.com";
    const disallowedPreflight = await request.fetch(mockUrl, {
      method: "OPTIONS",
      headers: {
        Origin: disallowedOrigin,
        "Access-Control-Request-Method": "GET",
      },
    });
    expect(disallowedPreflight.headers()["access-control-allow-origin"]).not.toBe(
      disallowedOrigin,
    );

    // Delete the rule and verify the origin no longer receives the header.
    await page
      .getByRole("button", { name: `Delete CORS rule for ${allowedOrigin}` })
      .click();
    const deleteDialog = page.getByRole("dialog", {
      name: "Delete CORS Rule?",
    });
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.getByRole("button", { name: "Delete Rule" }).click();
    await expect(deleteDialog).toBeHidden();
    await expect(page.getByText("No CORS rules yet")).toBeVisible();

    const revokedPreflight = await request.fetch(mockUrl, {
      method: "OPTIONS",
      headers: {
        Origin: allowedOrigin,
        "Access-Control-Request-Method": "GET",
      },
    });
    expect(revokedPreflight.headers()["access-control-allow-origin"]).not.toBe(
      allowedOrigin,
    );
  });
});
