/**
 * Every word and sample record on the landing page, in one place. Sample data mirrors the real
 * shapes WorkVault stores (entry insights, statuses, sources, report options) so the demos show
 * the product as it is. It is never sent anywhere: the demos run locally.
 */

export const REPO_URL = "https://github.com/mzeeshanh-dev/workvault";
export const DOCS_URL = `${REPO_URL}/tree/main/docs`;
export const LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`;
export const SETUP_DOC_URL = `${REPO_URL}/blob/main/docs/LOCAL_DEVELOPMENT.md`;
export const DEPLOY_DOC_URL = `${REPO_URL}/blob/main/docs/VERCEL_DEPLOYMENT.md`;

export const NAV_LINKS = [
  { href: "#how-it-works", label: "How it works" },
  { href: "#features", label: "Features" },
  { href: "#open-source", label: "Open source" },
  { href: DOCS_URL, label: "Docs", external: true },
] as const;

// ───────────── Sample entry (hero demo, how it works) ─────────────

export type DemoStatus = "implemented" | "in_progress" | "investigated" | "planned" | "unresolved";

/** The labels the app shows for work-item statuses (`WORK_STATUS_LABEL`). */
export const STATUS_LABEL: Record<DemoStatus, string> = {
  implemented: "Done",
  in_progress: "In progress",
  investigated: "Investigated",
  planned: "Planned",
  unresolved: "Unresolved",
};

export const SAMPLE_ENTRY = {
  project: "Greenbot",
  module: "Webhooks",
  date: "Thu, 10 Dec 2026",
  isoDate: "2026-12-10",
  raw: `fixed the webhook retry bug — stripe events were processed twice coz idempotency key was checked AFTER the insert. moved check before write + unique index on eventId. test bhi likh diya for duplicate events.
still pending: backfill last week's duplicates, refund edge case QA se confirm karna hai`,
  summary: "I fixed duplicate processing of Stripe webhook events by checking the idempotency key before the write, backed by a unique index on eventId.",
  workItems: [
    { text: "Moved the idempotency check before the database write", status: "implemented" },
    { text: "Added a unique index on eventId", status: "implemented" },
    { text: "Wrote a regression test for duplicate events", status: "implemented" },
    { text: "Backfill last week's duplicate events", status: "planned" },
  ] as { text: string; status: DemoStatus }[],
  bugsFixed: ["Stripe retries processed the same event twice"],
  decisions: ["Check before write instead of catching duplicate-key errors"],
  technologies: ["Stripe", "MongoDB", "Node.js"],
  pending: ["Backfill last week's duplicates", "Confirm the refund edge case with QA"],
};

export const SAMPLE_QUESTION = "Why did I change the webhook handler in December?";

export const SAMPLE_ANSWER = {
  lead: "On **10 Dec** you moved the idempotency check before the database write, because Stripe retries were processed twice [S1]. A unique index on eventId now backs it [S1].",
  bullets: ["Backfilling last week's duplicates was still planned [S1]", "The retry policy is described in your Webhooks note, v4 [S2]"],
  sources: [
    { ref: "S1", title: "Fixed webhook retry duplicates", kind: "Daily progress entry", meta: "Greenbot · 10 Dec 2026" },
    { ref: "S2", title: "Webhooks — retry policy", kind: "Project note", meta: "Greenbot · version 4" },
  ],
};

// ───────────── Problem ledger ─────────────

export const PROBLEMS = [
  {
    question: "What did I work on last Thursday?",
    usually: "git log across three repos and a standup note you never finished.",
    answer: "Thursday's entries, by project and module.",
  },
  {
    question: "Why did I pick a unique index over catching the error?",
    usually: "A PR description you can't find, or a chat thread from a month ago.",
    answer: "The decision, recorded the day you made it, cited by Ask AI.",
  },
  {
    question: "Where did I write down the deploy steps?",
    usually: "A doc, a README branch, a message to yourself.",
    answer: "The project's notes, with every earlier version.",
  },
  {
    question: "What did this project achieve in November?",
    usually: "Rebuilding the month from memory the night before the review.",
    answer: "A monthly report, exported as PDF or Word.",
  },
];

// ───────────── How it works ─────────────

export const STEPS = [
  {
    id: "capture",
    title: "Capture",
    body: "Write the way you think: English, Urdu, Roman Urdu, half sentences. Today's date and your last project are already picked. WorkVault saves your original note first, before any AI sees it.",
  },
  {
    id: "organize",
    title: "Organize",
    body: "Each entry lands under a project and, if you use them, a module. Write about the same day twice and the new details are merged into that day's entry instead of creating a duplicate.",
  },
  {
    id: "understand",
    title: "Understand",
    body: "Groq, using your own API key, turns the note into a summary, work items with honest statuses, bugs, decisions and pending work. Output that fails validation is retried, never filled in.",
  },
  {
    id: "preserve",
    title: "Preserve",
    body: "Entries keep their edit history, notes keep versions you can restore, and documents stay in private storage. Months later Ask AI still finds them and cites the record it used.",
  },
] as const;

export type StepId = (typeof STEPS)[number]["id"];

// ───────────── Features ─────────────

export const WEEK = [
  { day: "Mon", date: "7 Dec", project: "Greenbot", module: "Auth", summary: "I added refresh-token rotation with reuse detection.", done: 3 },
  { day: "Tue", date: "8 Dec", project: "Crop Monitor", module: "Ingest", summary: "I traced the sensor gap to a timezone bug in the cron job.", done: 1 },
  { day: "Wed", date: "9 Dec", project: "Greenbot", module: "Webhooks", summary: "I reproduced the duplicate Stripe events locally.", done: 0 },
  { day: "Thu", date: "10 Dec", project: "Greenbot", module: "Webhooks", summary: "I fixed the duplicates with a check before write and a unique index.", done: 3 },
  { day: "Fri", date: "11 Dec", project: "Crop Monitor", module: "Reports", summary: "I added CSV export for field readings.", done: 2 },
];

export const NOTE_VERSIONS = [
  { v: 4, when: "10 Dec, 18:42", label: "Added retry policy and idempotency rules", current: true },
  { v: 3, when: "2 Dec, 11:05", label: "Documented event types we handle" },
  { v: 2, when: "21 Nov, 16:30", label: "Endpoint, secrets and signature check" },
  { v: 1, when: "21 Nov, 15:58", label: "First draft" },
];

export const FILES = [
  { name: "Greenbot_API_Spec.pdf", type: "PDF", size: "1.2 MB", found: "Page 14", knowledge: 23 },
  { name: "Architecture_Decisions.docx", type: "DOCX", size: "86 KB", found: "Section: Event delivery", knowledge: 11 },
  { name: "Sprint_Budget.xlsx", type: "XLSX", size: "40 KB", found: "Sheet Q4, rows 2–38", knowledge: 6 },
  { name: "README.md", type: "MD", size: "9 KB", found: "Section: Local setup", knowledge: 4 },
];

export const REPORT_FORMATS = ["PDF", "Word", "CSV", "Markdown"] as const;

// ───────────── Open source ─────────────

export const INSTALL_COMMANDS = [
  "git clone https://github.com/mzeeshanh-dev/workvault.git",
  "cd workvault && npm install",
  "cp .env.example .env.local",
  "npm run dev",
];

export const STACK = [
  { name: "Next.js 15", role: "App Router, route handlers" },
  { name: "React 19", role: "UI, TanStack Query" },
  { name: "MongoDB", role: "Mongoose, text indexes" },
  { name: "Groq", role: "Your own keys, round-robin" },
  { name: "Cloudinary", role: "Private document storage" },
  { name: "Tiptap", role: "Notes editor" },
  { name: "Zod", role: "Validates every input and AI output" },
];

// ───────────── FAQ ─────────────

export const FAQ = [
  {
    q: "What is WorkVault?",
    a: "A personal engineering memory. You write a rough note about what you did each day, WorkVault structures it with AI, and keeps it next to your project notes and documents. Later you can search it, ask questions about it and turn it into progress reports.",
  },
  {
    q: "Who is it for?",
    a: "Developers who work on more than one thing and need to remember it later: full-stack and backend engineers, freelancers with several clients, students documenting projects, anyone who writes standups, monthly reports or interview answers about their own work.",
  },
  {
    q: "Is WorkVault open source?",
    a: "Yes, under the MIT licence. The code, docs and tests are on GitHub. You can run it locally with Node.js and MongoDB, or deploy it to Vercel; both setups are documented in the repository.",
  },
  {
    q: "How does the AI summarization work?",
    a: "Your note is saved exactly as you wrote it. Then WorkVault sends it to Groq with your own API key and asks for structured fields: a summary, work items with statuses (Done, In progress, Investigated, Planned, Unresolved), bugs, decisions, technologies and pending work. The answer is validated before it is stored. If validation fails, the entry keeps your original note and can be retried. Nothing is filled in.",
  },
  {
    q: "Does Ask AI use embeddings or a vector database?",
    a: "No. It uses Groq tool calling over MongoDB text search with exact filters for project and date. Every claim in an answer cites the entry, document passage or note it came from, and when your records don't cover something, it says so.",
  },
  {
    q: "Can I manage multiple projects?",
    a: "Yes. Each account has its own workspace with any number of projects. A project can have modules (Auth, Billing, Webhooks…) that entries and reports are grouped by. Ask AI can search one project or all of them.",
  },
  {
    q: "Can I export progress reports?",
    a: "Yes: daily, weekly, monthly or any date range, for one project or all, as PDF, Word, CSV or Markdown. PDF and Word reports include a cover page, an optional cover letter and portrait or landscape layout. Reports are built only from your saved entries.",
  },
  {
    q: "How is my information stored?",
    a: "Entries, notes and metadata are stored in MongoDB, scoped to your workspace on every request. Uploaded documents go to private Cloudinary storage and are served through signed links. Your Groq keys are encrypted before they are saved. The platform admin console shows only counts and activity metadata, never your notes or documents.",
  },
];
