# ADR 0024 — UI refresh: a dashboard layout replaces the prototype as the visual reference

## Status
Accepted (29 Nov 2026). Built on the `feat/ui-refresh` branch; `build/mvp` keeps the
prototype look and stays the submission fallback until a human merges the branch.

## Context
Through the MVP the team prototype (its final "Retail Back Office" theme) was the visual
reference for every screen, audited screen by screen in `docs/ui-parity.md` and written into
the `ui-ux-conventions` skill: a dark 252px sidebar, a white top bar with breadcrumb and role
chip, and each new screen copying its prototype screen. The backoffice has no home page (each
role lands on a list), no search box and no notifications bell; ui-parity #25 deferred the
last two.

With the MVP complete, the user supplied a sample admin-dashboard image (a grey wireframe) as
the reference for a refresh. It is someone else's design, so it is described here and not
committed or named. Its layout:

- A light left sidebar: the brand at the top, navigation grouped under headings ("General",
  "Reports", "Settings"), the active item as a dark filled pill, a count badge beside an item,
  and "Log Out" at the bottom.
- A top bar: a greeting ("Hello, <name>" and a one-line welcome), a wide search box, message
  and notification icons, and a user chip with name and role.
- A row of four KPI cards, each with an icon tile, a label, a big figure and a small change
  chip.
- Chart cards: a line or area chart with a period dropdown, and a donut with a legend.
- A right-hand panel: a date strip with a schedule and upcoming items.
- A "management" table card: a search input, an "Advance Filter" button and sortable column
  headers.
- Soft rounded cards on light grey surfaces.

The user decided (29 Nov): restyle every screen and add a role-aware Dashboard home page;
keep the WhiteBank palette (the sample's greys are layout only); do the work on a separate
branch, frontend only, with no new dependency and every behaviour rule kept.

## Decision
1. **The dashboard layout above replaces the prototype as the visual reference** for look and
   layout. The prototype stays the reference for nothing visual; `docs/ui-parity.md` is the
   prototype-era audit; its behaviour rows still apply.
2. **The palette stays.** Ink, the gold accent, green and red outcomes and the info blue, all
   as tokens in `apps/backoffice/src/app/globals.css`. The sample's greys inform surfaces and
   spacing only; no literal colour enters a component (`house/no-raw-colour`, SVG fills
   included).
3. **Every behaviour rule stays:** confirmation dialogs for consequential actions, RFC 9457
   problem details shown in words, Simulated labels, the shared formatters, filters kept in
   the URL, loading, empty and error states, WCAG AA contrast and the solid gold-700 focus
   ring. Rules live on the backend; the UI only mirrors them.
4. **What changes:**
   - The dark sidebar becomes light: brand, grouped navigation, the active item as a dark
     pill and count badges (above zero only). It has no foot (R7): no persona, no Sign out,
     no MVP line.
   - The top bar reads, left to right: the drawer's "Menu" button (under 860px), the
     **breadcrumb** (R8b moved it up from the top of the page; under 860px it hides and the
     case header carries the reference, U-6), a spacer, the **global search** (R8b), a
     **bell** with the unread count that opens a quick **alerts panel** (R9, UX-15; until R9
     it linked to Notifications) and a **user menu**: a button showing a
     circular avatar (inset evenly), the name and the role (named "<name>, <role>" at every
     width; only the avatar shows under 860px) whose disclosure panel lists only actions,
     "Sign out" for now (the sample's "Log Out"; R8b took the avatar and name out of the
     panel). It has **no greeting** (R7, at the user's request).
   - The global search (R8b, UX-13, modelled on mifos-web-app's header search) is a typeahead
     combobox over what the role already reads: its screens (`navFor`) and, for the case
     readers, cases from `GET /cases?view=all` (fetched on first use and reused briefly),
     plus customers for the loan officer from `GET /applicants`, the one role that endpoint
     serves; "See all results" hands the query to All applications' own search (UX-4, which
     stays). Frontend only: no endpoint takes a search, so it matches on the page as UX-4
     does. R7 had removed R2's top-bar case box at the user's request; R8b's search is the
     user's later request and differs from R2's (grouped screens and cases, keyboard, no
     `searchbox`). It is never named plain "Search" (the audit log's button). The drawer
     under 860px is kept, and the search collapses to an icon button there.
   - The bell's alerts panel (R9, UX-15, at the user's request) is a disclosure like the user
     menu (`aria-expanded`, `aria-controls`, no `aria-haspopup`; Escape or a click outside
     closes it with focus back on the bell). It lists the newest alerts (up to 8) from the
     shell's own `GET /notifications`, read again on each open, unread ones marked by a dot,
     bold text and a screen-reader word; choosing one marks it read through the existing
     `POST /notifications/:id/read` and opens its case, and the shell then re-reads the
     alerts (the bell, the sidebar badge and an open Notifications page). "View all
     notifications" goes to Notifications. Frontend only: no endpoint was added. Under 860px
     the panel spans the viewport below the top bar.
   - Segmented filters slide their dark pill to the chosen option (R8b, UX-14), with no
     motion under `prefers-reduced-motion`. The dark pill always covers the hover tint (R9):
     an unchosen option's tint is a layer beneath the pill, the labels sit above both, and
     the chosen option has no hover tint.
   - Fields (Input, Select, Textarea) show focus as one solid gold-700 border (R7); buttons
     and other controls keep the offset ring. The Select's closed trigger is the Input's box.
     R7 styled the browser's customizable select as a panel where supported (Chromium only;
     Safari showed the native macOS menu); R8a replaced it, at the user's request, with one
     custom select-only combobox (WAI-ARIA APG) whose token panel is the same in every
     browser (UX-12).
   - Cards get a softer radius and shadow on light surfaces; `StatCard` gains an icon tile;
     tables gain a toolbar (search and filters, state in the URL). The sample's change chip
     is not built: no endpoint gives a prior-period figure and the browser derives no figure
     (logged in `docs/ROADMAP.md`).
   - A role-aware **Dashboard** home page is added: only figures the role may read, chart
     cards built from inline-SVG parts in `packages/ui` with a text equivalent, a "Needs
     attention" panel and recent cases.
5. **Frontend only and no new dependency.** A view that needs a new endpoint (for example a
   real trend over time) is not built; the period totals the existing reports give are shown,
   and the item goes to `docs/ROADMAP.md`.

## Consequences
- Some acceptance criteria and class-name tests that pin the old look change with the look,
  **in the same commit as the look**, never ahead of it: U-3 (buttons and pills) and U-14
  (table framing) in R1 with `packages/ui/test/parity.test.tsx`, the shell tests in R2, and
  SM-1's landing-page wording in R3. U-1, U-5 and U-7 still pass unchanged. The new criteria
  are UX-1 to UX-10 in `docs/ACCEPTANCE.md`.
- So the Playwright journeys keep passing without rewrites, these are kept: the accessible
  names of nav links, page `h1`s, card `h2`s, the "Sign out" button, the "Menu" button, the
  `Main` and `Breadcrumb` landmarks and the unread badge. Dashboard links are named
  differently from nav links (strict-mode locators).
- Search and the notifications bell, deferred in ui-parity #25, are now in scope. Case
  search is All applications' toolbar box (R7; R2 put it in the top bar): it writes `?q=`
  and filters on the page over `GET /cases?view=all` (the API takes no `q` and none is
  added); the administrator, the one role that cannot read cases, has no All applications
  page. R7 moved "Sign out" into the user menu, so the journeys now wait for the user menu
  button (named after the persona) and open it before signing out. R8b adds the top bar's
  global search (UX-13) beside it; the journeys reading the breadcrumb's `aria-current`
  find it in the top bar unchanged. R9 makes the bell a button, so a journey waiting for it
  looks for a button named "Alerts, N unread", never a link.
- The landing page becomes the dashboard for every role, which changes `landingFor`,
  `test/navigation.test.ts` and `docs/TEST-ACCOUNTS.md` in the batch that builds it.
- The `ui-ux-conventions` skill describes the new shell as the target of this ADR; a new
  screen follows this layout, built from the shared parts.
- Until the branch merges, `build/mvp` shows the prototype look; screenshots, the video script
  and the design notes change only if the branch merges before submission.
