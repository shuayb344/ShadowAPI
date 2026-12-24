import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

import { E2E_API_ORIGIN } from "./helpers/constants.ts";
import {
  deleteTestUserByEmail,
  getCascadeCleanupSnapshot,
} from "./helpers/test-db.ts";

test.describe("Core product workflow", () => {
  const uniqueSuffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const testName = "E2E Workflow User";
  const testEmail = `e2e-core-${uniqueSuffix}@example.com`;
  const testPassword = "E2EWorkflowPassword123!";
  const projectName = `E2E Project ${uniqueSuffix}`;
  const endpointName = `Orders API ${uniqueSuffix.slice(0, 8)}`;
  const routePath = "/v1/orders";
  const scenarioName = "Pro Tier Order";
  const apiKeyName = "E2E Runtime Key";

  test.afterEach(async () => {
    await deleteTestUserByEmail(testEmail);
  });

  test("creates project, endpoint, route, conditional scenario, executes mock via tester, enforces API key lifecycle, and deletes account", async ({
    page,
    request,
    baseURL,
  }) => {
    test.setTimeout(180_000);

    if (!baseURL) {
      throw new Error("Playwright baseURL must be configured");
    }

    // Track all browser requests to ensure management/auth traffic never leaks
    // directly to the Express API origin.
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

    // =========================================================================
    // Workflow A — User registration, project creation, and endpoint creation
    // =========================================================================
    await page.goto("/sign-up");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Name").fill(testName);
    await page.getByLabel("Email").fill(testEmail);
    await page.locator("#password").fill(testPassword);
    await page.getByRole("button", { name: "Sign up" }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    // Create a project from the dashboard empty state.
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
    await expect(page.getByText(projectName).first()).toBeVisible();

    // Navigate to Endpoints and create an endpoint.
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

    // Verify endpoint appears in registry and open its detail page.
    const endpointLink = page.getByRole("link", { name: endpointName });
    await expect(endpointLink).toBeVisible();
    await endpointLink.click();
    await expect(page).toHaveURL(/\/endpoints\/[0-9a-f-]+$/i);

    const endpointUrlMatch = page.url().match(/\/endpoints\/([0-9a-f-]+)$/i);
    const endpointId = endpointUrlMatch?.[1] ?? null;
    expect(endpointId).not.toBeNull();

    // Capture active project ID from the projects API response or page context
    // via same-origin fetch inside the browser so we can assert DB cascade later.
    const projectsData = await page.evaluate(async () => {
      const res = await fetch("/api/projects");
      return res.json() as Promise<{ projects: Array<{ id: string; name: string }> }>;
    });
    const createdProject = projectsData.projects.find(
      (p) => p.name === projectName,
    );
    expect(createdProject).toBeDefined();
    const projectId = createdProject?.id ?? null;

    // Extract the server-generated publicId (ep_...) from the metadata card.
    const publicIdCode = page.locator("code", { hasText: /^ep_/ }).first();
    await expect(publicIdCode).toBeVisible();
    const publicId = (await publicIdCode.textContent())?.trim() ?? "";
    expect(publicId).toMatch(/^ep_/);

    // =========================================================================
    // Workflow B — Route and conditional scenario creation
    // =========================================================================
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

    // Open the created route's scenario management page.
    const routeLink = page
      .locator(`a[href*="/endpoints/${endpointId}/routes/"]`)
      .first();
    await expect(routeLink).toBeVisible();
    await routeLink.click();
    await expect(page).toHaveURL(
      new RegExp(`/endpoints/${endpointId}/routes/[0-9a-f-]+$`, "i"),
    );

    // Add a conditional scenario.
    await page.getByRole("button", { name: "Add Scenario" }).click();
    const scenarioDrawer = page.getByRole("dialog", {
      name: /Create Conditional Scenario/i,
    });
    await expect(scenarioDrawer).toBeVisible();

    await scenarioDrawer.getByLabel(/Scenario Name/i).fill(scenarioName);
    await scenarioDrawer
      .getByRole("spinbutton", { name: /Priority/i })
      .fill("100");

    // Condition 1 defaults to Query parameter + Equals; fill Property & Value.
    await scenarioDrawer.getByLabel("Condition 1 Property").fill("tier");
    await scenarioDrawer.getByLabel("Condition 1 Value").fill("pro");

    // Configure distinctive response status (202), JSON body, and custom header.
    await scenarioDrawer
      .getByRole("spinbutton", { name: /HTTP Status Code/i })
      .fill("202");
    await scenarioDrawer
      .getByRole("checkbox", { name: /No response body/i })
      .uncheck();
    await scenarioDrawer
      .getByRole("textbox", { name: "Response Body" })
      .fill('{"tier":"pro","matched":true}');
    await scenarioDrawer.getByRole("button", { name: "Add Header" }).click();
    await scenarioDrawer.getByLabel("Header 1 Name").fill("x-mock-scenario");
    await scenarioDrawer.getByLabel("Header 1 Value").fill("pro-tier");

    await scenarioDrawer
      .getByRole("button", { name: "Create Scenario" })
      .click();
    await expect(scenarioDrawer).toBeHidden();

    // Verify saved scenario appears in the route's scenario list.
    await expect(page.getByText(scenarioName)).toBeVisible();
    await expect(page.getByText("202").first()).toBeVisible();

    // =========================================================================
    // Workflow C — Execute mock endpoint via Request Tester & verify history
    // =========================================================================
    await page.goto(`/tester?endpointId=${endpointId}`);
    await expect(page).toHaveURL(
      new RegExp(`/tester\\?endpointId=${endpointId}`),
      { timeout: 30_000 },
    );

    await page.getByRole("textbox", { name: "Path" }).fill(routePath);
    await page.getByRole("button", { name: "Add Query Param" }).click();
    await page.getByLabel("Query param 1 key").fill("tier");
    await page.getByLabel("Query param 1 value").fill("pro");

    await page.getByRole("button", { name: "Send", exact: true }).click();

    const resultSection = page.locator("section", {
      has: page.getByRole("heading", { name: "Execution Result" }),
    });
    await expect(resultSection.getByText(/202\b/).first()).toBeVisible();
    await expect(resultSection.getByText("x-mock-scenario")).toBeVisible();
    await expect(resultSection.getByText("pro-tier")).toBeVisible();
    await expect(resultSection.getByText(/"matched": true/)).toBeVisible();

    // Verify request history persistence on the endpoint detail page.
    await page.goto(`/endpoints/${endpointId}`);
    await page
      .getByRole("navigation", { name: "Endpoint sections" })
      .getByRole("link", { name: "Request History" })
      .click();
    await expect(page.getByText(routePath).first()).toBeVisible();
    await expect(page.getByText("202").first()).toBeVisible();

    // =========================================================================
    // Workflow D — API key lifecycle against real Express /mock/:publicId/*
    // =========================================================================
    await page
      .getByRole("navigation", { name: "Endpoint sections" })
      .getByRole("link", { name: "Access" })
      .click();
    await page.getByRole("button", { name: "Create Key" }).click();

    const createKeyDialog = page.getByRole("dialog", {
      name: "Create API Key",
    });
    await expect(createKeyDialog).toBeVisible();
    await createKeyDialog.getByLabel(/Key Name/i).fill(apiKeyName);
    await createKeyDialog.getByRole("button", { name: "Create Key" }).click();

    const secretDialog = page.getByRole("dialog", {
      name: "API Key Created",
    });
    await expect(secretDialog).toBeVisible();
    const secretCode = secretDialog.getByTestId("api-key-secret");
    await expect(secretCode).toBeVisible();
    const plaintextKey = (await secretCode.textContent())?.trim() ?? "";
    expect(plaintextKey).toMatch(/^sh_live_/);
    await secretDialog.getByRole("button", { name: "Close" }).last().click();
    await expect(secretDialog).toBeHidden();

    const mockUrl = `${E2E_API_ORIGIN}/mock/${publicId}${routePath}?tier=pro`;

    // 1. Without API key -> 401 Unauthorized.
    const unauthMockResponse = await request.get(mockUrl);
    expect(unauthMockResponse.status()).toBe(401);

    // 2. With valid API key -> 202 + scenario body & header.
    const authMockResponse = await request.get(mockUrl, {
      headers: { "x-api-key": plaintextKey },
    });
    expect(authMockResponse.status()).toBe(202);
    expect(authMockResponse.headers()["x-mock-scenario"]).toBe("pro-tier");
    expect(await authMockResponse.json()).toEqual({
      tier: "pro",
      matched: true,
    });

    // 3. Revoke API key in UI.
    await page.getByRole("button", { name: `Revoke ${apiKeyName}` }).click();
    const revokeDialog = page.getByRole("dialog", {
      name: "Revoke API Key?",
    });
    await expect(revokeDialog).toBeVisible();
    await revokeDialog.getByRole("button", { name: "Revoke Key" }).click();
    await expect(revokeDialog).toBeHidden();
    await expect(page.getByText("Revoked").first()).toBeVisible();

    // 4. Revoked key can no longer access the protected mock endpoint.
    const revokedMockResponse = await request.get(mockUrl, {
      headers: { "x-api-key": plaintextKey },
    });
    expect(revokedMockResponse.status()).toBe(401);

    // =========================================================================
    // Workflow E — Account deletion and cascade verification
    // =========================================================================
    await page.goto("/settings");
    await page.getByRole("button", { name: "Delete Account" }).click();

    const deleteAccountDialog = page.getByRole("dialog", {
      name: "Delete Account?",
    });
    await expect(deleteAccountDialog).toBeVisible();
    await deleteAccountDialog.getByLabel(testEmail).fill(testEmail);
    await deleteAccountDialog
      .getByRole("button", { name: "Delete Account" })
      .click();

    await expect(page).toHaveURL(/\/sign-in$/);

    // Confirm deleted user can no longer sign in.
    await page.getByLabel("Email").fill(testEmail);
    await page.locator("#password").fill(testPassword);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in$/);

    // Confirm PostgreSQL cascade deleted user, project, and endpoint.
    const snapshot = await getCascadeCleanupSnapshot({
      email: testEmail,
      projectId,
      endpointId,
    });
    expect(snapshot).toEqual({
      users: 0,
      projects: 0,
      endpoints: 0,
    });

    // Confirm zero browser requests leaked directly to Express API origin.
    expect(unexpectedOrigins).toEqual([]);
  });
});
