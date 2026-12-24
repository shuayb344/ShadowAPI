import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

import { deleteTestUserByEmail } from "./helpers/test-db.ts";

test.describe("Route and scenario lifecycle", () => {
  const uniqueSuffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const testName = "E2E Lifecycle User";
  const testEmail = `e2e-lifecycle-${uniqueSuffix}@example.com`;
  const testPassword = "E2ELifecyclePassword123!";
  const projectName = `E2E Lifecycle Project ${uniqueSuffix}`;
  const endpointName = `Lifecycle API ${uniqueSuffix.slice(0, 8)}`;
  const initialPath = "/lifecycle-v1";
  const updatedPath = "/lifecycle-v2";
  const scenarioName = "Lifecycle Scenario";

  test.afterEach(async () => {
    await deleteTestUserByEmail(testEmail);
  });

  test("edits a route, deletes a conditional scenario, and deletes the route", async ({
    page,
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
    await expect(page).toHaveURL(/\/endpoints\/([0-9a-f-]+)$/i);
    const endpointUrl = page.url();

    // Create route.
    const sectionNav = page.getByRole("navigation", {
      name: "Endpoint sections",
    });
    await sectionNav.getByRole("link", { name: "Routes" }).click();
    await page.getByRole("button", { name: "Add Route" }).first().click();
    const addRouteDialog = page.getByRole("dialog", { name: "Add Route" });
    await expect(addRouteDialog).toBeVisible();
    await addRouteDialog
      .getByRole("textbox", { name: "Path" })
      .fill(initialPath);
    await addRouteDialog.getByRole("button", { name: "Add Route" }).click();
    await expect(addRouteDialog).toBeHidden();

    // Open the route workspace.
    await page.locator('a[href*="/routes/"]').first().click();
    await expect(page).toHaveURL(/\/endpoints\/[0-9a-f-]+\/routes\/[0-9a-f-]+$/i);

    // Edit the route path and confirm the new path is displayed.
    await page.getByRole("button", { name: `Edit route ${initialPath}` }).click();
    const editRouteDialog = page.getByRole("dialog", { name: "Edit Route" });
    await expect(editRouteDialog).toBeVisible();
    await editRouteDialog
      .getByRole("textbox", { name: "Path" })
      .fill(updatedPath);
    await editRouteDialog.getByRole("button", { name: "Save Changes" }).click();
    await expect(editRouteDialog).toBeHidden();
    await expect(page.getByText(updatedPath).first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: `Edit route ${updatedPath}` }),
    ).toBeVisible();

    // Create a conditional scenario.
    await page.getByRole("button", { name: "Add Scenario" }).click();
    const scenarioDrawer = page.getByRole("dialog", {
      name: /Create Conditional Scenario/i,
    });
    await expect(scenarioDrawer).toBeVisible();
    await scenarioDrawer.getByLabel(/Scenario Name/i).fill(scenarioName);
    await scenarioDrawer
      .getByRole("spinbutton", { name: /Priority/i })
      .fill("10");
    await scenarioDrawer.getByLabel("Condition 1 Property").fill("tier");
    await scenarioDrawer.getByLabel("Condition 1 Value").fill("gold");
    await scenarioDrawer
      .getByRole("button", { name: "Create Scenario" })
      .click();
    await expect(scenarioDrawer).toBeHidden();
    await expect(page.getByText(scenarioName)).toBeVisible();

    // Delete the conditional scenario and confirm it is removed.
    await page.getByRole("button", { name: `Delete ${scenarioName}` }).click();
    const deleteScenarioDialog = page.getByRole("dialog", {
      name: "Delete Conditional Scenario?",
    });
    await expect(deleteScenarioDialog).toBeVisible();
    await deleteScenarioDialog
      .getByRole("button", { name: "Delete Scenario" })
      .click();
    await expect(deleteScenarioDialog).toBeHidden();
    await expect(page.getByText(scenarioName)).toHaveCount(0);

    // Delete the route and confirm we return to the endpoint page without it.
    await page.getByRole("button", { name: `Delete route ${updatedPath}` }).click();
    const deleteRouteDialog = page.getByRole("dialog", {
      name: "Delete Route?",
    });
    await expect(deleteRouteDialog).toBeVisible();
    await deleteRouteDialog
      .getByRole("button", { name: "Delete Route" })
      .click();
    await expect(deleteRouteDialog).toBeHidden();
    await expect(page).toHaveURL(endpointUrl);
    await expect(page.getByText(updatedPath)).toHaveCount(0);
  });
});
