/**
 * E2E tests for the public landing page at `/`: renders without console errors for an anonymous
 * visitor (no 401 noise), the demo runs on local data, the theme persists, the mobile menu works,
 * and the main action leads to sign-up (or to the dashboard once signed in).
 */
import { test, expect } from "@playwright/test";
import { registerUser } from "./helpers";

test.beforeEach(async ({ context }) => {
  const r = () => Math.floor(Math.random() * 250) + 1;
  await context.setExtraHTTPHeaders({ "x-forwarded-for": [10, r(), r(), r()].join(".") });
});

test("anonymous visitor: landing renders cleanly, demo runs locally, theme persists", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(e.message));
  const apiCalls: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/")) apiCalls.push(new URL(req.url()).pathname);
  });

  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("The work log that remembers");
  await expect(page.getByTestId("main-cta").filter({ visible: true }).first()).toHaveAttribute("href", "/register");

  // The hero demo structures the sample note without any network request.
  const before = apiCalls.length;
  await page.getByRole("button", { name: "Structure with AI" }).click();
  await expect(page.getByRole("tab", { name: /Structured/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Added a unique index on eventId").first()).toBeVisible();
  await page.getByRole("button", { name: /Ask about it later/ }).click();
  await expect(page.getByText("Fixed webhook retry duplicates")).toBeVisible();
  // (The page-view beacon and the signed-in hint may land at any time; neither is part of the demo.)
  expect(apiCalls.slice(before).filter((p) => !p.includes("telemetry") && p !== "/api/v1/auth/session")).toEqual([]);

  // Theme: toggling persists across reloads.
  const initial = await page.locator("html").getAttribute("data-theme");
  await page.getByTestId("theme-toggle").first().click();
  const toggled = initial === "light" ? "dark" : "light";
  await expect(page.locator("html")).toHaveAttribute("data-theme", toggled);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", toggled);

  // FAQ is native <details>.
  const faq = page.locator("details", { hasText: "Is WorkVault open source?" });
  await faq.locator("summary").click();
  await expect(faq).toHaveAttribute("open", "");

  // No /auth/me probe (and no 401) for a visitor without a session cookie.
  expect(apiCalls).not.toContain("/api/v1/auth/me");
  expect(problems).toEqual([]);
});

test("mobile: menu opens, closes with Escape, and has no horizontal overflow", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("link", { name: "Features" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await context.close();
});

test("signed-in user sees the way back into the app", async ({ page }) => {
  await registerUser(page);
  await page.goto("/");
  await expect(page.getByTestId("main-cta").filter({ visible: true }).first()).toHaveText(/Go to dashboard/);
  await expect(page.getByTestId("main-cta").filter({ visible: true }).first()).toHaveAttribute("href", "/dashboard");

  // Known before /auth/me answers: still correct when that request never returns.
  await page.route("**/api/v1/auth/me", () => new Promise(() => {}));
  await page.reload();
  await expect(page.getByTestId("main-cta").filter({ visible: true }).first()).toHaveText(/Go to dashboard/);
  await expect(page.getByRole("link", { name: "Sign in", exact: true }).filter({ visible: true })).toHaveCount(1); // footer only
  await page.unroute("**/api/v1/auth/me");

  // A signed-in visitor is sent on from the sign-in form.
  await page.goto("/login");
  await expect(page).toHaveURL(/\/dashboard$/);
});
