/**
 * E2E regression tests for modules, same-day merge, report options, the Super Admin console,
 * the scrollable Ask AI panel and the button ripple. Groq and Cloudinary are MOCKED
 * (tests/e2e/mock-services.mjs); MongoDB is real (workvault_e2e).
 */
import { test, expect, Page } from "@playwright/test";
import mongoose from "mongoose";
import { PASSWORD, registerUser } from "./helpers";

const MONGO = process.env.E2E_MONGODB_URI || "mongodb://127.0.0.1:27017/workvault_e2e";

test.beforeEach(async ({ context }) => {
  const r = () => Math.floor(Math.random() * 250) + 1;
  await context.setExtraHTTPHeaders({ "x-forwarded-for": [10, r(), r(), r()].join(".") });
});

async function addKey(page: Page, key: string) {
  await page.goto("/settings?tab=ai");
  await page.getByLabel("API key").fill(key);
  await page.getByRole("button", { name: /Save & test connection/ }).click();
  await expect(page.getByTestId("groq-credential")).toContainText("Connected");
}

function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

test("project modules, today preselected, same-day merge and module-aware reports", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await registerUser(page);
  await addKey(page, "gsk_e2eModulesKey0000000000000000000000000000");

  // Create a project with modules and chosen report columns.
  await page.goto("/projects");
  await page.getByRole("button", { name: "New project" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByLabel("Name").fill("Crop Platform");
  await dialog.getByLabel("Modules").fill("Dashboard");
  await dialog.getByLabel("Modules").press("Enter");
  await dialog.getByRole("button", { name: "+ Backend" }).click();
  await dialog.getByRole("button", { name: /Status of work items/ }).click();
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f]{24}$/);

  // Daily progress: today is preselected; a module must be chosen.
  await page.goto("/progress");
  await page.getByLabel("Project", { exact: true }).selectOption({ label: "Crop Platform" });
  await expect(page.getByLabel("Work date")).toHaveAttribute("data-value", todayLocal());
  await page.getByLabel("What you worked on").fill("Fixed the dashboard graphs");
  await page.getByRole("button", { name: "Save progress" }).click();
  await expect(page.getByText("Choose which module this work was for")).toBeVisible();
  await page.getByRole("group", { name: "Module" }).getByRole("button", { name: "Dashboard" }).click();
  await page.getByRole("button", { name: "Save progress" }).click();
  await expect(page.getByTestId("progress-entry").first()).toContainText("Dashboard");

  // Same day + same module again: the composer announces the merge and merges only new details.
  await expect(page.getByTestId("same-day-notice")).toBeVisible();
  await page.getByLabel("What you worked on").fill("Fixed the dashboard graphs. Verified crop water outputs.");
  await page.getByRole("button", { name: "Merge into entry" }).click();
  await expect(page.getByText(/Merged into Today's entry/)).toBeVisible();
  await expect(page.getByTestId("progress-entry")).toHaveCount(1);
  await page.getByTestId("progress-entry").first().getByRole("link", { name: "Details" }).click();
  await expect(page.getByTestId("original-note")).toHaveText("Fixed the dashboard graphs\n\nVerified crop water outputs.");

  // Reports: one-click period, project columns, portrait + prepared-for, real PDF download.
  await page.goto("/reports");
  await page.getByLabel("Project", { exact: true }).selectOption({ label: "Crop Platform" });
  await page.getByRole("button", { name: "Today" }).click();
  await page.getByLabel("Prepared for (optional)").fill("Steering Committee");
  await page.getByRole("radio", { name: "Portrait" }).click();
  const preview = page.getByTestId("report-preview");
  await expect(preview).toContainText("Steering Committee");
  await expect(preview).toContainText("portrait");
  await expect(preview.locator("thead")).toContainText("Status of work items");
  await expect(preview.locator("thead")).toContainText("Module");
  const download = page.waitForEvent("download");
  await page.getByTestId("report-download").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^crop-platform-progress-.*\.pdf$/);
  expect(pageErrors).toEqual([]);
});

test("Ask AI keeps the conversation in its own scroll area and buttons ripple", async ({ page }) => {
  await registerUser(page);
  await addKey(page, "gsk_e2eScrollKey00000000000000000000000000000");
  await page.goto("/assistant");
  const messages = page.getByTestId("assistant-messages");
  for (let i = 0; i < 3; i++) {
    await page.getByLabel("Your question").fill(`What did I do about item ${i}?`);
    await page.getByLabel("Your question").press("Enter");
    await expect(page.getByTestId("assistant-message")).toHaveCount(i + 1, { timeout: 15_000 });
  }
  const box = await messages.evaluate((el) => ({ overflowY: getComputedStyle(el).overflowY, client: el.clientHeight, viewport: window.innerHeight }));
  expect(box.overflowY).toBe("auto");
  expect(box.client).toBeLessThan(box.viewport);
  // The page itself does not grow with the conversation; the panel scrolls.
  const pageScrolls = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(pageScrolls).toBeLessThan(200);

  const button = page.getByRole("button", { name: "New conversation" });
  await button.dispatchEvent("pointerdown", { button: 0, clientX: 10, clientY: 10 });
  await expect(button.locator(".ripple-wave")).toHaveCount(1);
});

test("Super Admin console: overview, users, user detail, activity; hidden from regular users", async ({ page, browser }) => {
  const { email } = await registerUser(page, "Ops Admin");
  const regular = await browser.newPage();
  const { email: memberEmail } = await registerUser(regular, "Regular Member");

  // Regular users get no admin access, in the UI or the API.
  await regular.goto("/admin");
  await expect(regular).toHaveURL(/\/dashboard$/);
  await expect(regular.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Admin" })).toHaveCount(0);
  expect((await regular.request.get("/api/v1/admin/overview")).status()).toBe(403);

  await mongoose.connect(MONGO);
  await mongoose.connection.db!.collection("users").updateOne({ email }, { $set: { systemRole: "SUPER_ADMIN" } });
  await mongoose.disconnect();

  // Sign in again so the session carries the role.
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: /Sign in|Log in/ }).click();
  // A Super Admin lands in the console, with admin-only navigation, and is kept out of workspace pages.
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Admin console" })).toBeVisible();
  await expect(page.getByTestId("admin-area-badge")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Daily Progress" })).toHaveCount(0);
  await page.goto("/progress");
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByText("Sign-ups (30 days)")).toBeVisible();
  await expect(page.getByRole("img", { name: "Sign-ups per day" })).toBeVisible();

  await page.getByRole("tab", { name: "Users" }).click();
  await expect(page).toHaveURL(/tab=users/);
  await page.getByLabel("Search users").fill("Regular");
  const table = page.getByTestId("admin-users");
  await expect(table).toContainText(memberEmail);
  await table.getByRole("button", { name: /Regular Member/ }).click();
  const detail = page.getByRole("dialog", { name: "Regular Member" });
  await expect(detail).toContainText("Workspaces");
  await expect(detail.getByRole("button", { name: "Make Super Admin" })).toBeVisible();
  await detail.getByRole("button", { name: "Close dialog" }).first().click();

  await page.getByRole("tab", { name: "Activity" }).click();
  await expect(page.getByTestId("admin-activity")).toContainText("Signed up");
  await page.getByRole("tab", { name: "Traffic" }).click();
  await expect(page.getByText("Top pages")).toBeVisible();
  await page.getByRole("tab", { name: "Logs" }).click();
  await expect(page.getByRole("radiogroup", { name: "Level" })).toBeVisible();
  await regular.close();
});

test("greeting, themed date picker and collapsible sidebar", async ({ page }) => {
  await registerUser(page, "Grace Hopper");
  await expect(page.getByTestId("greeting")).toHaveText(/^(Good (morning|afternoon|evening)|Working late), Grace/);

  // Collapse with the WorkVault logo; it stays collapsed after a reload; expand again.
  const sidebar = page.getByTestId("sidebar");
  await sidebar.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(sidebar).toHaveAttribute("data-collapsed", "true");
  await expect(sidebar.getByRole("link", { name: "Reports" })).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("sidebar")).toHaveAttribute("data-collapsed", "true");
  await page.getByTestId("sidebar").getByRole("button", { name: "Expand sidebar" }).first().click();
  await expect(page.getByTestId("sidebar")).toHaveAttribute("data-collapsed", "false");
  expect((await page.request.get("/icon.svg")).status()).toBe(200);

  // Date picker: open, move with the keyboard, pick with Enter; future days are disabled.
  await page.goto("/progress");
  const trigger = page.getByLabel("Work date");
  await trigger.click();
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("grid") });
  await expect(dialog).toBeVisible();
  const today = todayLocal();
  await expect(dialog.locator(`[data-date="${today}"]`)).toHaveAttribute("aria-current", "date");
  const tomorrow = new Date(Date.now() + 86_400_000);
  const tomorrowIso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
  if (await dialog.locator(`[data-date="${tomorrowIso}"]`).count()) await expect(dialog.locator(`[data-date="${tomorrowIso}"]`)).toBeDisabled();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  const d = new Date(Date.now() - 86_400_000);
  const yesterday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  await expect(trigger).toHaveAttribute("data-value", yesterday);
  await expect(page.getByRole("button", { name: "Yesterday" })).toHaveAttribute("aria-pressed", "true");
});
