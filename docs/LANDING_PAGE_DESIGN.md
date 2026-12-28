# Landing Page — Design and Implementation

The public page at `/`. Before it existed, `/` only redirected to `/login` or the app.

## 1. Product analysis

WorkVault is a **personal engineering memory**, not a company wiki or a project-management tool (see [PRODUCT_SCOPE.md](PRODUCT_SCOPE.md)). The landing page sells exactly what is implemented:

| Capability | Where it lives in the app | Shown on the page as |
|---|---|---|
| Daily progress in your own words (English, Urdu, Roman Urdu), today preselected, project + module, same-day merge | `/progress`, `entry-composer.tsx` | Hero demo stage 1, How it works 01–02, Week log |
| AI structuring with the user's own Groq keys; validated output; original note always kept | `progress-enrichment.service.ts` | Hero demo stage 2, Status list |
| Project notes (Tiptap) with autosave and restorable versions | `/projects/[id]` notes tab | Notes page + version list |
| Document library: PDF, DOCX, XLSX, CSV, Markdown, TXT, private Cloudinary storage, location-aware extraction | `/library` | File list with extraction locations |
| Ask AI: tool-calling over your records, citations, Interview recall mode, no embeddings | `/assistant` | Hero demo stage 3, Recall answer |
| Reports: periods, modules, cover page + letter, portrait/landscape, PDF/DOCX/CSV/Markdown | `/reports` | Report sheets |
| Workspaces, projects, multi-user | throughout | FAQ, product demo |

**The key distinction:** project documentation describes *how a system works*; daily progress describes *what happened on a date*. The page keeps them in separate visuals, and one composition sets them side by side to say so.

Not claimed anywhere: GitHub stars, user counts, testimonials, team features beyond what exists (there is no invitation UI), semantic search, or OCR.

## 2. Audience

Individual developers: full-stack and backend engineers, freelancers juggling clients, students documenting projects, anyone who has to write a standup, a monthly report or an interview answer from memory. They read code, so they distrust marketing. The page answers with the product itself: real field names, real statuses (`Done`, `In progress`, `Planned`…), real commands.

## 3. Design direction — "the engineer's notebook"

A technical notebook rather than a SaaS template:

- **Editorial serif headlines** (Newsreader) over a quiet grotesk body (Geist), with **mono labels** (JetBrains Mono) for dates, statuses and metadata — the three voices of a dev log: prose, record, machine.
- **Ruled lines instead of cards.** Most sections use hairline rules and columns. Boxes are reserved for things that are boxes in the product (app windows, report pages, files).
- **Product as illustration.** Every visual is a live HTML rendering of a real WorkVault screen or output with realistic sample data. No blobs, no stock illustrations, no generic dashboards.
- **Intentional asymmetry.** Text columns of 5/12 against visuals of 7/12; the problem section is a ledger; the feature chapters alternate sides.
- **One accent.** WorkVault's terracotta (`#D97745`) marks actions and the active state only. A sage green is used for "done" and status, never decoration. No violet, no gradients across sections, no glow.

## 4. Colour system

Tokens live in `src/components/landing/landing.css` as RGB triplets on `.lp`, and are exposed to Tailwind as `lp-*` colours (`tailwind.config.ts`). The two themes are designed separately, not inverted:

| Token | Light ("paper") | Dark ("night desk") | Use |
|---|---|---|---|
| `bg` | `#F5F1E8` warm paper | `#0F120F` green-black | page ground |
| `surface` | `#FBF8F2` | `#161A16` | windows, sheets |
| `sunken` | `#EFEADF` | `#1D221D` | wells, code, chips |
| `ink` | `#1C211D` (14.5:1) | `#F1F0E8` (16.5:1) | text |
| `muted` | `#565D54` (6.0:1) | `#A3A99E` (7.8:1) | secondary text |
| `subtle` | `#62685E` (≥4.5:1) | `#858B80` (5.4:1) | meta, mono labels |
| `line` | `#DDD6C8` | `#2A312A` | rules, borders |
| `accent` | `#A8471F` (5.2:1, white text on it 5.9:1) | `#E08251` (6.7:1) | links, primary button |
| `on-accent` | `#FFFFFF` | `#1A0F08` (6.0:1 on `#D97745`) | button text |
| `sage` | `#4F6B52` (5.2:1) | `#8DA58B` (7.1:1) | "done", status |

Light-mode accent is darkened from the brand orange so link text passes WCAG AA. In dark mode the button is the brand orange with near-black text, because white on `#D97745` is only about 3:1.

## 5. Typography

| Role | Face | Size |
|---|---|---|
| Display (h1, h2) | Newsreader, 400–500, optical sizing, italic for one emphasised phrase per heading at most | `clamp(2.6rem, 6vw, 5rem)` h1; `clamp(2rem, 4vw, 3.25rem)` h2 |
| Body | Geist | 16–18px, 1.6 line height, ≤ 62ch |
| Labels, dates, code | JetBrains Mono | 11–13px, uppercase tracking for labels only |

All three load through `next/font` in `src/app/(marketing)/layout.tsx`: self-hosted at build time, `display: swap`, no layout shift from metric-matched fallbacks. Only the landing route loads them; the app keeps its system stack.

## 6. Layout

- Container `max-w-[1200px]` with `px-5 sm:px-8`; a 12-column grid at `lg`.
- Section rhythm `py-24 md:py-32`; each section opens with a mono index (`02 / The problem`) and a serif h2.
- Sections: header → hero → problem ledger → how it works (sticky visual) → feature chapters ×3 → interactive product tour → open source + install → FAQ → footer.

## 7. Pattern selection

Chosen because they serve this product; the rest are excluded on purpose.

| Pattern | Used? | Why |
|---|---|---|
| Interactive demo with local sample data (stage the focus) | **Yes** — hero and product tour | The product is a transformation (note → structure → recall). Showing it beats describing it. Labelled "Sample data" and makes no network requests. |
| Expand the same element | **Yes** — How it works steps, FAQ | Progressive disclosure without leaving context. |
| Scroll-driven step activation (IntersectionObserver, no scroll handlers) | **Yes** — How it works | Four steps map to one sticky visual on desktop; on mobile each step carries its own visual inline. |
| Dark mode wipe | **Yes** — theme toggle | A circular reveal from the toggle through the View Transitions API; instant where unsupported or under reduced motion. |
| Crossfade icons with blur | **Yes** — theme icon, copy button | Clear state change on a small target. |
| Checkmark draw | **Yes** — copy command, "Done" items in the demo | Confirms a completed action. |
| Pulse to confirm | **Yes** — "Structure with AI" button in the hero | Invites the one click that runs the demo. |
| Reveal with marks | **Yes** — highlighted phrases in the problem ledger | Draws attention to the answer, once, on entering view. |
| Text decode | Lightly — the AI summary types in during the demo | Communicates "generated", lasts under 1 s, skipped under reduced motion. |
| Keyboard shortcuts | Yes, minimal — arrow keys in demo tabs, Escape closes the menu | Matches the app's keyboard-first feel. |
| Custom 404 | **Yes** — `src/app/not-found.tsx` | Broken links land somewhere useful. |
| Skeletons, optimistic UI, autosave, debouncing, tables, filters, bulk actions | In the app already; not landing-page patterns | — |
| Number odometer, avatar fan-out, testimonials | **No** | There are no real numbers or customers to show, and inventing them is forbidden. |
| Carousel depth, book flip, photo trail, pour scroll, pond ripple, swipe actions, drag lift, rubber-band | **No** | Decorative; nothing in the product behaves that way. |
| Tier indicators, referral pages | **No** | No subscription tiers or referral programme exist. |
| Three.js / R3F scene | **No** | WorkVault's subject is text and records. A 3D object would be a decoration costing ≥150 kB of JS and a GPU context on phones. The hero's depth comes from layered HTML instead. |
| Framer Motion, GSAP, Lenis | **No** | Every motion here is opacity/transform in CSS plus two IntersectionObservers. No new dependency was added. |

Laws applied: **Fitts** — the primary CTA sits in the header and the hero at 44px+ height, and the mobile menu's buttons are full width. **Hick** — the header has three links, two actions and a toggle; the hero has two actions. **Doherty** — every control answers within one frame (CSS state), and the demo's "AI" step completes in about 0.9 s.

## 8. Animation strategy

- **Entrance:** hero lines and the demo window rise 12px and fade in once on load, staggered 60 ms (`.lp-enter`).
- **In-view:** only the problem ledger's marks and the How it works step state react to scroll, and both are driven by IntersectionObserver. Sections themselves do not fade in.
- **Hover:** links draw an underline, buttons lift 1px and press 1px, and window chrome brightens. Nothing tilts.
- **Theme:** view-transition circle wipe (450 ms).
- **Reduced motion:** `prefers-reduced-motion: reduce` disables the entrance, wipe, typing, pulse and marks. Every element is visible from the start.
- **Cost:** transform and opacity only, no layout animation, no scroll listeners.

## 9. Themes

- Inline script (`src/app/layout.tsx`, `beforeInteractive`) reads `localStorage["workvault:theme"]`, falls back to `prefers-color-scheme`, and sets `html[data-theme]` before first paint, so there is no flash.
- The toggle persists the choice. Until the user chooses, the page follows the system scheme live.
- `color-scheme` follows the theme, so native controls and scrollbars adapt. The `theme-color` meta is updated too.
- Scope: the theme applies to the marketing page (`.lp`). The signed-in app remains dark-only by design; a light app theme is future work (listed in §13).

## 10. Responsive behaviour

| Width | Behaviour |
|---|---|
| < 640 | One column; the hero demo goes below the copy with full-width tabs; the header collapses into a full-screen menu; How it works shows each step's visual inline; the product tour turns its sidebar into a horizontal step strip; report sheets stack. |
| 640–1023 | Two-column ledgers; visuals stay full width under their text. |
| ≥ 1024 | 12-column grid, sticky How it works visual, side-by-side feature chapters. |
| ≥ 1536 | Content capped at 1200px; the background rules extend. |

Touch targets are at least 44px. Nothing relies on hover: every hover effect has a focus-visible twin, and every interaction is a click or tap.

## 11. Accessibility

- Semantic landmarks (`header`, `nav`, `main`, `section[aria-labelledby]`, `footer`), a skip link and one h1.
- Demo tabs follow the WAI-ARIA tabs pattern (roving tabindex, arrow keys). The FAQ uses native `<details>`, and the mobile menu is a modal dialog with Escape to close, focus return and scroll lock.
- Visible focus rings in both themes, and AA contrast for every text token (§4).
- Decorative visuals are `aria-hidden` when the adjacent text says the same thing. Demo regions are labelled "Sample data".

## 12. Component architecture

```
src/app/(marketing)/layout.tsx      fonts (next/font), landing.css, .lp wrapper           server
src/app/(marketing)/page.tsx        section order, metadata, skip link                    server
src/app/layout.tsx                  theme boot script (beforeInteractive), base metadata
src/app/opengraph-image.tsx         1200×630 share image (next/og)
src/app/not-found.tsx, robots.ts, sitemap.ts
src/app/api/v1/auth/session         cookie-presence hint: no /auth/me 401 for visitors
src/components/landing/
  content.ts          repo URLs, nav, copy, sample data, FAQ (single source)
  theme.ts            storage key, boot script, applyTheme
  landing.css         tokens (both themes), entrance, marks, pulse, check, wipe, FAQ
  ui.tsx              Container, SectionHeading, ButtonLink, AppWindow, StatusPill, Mono, GitHubMark
  site-header.tsx     server   + header-actions.tsx (client: nav state, auth CTA, mobile menu)
  theme-toggle.tsx    client   view-transition wipe, persistence, follows system until chosen
  hero.tsx            server   + hero-demo.tsx (client: note → structured → recall)
  problem-section.tsx server   + in-view.tsx (client: one-shot IntersectionObserver)
  how-it-works.tsx    client   step state + step-visuals.tsx
  feature-showcase.tsx server  + feature-visuals.tsx (server)
  product-tour.tsx    client   six-step app walkthrough
  open-source.tsx     server   + copy-command.tsx (client)
  faq.tsx             server   native <details name="faq">
  site-footer.tsx     server
```

Server components by default. Client islands are only the parts that respond to input.

## 13. Deliberately excluded

- **Three.js scene**: see §7.
- **Light theme for the signed-in app**: the app's tokens are hard-coded dark Tailwind colours across ~60 components, and its charts use a palette validated on dark surfaces. Converting it is a separate project.
- **Stars, contributor counts, testimonials, logos of "companies using WorkVault"**: none exist yet.
- **Privacy/Terms pages**: not written yet, so they are not linked. The FAQ explains data handling based on the actual implementation.
- **Hosted "try without signing up" sandbox**: the product tour runs on local sample data instead. A real sandbox would need throwaway accounts.

## 14. Implementation phases

1. Design doc (this file).
2. Tokens, fonts, theme script, and the marketing route group replacing the redirect at `/`. Logged-in visitors see "Open your dashboard".
3. Header, hero and hero demo.
4. Problem, How it works and feature chapters.
5. Product tour, open source, FAQ and footer.
6. SEO: metadata, Open Graph image, 404, `robots`/`sitemap`.
7. Review at 1440 / 1024 / 768 / 390 / 320 in both themes, with reduced motion, keyboard-only use and console checks. Then lint, typecheck, unit and E2E tests, and a build-size check.
