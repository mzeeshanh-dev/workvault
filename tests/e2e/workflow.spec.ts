/**
 * End-to-end user workflows in a real browser against a production build and real MongoDB.
 * Groq and Cloudinary are MOCKED (tests/e2e/mock-services.mjs).
 */
import { test, expect } from "@playwright/test";
import { PASSWORD, createDocument, createProject, expectSaved, registerUser } from "./helpers";

// Each test looks like a different client IP, so per-IP auth rate limits (10 registrations/min) apply per test.
test.beforeEach(async ({ context }) => {
  const r = () => Math.floor(Math.random() * 250) + 1;
  await context.setExtraHTTPHeaders({ "x-forwarded-for": [10, r(), r(), r()].join(".") });
});

test("register, log out, log back in, and protected routes redirect", async ({ page }) => {
  const { email } = await registerUser(page, "Ada Lovelace");

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login/);

  await page.goto("/projects");
  await expect(page).toHaveURL(/\/login\?next=%2Fprojects/);

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Invalid email or password" })).toBeVisible();

  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/projects$/);
});

test("project → document → autosave → refresh → reopen → history → export", async ({ page }) => {
  await registerUser(page);
  const projectId = await createProject(page, "Crop Monitoring");
  const docId = await createDocument(page, projectId, "System Architecture");

  const editor = page.getByLabel("Document content");
  await editor.click();
  await page.getByLabel("Text style").selectOption("h2");
  await page.keyboard.type("Ingestion pipeline");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Sensor readings are buffered ");
  await page.keyboard.press("Control+b");
  await page.keyboard.type("per device");
  await page.keyboard.press("Control+b");
  await page.keyboard.type(" before upload.");

  await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", /unsaved|saving|saved/);
  await expectSaved(page);

  // Browser refresh: content comes back from MongoDB.
  await page.reload();
  await expect(page.getByLabel("Document content").locator("h2")).toHaveText("Ingestion pipeline");
  await expect(page.getByLabel("Document content").locator("strong")).toHaveText("per device");

  // Edit the title and save explicitly (creates a version).
  await page.getByLabel("Document title").fill("System Architecture v2");
  await page.keyboard.press("Control+s");
  await expectSaved(page);

  // Reopen from the project page.
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("link", { name: /System Architecture v2/ }).click();
  await expect(page).toHaveURL(new RegExp(`/documents/${docId}$`));
  await expect(page.getByLabel("Document title")).toHaveValue("System Architecture v2");

  // Version history shows the creation snapshot and the manual save.
  await page.getByRole("button", { name: "History" }).click();
  const versions = page.getByRole("list", { name: "Versions" });
  await expect(versions.getByText("Saved manually")).toBeVisible();
  await expect(versions.getByText("Created")).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();

  // Exports are served with attachment headers.
  const md = await page.request.get(`/api/v1/documents/${docId}/export?format=md`);
  expect(md.status()).toBe(200);
  expect(await md.text()).toContain("## Ingestion pipeline");
  const docx = await page.request.get(`/api/v1/documents/${docId}/export?format=docx`);
  expect(docx.headers()["content-type"]).toContain("wordprocessingml");
});

test("failed saves keep content, show an error, and recover on retry", async ({ page }) => {
  await registerUser(page);
  const projectId = await createProject(page, "Resilience");
  await createDocument(page, projectId, "Offline notes");

  await page.route("**/api/v1/documents/*", (route) => (route.request().method() === "PATCH" ? route.abort("failed") : route.continue()));
  await page.getByLabel("Document content").click();
  await page.keyboard.type("Written while the network is down.");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", "error", { timeout: 15_000 });
  await expect(page.getByText("Your latest changes are not saved yet")).toBeVisible();
  await expect(page.getByLabel("Document content")).toContainText("Written while the network is down.");

  await page.unroute("**/api/v1/documents/*");
  await page.getByRole("button", { name: "Retry now" }).click();
  await expectSaved(page);
  await page.reload();
  await expect(page.getByLabel("Document content")).toContainText("Written while the network is down.");
});

test("a concurrent edit from another tab is detected, not overwritten", async ({ page, context }) => {
  await registerUser(page);
  const projectId = await createProject(page, "Concurrency");
  const docId = await createDocument(page, projectId, "Shared doc");

  const other = await context.newPage();
  await other.goto(`/documents/${docId}`);
  await other.getByLabel("Document content").click();
  await other.keyboard.type("Edit from tab two.");
  await expectSaved(other);

  await page.getByLabel("Document content").click();
  await page.keyboard.type("Edit from tab one.");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", "conflict", { timeout: 15_000 });
  await expect(page.getByText("This document was changed somewhere else")).toBeVisible();

  const saved = await (await page.request.get(`/api/v1/documents/${docId}`)).json();
  expect(saved.data.plainText).toContain("Edit from tab two.");
  expect(saved.data.plainText).not.toContain("Edit from tab one.");
  await other.close();
});

test("Groq settings, AI writing with reject/accept, and usage dashboard", async ({ page }) => {
  await registerUser(page);

  // Invalid key is rejected and never stored.
  await page.goto("/settings?tab=ai");
  await page.getByLabel("API key").fill("gsk_invalid000000000000000000000000000000");
  await page.getByRole("button", { name: /Save & test connection/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "rejected" })).toBeVisible();

  await page.getByLabel("Label").fill("Personal key");
  await page.getByLabel("Groq organization (quota group)").fill("My Org");
  await page.getByLabel("API key").fill("gsk_e2eValidKey000000000000000000000000000000");
  await page.getByRole("button", { name: /Save & test connection/ }).click();
  const card = page.getByTestId("groq-credential");
  await expect(card).toContainText("Personal key");
  await expect(card).toContainText("Connected");
  await expect(card).toContainText(/gsk_\*+0000/);
  await expect(page.locator("body")).not.toContainText("gsk_e2eValidKey");

  await card.getByRole("button", { name: "Test connection" }).click();
  await expect(page.getByText("Personal key: Connected")).toBeVisible();

  // Write rough notes in a document.
  const projectId = await createProject(page, "AI Project");
  const docId = await createDocument(page, projectId, "Daily progress");
  const rough = "today i worked on fixing the login thing and refresh token issues";
  await page.getByLabel("Document content").click();
  await page.keyboard.type(rough);
  await expectSaved(page);

  // Reject: original untouched.
  await page.getByRole("button", { name: "AI assist" }).click();
  await expect(page.getByRole("menu")).toContainText("current paragraph");
  await page.getByRole("menuitem", { name: /Progress summary/ }).click();
  await expect(page.getByTestId("ai-original")).toHaveText(rough);
  await expect(page.getByTestId("ai-proposal")).toHaveValue(/Improved the authentication workflow/);
  await page.getByRole("button", { name: "Reject" }).click();
  await expect(page.getByLabel("Document content")).toContainText(rough);

  // Accept (after a manual tweak of the proposal): replaced and persisted.
  await page.getByLabel("Document content").click();
  await page.keyboard.press("Control+a");
  await page.getByRole("button", { name: "AI assist" }).click();
  await expect(page.getByRole("menu")).toContainText("selected text");
  await page.getByRole("menuitem", { name: /Make professional/ }).click();
  const proposal = page.getByTestId("ai-proposal");
  await expect(proposal).toHaveValue(/Improved the authentication workflow/);
  await proposal.fill("Addressed login and refresh-token issues; edge cases remain open.");
  await page.getByRole("button", { name: /Accept & replace/ }).click();
  await expect(page.getByLabel("Document content")).toHaveText("Addressed login and refresh-token issues; edge cases remain open.");
  await expectSaved(page);
  const stored = await (await page.request.get(`/api/v1/documents/${docId}`)).json();
  expect(stored.data.plainText).toBe("Addressed login and refresh-token issues; edge cases remain open.");

  // Usage dashboard reflects real recorded calls (2 connection tests + 2 writing calls).
  await page.goto("/settings?tab=usage");
  const usageCard = page.getByTestId("usage-key");
  await expect(usageCard).toContainText("RPM");
  await expect(usageCard).toContainText("TPD");
  await expect(usageCard).toContainText("Stops at 97%");
  await expect(page.getByText("Requests left today")).toBeVisible();
  await expect(page.getByRole("cell", { name: "writing:progress_summary" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "writing:professional" })).toBeVisible();
});

test("template document, Add section, and AI Documenter", async ({ page }) => {
  await registerUser(page);
  await page.goto("/settings?tab=ai");
  await page.getByLabel("API key").fill("gsk_e2eDocumenterKey00000000000000000000000000");
  await page.getByRole("button", { name: /Save & test connection/ }).click();
  await expect(page.getByTestId("groq-credential")).toContainText("Connected");

  // From the universal template: centered H1 title + numbered sections.
  const projectId = await createProject(page, "Template Project");
  await page.goto(`/projects/${projectId}/documents/new`);
  await page.getByLabel("Title").fill("System Documentation");
  await page.getByRole("radio", { name: /Software Project Documentation/ }).click();
  await page.getByRole("button", { name: /Create & start writing/ }).click();
  const content = page.getByLabel("Document content");
  await expect(content.locator("h1")).toHaveText("System Documentation");
  await expect(content.locator("h1")).toHaveCSS("text-align", "center");
  await expect(content.locator("h2").first()).toHaveText("1. Project Overview");

  // Add section → table layout.
  await page.getByRole("button", { name: /Add section/ }).click();
  const dialog = page.getByRole("dialog", { name: "Add section" });
  await dialog.getByLabel("Heading").fill("Stakeholders");
  await expect(dialog.getByRole("radio", { name: "Table" })).toHaveAttribute("aria-checked", "true");
  await dialog.getByRole("button", { name: "Add section" }).click();
  await expect(content.locator("h2", { hasText: "Stakeholders" })).toBeVisible();
  await expect(content.locator("th", { hasText: "Organization" })).toBeVisible();
  await expectSaved(page);

  // AI Documenter on a blank document.
  const docId = await createDocument(page, projectId, "Raw notes");
  await page.getByLabel("Document content").click();
  await page.keyboard.type("workvault documents engineering projects. ali works on backend.");
  await expectSaved(page);
  await page.getByRole("button", { name: "AI assist" }).click();
  await page.getByRole("menuitem", { name: /AI Documenter/ }).click();
  await expect(page.getByTestId("ai-structure")).toContainText("Team Members");
  await page.getByRole("button", { name: "Replace with structure" }).click();
  await expect(page.getByLabel("Document content").locator("h2").first()).toHaveText("Project Overview");
  await expect(page.getByLabel("Document content").locator("h1")).toHaveText("Raw notes"); // title kept
  await expectSaved(page);
  const stored = await (await page.request.get(`/api/v1/documents/${docId}`)).json();
  expect(stored.data.plainText).toContain("Ali");
});

test("records assistant answers from saved progress with sources, scoped by project", async ({ page }) => {
  await registerUser(page);
  await page.goto("/settings?tab=ai");
  await page.getByLabel("API key").fill("gsk_e2eAssistantKey000000000000000000000000000");
  await page.getByRole("button", { name: /Save & test connection/ }).click();
  await expect(page.getByTestId("groq-credential")).toContainText("Connected");

  const projectId = await createProject(page, "Assistant Project");
  const report = await (await page.request.post(`/api/v1/projects/${projectId}/progress-reports`, { data: { title: "Daily" }, headers: { origin: "http://localhost:3100" } })).json();
  const add = await page.request.post(`/api/v1/progress-reports/${report.data._id}/entries`, {
    data: { date: "2026-11-02", values: { module: "Authentication", description: "Implemented refresh token rotation" } },
    headers: { origin: "http://localhost:3100" },
  });
  expect(add.status()).toBe(201);

  await page.goto("/assistant");
  await page.getByLabel("Project scope").selectOption({ label: "Assistant Project" });
  await page.getByLabel("Question", { exact: true }).fill("What authentication rotation work happened?");
  await page.getByLabel("Question", { exact: true }).press("Enter");
  const answer = page.getByTestId("chat-assistant").last();
  await expect(answer).toContainText("Recorded work");
  const source = answer.getByTestId("assistant-source").first();
  await expect(source).toContainText("work date 2026-11-02");
  await expect(source).toContainText("Assistant Project");
  await expect(source).toHaveAttribute("href", `/progress/${report.data._id}`);
  // The conversation is saved and listed.
  await expect(page.getByRole("complementary", { name: "Conversations" })).toContainText("What authentication rotation work happened?");
});

test("daily progress: date, dropdowns, AI summary, entry table and export", async ({ page }) => {
  await registerUser(page);
  await page.goto("/settings?tab=ai");
  await page.getByLabel("API key").fill("gsk_e2eProgressKey0000000000000000000000000000");
  await page.getByRole("button", { name: /Save & test connection/ }).click();
  await expect(page.getByTestId("groq-credential")).toContainText("Connected");

  const projectId = await createProject(page, "Progress Project");
  await page.getByRole("tab", { name: "progress" }).click();
  await page.getByRole("button", { name: "Create report" }).click();
  await page.getByRole("dialog", { name: "New progress report" }).getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/progress\/[0-9a-f]{24}$/);

  const composer = page.getByTestId("entry-composer");
  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  await expect(composer.getByLabel("Date")).toHaveValue(today);

  // New dropdown value typed inline, then the description in own words.
  await composer.getByLabel("Module", { exact: true }).fill("Prompt learning");
  await composer.getByLabel("Module", { exact: true }).press("Enter");
  await composer.getByLabel("Status").selectOption("In progress");
  await composer.getByLabel("Description").fill("fixed login thing and refresh token, edge cases left");
  await composer.getByRole("button", { name: /AI summarize/ }).click();
  await expect(page.getByTestId("ai-progress-summary")).toContainText("Next: Test remaining edge cases");
  await page.getByRole("button", { name: "Use this wording" }).click();
  await expect(composer.getByLabel("Description")).toHaveValue(/Resolved the login and refresh-token issues/);
  await composer.getByRole("button", { name: "Add entry" }).click();

  const table = page.getByTestId("progress-table");
  await expect(table).toContainText("Prompt learning");
  await expect(table).toContainText("Resolved the login and refresh-token issues");

  // The new module value is now a dropdown option.
  await expect(page.getByTestId("entry-composer").getByLabel("Module", { exact: true }).locator("option", { hasText: "Prompt learning" })).toHaveCount(1);

  // Export: only the date with entries is selectable.
  await page.getByRole("button", { name: "Export" }).click();
  const exportDialog = page.getByRole("dialog", { name: "Export progress report" });
  await expect(exportDialog.getByRole("group", { name: "Start date" }).getByRole("button", { name: today })).toBeEnabled();
  const enabledDays = await exportDialog.getByRole("group", { name: "Start date" }).locator("button[aria-label^='20']:not([disabled])").count();
  expect(enabledDays).toBe(1);
  const reportId = page.url().split("/").pop();
  const pdf = await page.request.get(`/api/v1/progress-reports/${reportId}/export?format=pdf&from=${today}&to=${today}`);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
  const bad = await page.request.get(`/api/v1/progress-reports/${reportId}/export?format=pdf&from=2001-01-01&to=${today}`);
  expect(bad.status()).toBe(400);
  void projectId;
});

test("upload, list, download and delete a private project file", async ({ page }) => {
  await registerUser(page);
  const projectId = await createProject(page, "Files Project");
  await page.getByRole("tab", { name: "files" }).click();

  await page.getByTestId("file-input").setInputFiles({ name: "design-notes.txt", mimeType: "text/plain", buffer: Buffer.from("WorkVault E2E file") });
  const row = page.getByRole("row", { name: /design-notes\.txt/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText("18 Bytes");

  const listing = await (await page.request.get(`/api/v1/files?projectId=${projectId}`)).json();
  const fileId = listing.data[0].id;
  const link = await (await page.request.get(`/api/v1/files/${fileId}/download`)).json();
  expect(link.data.url).toContain("expires_at=");
  const downloaded = await page.request.get(link.data.url);
  expect(await downloaded.text()).toBe("WorkVault E2E file");

  await page.goto("/vault");
  await expect(page.getByRole("row", { name: /design-notes\.txt/ })).toContainText("Files Project");

  await page.goto(`/projects/${projectId}`);
  await page.getByRole("tab", { name: "files" }).click();
  await page.getByRole("button", { name: "Delete design-notes.txt" }).click();
  await page.getByRole("button", { name: "Delete file" }).click();
  await expect(page.getByText("No files yet")).toBeVisible();
});

test("two accounts: user B cannot see or modify user A's records", async ({ browser }) => {
  const a = await browser.newContext();
  const pageA = await a.newPage();
  await registerUser(pageA, "Tenant A");
  const projectId = await createProject(pageA, "A's private project");
  const docId = await createDocument(pageA, projectId, "A's secret document");
  await pageA.getByLabel("Document content").click();
  await pageA.keyboard.type("confidential");
  await expectSaved(pageA);

  const b = await browser.newContext();
  const pageB = await b.newPage();
  await registerUser(pageB, "Tenant B");

  await pageB.goto(`/documents/${docId}`);
  await expect(pageB.getByText("Document unavailable")).toBeVisible();
  await pageB.goto(`/projects/${projectId}`);
  await expect(pageB.getByText("Project unavailable")).toBeVisible();

  const origin = { origin: "http://localhost:3100" };
  expect((await pageB.request.get(`/api/v1/documents/${docId}`)).status()).toBe(404);
  expect((await pageB.request.patch(`/api/v1/documents/${docId}`, { data: { expectedRevision: 2, title: "pwned" }, headers: origin })).status()).toBe(404);
  expect((await pageB.request.delete(`/api/v1/documents/${docId}`, { headers: origin })).status()).toBe(404);
  const listB = await (await pageB.request.get("/api/v1/documents?status=all")).json();
  expect(listB.data).toHaveLength(0);

  const stillThere = await (await pageA.request.get(`/api/v1/documents/${docId}`)).json();
  expect(stillThere.data.title).toBe("A's secret document");
  await a.close();
  await b.close();
});

test("an expired access token is refreshed transparently", async ({ page, context }) => {
  await registerUser(page);
  // Simulate the 10-minute access cookie expiring; only the refresh cookie remains.
  const cookies = await context.cookies();
  await context.clearCookies();
  await context.addCookies(cookies.filter((c) => c.name === "wv_refresh_token"));

  await page.goto("/projects");
  await expect(page.getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
  const after = await context.cookies();
  expect(after.find((c) => c.name === "wv_access_token")).toBeTruthy();
  expect(after.find((c) => c.name === "wv_refresh_token")?.value).not.toBe(cookies.find((c) => c.name === "wv_refresh_token")?.value);
});

test("mobile layout has no horizontal overflow and a working navigation drawer", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await registerUser(page);
  const projectId = await createProject(page, "Mobile Project");
  await createDocument(page, projectId, "Phone notes");

  for (const path of ["/dashboard", "/projects", `/projects/${projectId}`, "/documents", "/settings?tab=usage", "/vault"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
  }

  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("dialog", { name: "Navigation" }).getByRole("link", { name: "Documents" }).click();
  await expect(page).toHaveURL(/\/documents$/);
  await context.close();
});
