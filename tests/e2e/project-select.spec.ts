/**
 * E2E: every project dropdown offers "+ Add new project…". With no projects it says so; creating
 * one from the dropdown selects it, and does not submit the form the dropdown sits in.
 */
import { test, expect } from "@playwright/test";
import { registerUser } from "./helpers";

test.beforeEach(async ({ context }) => {
  const r = () => Math.floor(Math.random() * 250) + 1;
  await context.setExtraHTTPHeaders({ "x-forwarded-for": [10, r(), r(), r()].join(".") });
});

test("add a project straight from the project dropdown", async ({ page }) => {
  await registerUser(page);
  await page.goto("/progress");

  const select = page.getByLabel("Project", { exact: true });
  await expect(select).toBeEnabled();
  await expect(select.locator("option").first()).toHaveText("No projects yet — add one below");

  await select.selectOption({ label: "＋ Add new project…" });
  const dialog = page.getByRole("dialog", { name: "New project" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Name").fill("Dropdown Project");
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(dialog).toBeHidden();

  // The new project is selected, and the progress form was not submitted.
  await expect(select.locator("option:checked")).toHaveText("Dropdown Project");
  await expect(page.getByTestId("progress-entry")).toHaveCount(0);

  // With a project present, the add option is still there for the next one.
  await expect(select.locator("option", { hasText: "Add new project" })).toHaveCount(1);
});
