import { expect, Page } from "@playwright/test";

let counter = 0;

export function uniqueEmail(prefix = "e2e") {
  return `${prefix}.${Date.now()}.${++counter}@example.com`;
}

export const PASSWORD = "e2e-password-123";

export async function registerUser(page: Page, name = "E2E Engineer") {
  const email = uniqueEmail();
  await page.goto("/register");
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)|Working late|Welcome back/ })).toBeVisible();
  return { email };
}

export async function createProject(page: Page, name: string) {
  await page.goto("/projects");
  await page.getByRole("button", { name: "New project" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f]{24}$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);
  return page.url().split("/").pop() as string;
}

export async function createDocument(page: Page, projectId: string, title: string) {
  await page.goto(`/projects/${projectId}/notes/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByRole("radio", { name: /Blank page/ }).click();
  await page.getByRole("button", { name: /Create & start writing/ }).click();
  await expect(page).toHaveURL(/\/notes\/[0-9a-f]{24}$/);
  await expect(page.getByLabel("Document content")).toBeVisible();
  return page.url().split("/").pop() as string;
}

export async function expectSaved(page: Page) {
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", "saved", { timeout: 15_000 });
}
