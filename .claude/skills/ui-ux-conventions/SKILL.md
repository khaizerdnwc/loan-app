---
name: ui-ux-conventions
description: What this repo's UI rules are — WhiteBank tokens on the ADR 0024 dashboard layout in packages/ui, the screen shell, decision and state presentation, confirmation dialogs, RFC 9457 errors shown readably, Simulated labels, formatPeso and accessibility — plus the lint rules that enforce each. Load when editing backoffice .tsx/.css or packages/ui.
paths:
  - apps/backoffice/src/**/*.tsx
  - apps/backoffice/src/**/*.css
  - packages/ui/**
---

# UI and UX conventions

This file is the map; the long form is in `AGENTS.md`, `docs/ARCHITECTURE.md` and the ADRs
under `docs/DECISIONS/`. The lessons this repo has paid for are one command away (below).

## Look

- The visual reference is the dashboard layout of ADR 0024 (it replaced the team prototype;
  docs/ui-parity.md is the prototype-era audit; its behaviour rows still apply). The WhiteBank
  palette stays, and **every colour, radius, font and shadow is a token** in the backoffice
  `globals.css` `@theme`: ink, mist (slate), gold accent, ok/bad/info states, `canvas` (the
  page) and `surface` (cards, fields), three border weights (`line-soft` dividers and cards,
  `line` frames, `line-strong` buttons and fields), `max-w-page`, Manrope for text, JetBrains
  Mono for identifiers only. No literal colours in components, SVG fills and strokes included
  (`house/no-raw-colour`). A dark element (primary button, chosen filter, active nav pill)
  keeps the focus ring's 2px offset, so the gold-700 ring shows on the light surface around it.
- **A new screen follows the ADR 0024 layout, built from the shared parts** below. Where we
  differ on purpose, docs/ASSUMPTIONS.md says why.
- Shell (ADR 0024, built in R2 and changed in R7 and R8b on `feat/ui-refresh`; `build/mvp`
  still has the prototype's dark sidebar): a light sidebar (`w-sidebar`, a token) with the
  brand, navigation grouped under headings, the active item as a dark pill with
  `aria-current="page"` and count badges (shown only above zero), and no foot; a sticky top
  bar (the banner `<header>`, which never holds an h1: the journeys find a page's own header
  as "the `<header>` holding an h1") with no greeting, reading left to right: "Menu" (under
  860px), the Breadcrumb landmark (hidden under 860px, where the case header carries the
  reference, U-6), a spacer, the global search (`components/global-search.tsx`, UX-13: an APG
  combobox over the role's screens, cases and, for the loan officer, customers, from
  endpoints the role already reads; "See all" goes to All applications' own search, UX-4;
  named "Search screens and cases", never "Search" and never a `searchbox`, so All
  applications' "Search this list" stays the page's one searchbox; under 860px an icon
  button "Find a screen or case" ("Find a screen" for Admin) opens it with a "Close search"
  button, and Escape or Close search returns focus to the icon button; option captions are
  mist-600, the active option a 2px inset gold-700 ring), a 44px bell
  (`components/alerts-panel.tsx`, R9, UX-15) named with the count ("Alerts, 2 unread",
  "Alerts" until known, never holding "Notifications", the nav link's name): a disclosure
  `<button>` like the user menu (`aria-expanded`, `aria-controls`, no `aria-haspopup`;
  Escape or a click outside returns focus to it) whose "Latest alerts" panel lists the
  newest 8 from the shell's `GET /notifications` (re-read on open; unread is a dot, bold
  text and an sr-only "Unread:"; the audience "For your role" / "For you" and "Read by
  <name>" as on the page; an unread role alert says "Opening marks it read for everyone in
  your role" inside its button), marks one read through `POST /notifications/:id/read`
  when chosen (rows `aria-disabled` while busy, never `disabled`, so focus stays) and opens
  its case with focus back on the bell (only closing when already on that page), a failed
  read offering "Try again", then re-reads through the shell (`useShellAlertsVersion`
  makes an open Notifications page follow); its footer "View all notifications" is a
  button, not a link (Playwright matches link names by substring); under 860px the panel
  is fixed `inset-x-4` below the top bar. Journeys wait for the bell as a button, and the user menu: a `<button>` with a circular
  32px `Avatar` inset 5px on the left, top and bottom (a 44px chip), name and role, named "<name>, <role>" at
  every width (only the avatar shows under 860px), `aria-expanded` and `aria-controls` (no
  `aria-haspopup`: it announces a menu), whose disclosure panel (not `role="menu"`) lists only
  action rows (a `<ul role="list">`, since WebKit drops an unstyled list's role; full-width
  buttons, icon and label, hover tint; "Sign out" for now, no avatar
  or name); Escape or a click outside closes it with focus back on the button. The
  journeys wait for that button by the persona's name and open it before Sign out. Cards are soft and
  rounded on light surfaces. A role-aware Dashboard is the home page and shows only figures
  the role may read. Under 860px the sidebar is a drawer opened by an icon button named
  "Menu". Nav link names, page `h1`s, card `h2`s, "Sign out" (in the user menu), the user
  menu's "<name>, <role>", "Menu" and the Main and Breadcrumb landmarks keep their names (the browser journeys select by them); no new control
  is named exactly "Search" (the audit log's button is).
- Dashboard (`/dashboard`, `components/dashboard/`): every role's landing page and first nav
  item. Its cards come from the role-to-card table in docs/ACCEPTANCE.md; each source is read
  through `useApi` (`null` when the role may not read it) inside a `Slot`, so a 403 leaves the
  card out and any other failure shows that card's `LoadState` with "Try again". Charts draw
  counts only; amounts are `StatCard`s through `formatPeso`. Its link names live in
  `components/dashboard/links.ts` and contain no nav label or top-bar control name
  (Playwright matches names by substring); `test/dashboard.test.tsx` holds them to that.
- Breakpoints: one unit per class string. Tailwind v4 sorts rem (`sm:` … `2xl:`) and px
  (`min-[1100px]:`) variants apart, so a mix can let the smaller one win; use px-only
  (`min-[521px]:grid-cols-2 min-[1100px]:grid-cols-4`) or named-only
  (`house/no-mixed-breakpoint-units`, which also reads `cn()` arguments and conditionals;
  `test/breakpoint-units.test.ts`).

## Parts (packages/ui) — use these, never re-style a native element

| Part | Use it for |
|---|---|
| `PageHeader` (app shell) | Every page: icon tile, title, description, actions on the right |
| `useShellCrumb(reference)` (app shell) | A detail page names its record in the top bar's breadcrumb ("… / All applications / APP-1002") |
| `Card` (`title`, `aside`, `flush`) | Every panel: a soft rounded white surface on the canvas, header bar over a divider, then the body. `flush` drops the body padding for a table or list edge to edge (the prototype's `.bd.np`); a `Table` in a `Card flush` passes `framed={false}`, so there is one border, the card's |
| `Table` (`clickableRows`) + `ROW_LINK` | Every list of records. A list of records the user opens sets `clickableRows` and puts `{...ROW_LINK}` on the row's one real `<Link>`: the whole row opens it, hover and focus tint the row, Tab and Enter use the link. When only some rows have a record to open, `rowClickable(row)` keeps the others plain |
| `EmptyState` | Nothing to show: a bold line and an optional hint (a string `empty` on Table becomes one) |
| `Button` / `buttonClass` | `primary` (dark ink; at most one per card or dialog), `secondary` (every other action), `danger` (decline, refuse, failure modes), `ghost` (low emphasis); `size="sm"` for row actions and card headers. `accent` is the same look as primary — use `primary`. Links that look like buttons use `buttonClass` |
| `Field` + `Input` / `Select` / `Textarea`, `Checkbox`, `FormGrid`, `FormStack` | Every form control. `Select` (`select.tsx`, R8a, UX-12) is the shared custom combobox, the WAI-ARIA APG select-only pattern, and looks and works the same in every browser (Safari included): its trigger is the `Input` box exactly (control.ts, the one gold focus edge, a chevron) named by the Field label through `aria-labelledby` (the label has no `for`; a click on it focuses the trigger without opening it, as on a native select; a wrapper component around a Select sets `isSelect = true` to be labelled the same way), and its open list (deliberately unnamed, so `getByLabel` matches only the combobox: docs/ASSUMPTIONS.md) a token panel (surface, card radius and shadow, line-soft border; roomy options, the active one with a 2px inset gold-700 ring over its tint, the chosen one gold-050, bold and ticked; it closes when its trigger scrolls out of view; it shrinks like a native select, its label truncating, and its width comes from its box, never its label: in a flex row give its wrapper `min-w-0 flex-1` and the button beside it `shrink-0`, in a content-sized wrapper a width such as `w-48`). Same props as a native select (`value`/`defaultValue`, `onChange(e)` reading `e.target.value`, `name` through a hidden input, `disabled`, `required`, `<option>` children or an `options` array); `disabled` options carry `aria-disabled`. react-hook-form drives it through a `Controller` (put the `Field` inside the render), never `register`. New screens use it; never a raw `<select>` (`test/no-raw-select.test.ts` fails on one). Tests choose with `chooseOption` (`test/support/select.ts`); journeys with `choose(select, value)` (`e2e/support.ts`, by the option's `data-value`) and check it with `expectChosen(select, value, label?)`, never `selectOption`, `toHaveValue`, `inputValue` or `option:checked`; both find the Select by its label, never an unnamed `combobox` role (the top bar's search is a combobox too). To check a journey in Safari's engine, the `webkit` Playwright project is opt-in: `E2E_WEBKIT=1 playwright test --project=webkit <spec>` (plain `pnpm test:e2e` and the gate run chromium only) |
| `Pill`, `StagePill`, `OutcomePill` | Every status, stage, outcome or flag — one shape, five tones |
| `Callout` (`tone`, `lead`, `alert`) | Outcome banners, referral reasons, waiting states and errors: a bordered tinted box with a bold lead-in; `alert` for a failure the user just caused. Tones follow the Pill's: `ok` approved, `warn` referred or waiting, `bad` declined or failed, `info` automation and system notes, `neutral` closed (withdrawn, expired) and plain notes |
| `KeyValues` | A record's facts: label over value in auto-fill columns; `mono` only for identifiers. Also the figures on a card (latency, reconciliation summary, decision estimates) — never a hand-made two-column `<dl>` |
| `StatCard` (`icon`) | Queue and report figures (KPI cards): an optional icon tile, label, figure, note; one a row on a phone, two, then three from 1100px and four from 1440px where a row holds peso amounts (`min-[521px]:grid-cols-2 min-[1100px]:grid-cols-3 min-[1440px]:grid-cols-4`). A figure longer than `STAT_LONG_VALUE` (9 characters: a peso amount, words) is set at `text-lg` so it never spills out of the card. No change chip (no prior-period figure from the API) |
| `SegmentedFilter` (`label`, `options` with `count`) | Narrowing a list or report (stage, scope, period): toggle buttons with counts where the list knows them; the dark pill is one indicator that slides to the chosen option (200ms, the label turning white in its second half; none under reduced motion; UX-14). Layers (R9): the track is `isolate`; an unchosen option's hover tint is a `before:` layer at z-0, the indicator `z-[1]`, labels `relative z-[2]`, a focused button `focus-visible:z-[3]`; the chosen option has no hover class, so nothing paints over its dark fill. Keep the choice in the URL (`?scope=`, `?view=`, `?days=`) so Back and a shared link restore it; a page reading `useSearchParams` wraps its body in `<Suspense>` |
| `BarList` (`bars`, `max`, `label`, tones `ink` / `gold` / `ok` / `bad`) | Report breakdowns (the prototype's `.hbar`): label, bar, figure; figures in the body font, labels wrap |
| `DonutChart`, `MiniBars` (`label`, `data`, tones `ink` / `gold` / `ok` / `bad` / `info` / `mist`) | Dashboard and report charts in inline SVG: the SVG is `aria-hidden`, the visible legend is the text equivalent (every figure through the formatters). `value` is a count and the donut's share is of the counts: pass `display` for a rate; amounts only with a share from the API (`share`) or `showShare={false}`, never a browser-derived share beside a peso figure. Empty, all-zero, negative or NaN and single-slice data handled; labels need not be unique. The donut legend keeps 12rem beside the ring or wraps below it, and labels wrap at word boundaries only (no `break-words`/`break-all` on a label). Colour by token class only (`house/no-raw-colour` also catches named colours on `fill`/`stroke`) |
| `StageBar`, `ScoreBand`, `GradeTile`, `Avatar`, `Icon`, `SimulatedLabel` | As named |
| `Modal`, `ConfirmDialog` | Every dialog; footer buttons secondary first, the confirming one last. `confirmDisabled` (a sentence) disables the confirm button and shows why under the form, linked to the button: for a dialog whose confirm must wait for a valid choice (never a tooltip) |
| `useToast` | The result of an action, top right |
| `TableToolbar` (backoffice, `components/table-toolbar.tsx`; `search`, `matched`, filters as children) | The one toolbar over every list (UX-8): a search box named "Search this list" (never "Search", never a nav label) beside the screen's own filters. The search filters on the page over the rows already fetched (`matchesText`; no endpoint takes a search) and lives in `?q=`; `useListUrl().set({...})` changes one parameter and keeps the rest, so a reload and Back restore search and filters together. Its placeholder says it filters ("Filter this queue by reference or name", "Filter by reference or applicant name"). Filter counts are of the list; the search narrows the rows. The exception is All applications: its scope counts follow its search (the case search, R7: the top bar has none). The live line announces counts only ("1 of 4 match", after a pause in typing), never the query. A search matching nothing shows `NoMatches` ("No cases match '…'", plus "in this view" while a filter narrows the list) with Clear search, which hands focus back to the box. A list with no rows at all gets no search box. A list filtered on the server (the audit log, UX-8's stated exception) puts its filter form, applied by its Search button, in the toolbar with no search box; those filters are not in the URL (a ROADMAP line) |
| `LoadState` (backoffice) | Loading and error-with-retry for every fetching screen |

Formatters (`packages/ui/src/lib/format.ts`): `formatPeso` (amounts), `formatAmountsInText`
(amounts inside sentences the API wrote), `formatNumber` (counts), `formatRatioPercent` (the
API's ratio strings, "0.4300" → "43.0%"), `formatPercent` (a plain percentage number, 85 →
"85.0%"), `formatMonthlyRate`, `formatSeconds` (durations from milliseconds, "1.2 s"),
`formatDate`, `formatDateTime`. Nothing on screen formats a number or a date any other way; a
hand-built `${n}%`, `${n} %` or `{n}{"%"}` fails `house/percent-through-formatter` (CSS is
exempt: `style`/`className` values and style-shaped object keys such as `width` or `left`); a
class string mixing `sm:` with `min-[…px]:` fails `house/no-mixed-breakpoint-units`. A rate over a zero denominator
(the API sends "0.0000") is words such as "Not computed", never "0.0%".

Screen notes (R5): the case page leads with its header card, the stage bar, the outcome and
the Next action card full width (a gold ring marks the lead card, as on New application's
Submit card), then two columns from 1100px. Admin tables sit in a `Card flush` with
`framed={false}`. `apps/backoffice/test/route-walk.test.tsx` renders every route for every
role its navigation reaches: a new route joins the walk on its own, and must be linked from
some role's navigation (or the list it sits under) to pass.

## Clarity of outcomes

- Each outcome has one consistent pill and wording: *Auto-approve*, *Refer*, *Auto-decline*,
  plus the case stage (Review, Approval, Offer, Booking, Pending checker, Booking failed,
  Disbursed, Declined).
- A referred or declined case shows its reason codes in plain words and the referral trigger.
- Pending states say what the case is waiting for and who acts next.
- Anything produced by a simulated service carries a visible *Simulated* label.

## Actions and errors

- Every consequential action — submit, recommend, approve, decline, submit booking, check
  booking, retry, change a failure mode — opens a confirmation dialog that states what will
  happen (amount, tenor, who is affected) before it runs.
- API errors are RFC 9457 problem details; show `detail` in words a loan officer understands,
  inline where the action was, never a raw status code or JSON. Branch on a refusal's code
  only through `ProblemCode` from `@loan/core`, never a string literal
  (`house/problem-code-through-constant`).
- The screen mirrors what the API says about the case; it never re-derives a rule. No
  branching on reason-code literals such as "R10" (`house/no-reason-code-literal`: use the
  case's own fields, e.g. `decidedDuringOutage`), and no behaviour keyed on a rule-set or
  scorecard version such as "RS-PL-1" (`house/no-engine-version-literal`: use what the
  decision view carries, e.g. its score-band edges).
- Loading, empty and error states exist for every screen that fetches.

## Money and accessibility

- Amounts are shown only through `formatPeso()` (`house/money-through-formatter`), in the body
  font. A sentence the API wrote (activity summaries, rule values, problem details, toasts) is
  shown through `formatAmountsInText()`, so "₱20000.00" reads "₱20,000.00" like everything
  else; `errorMessage()`, `ConfirmDialog` errors and toasts already do it. Values stacked in a
  column (tables, score contributions, the schedule) are right-aligned with `tabular-nums`: a
  table column that renders `formatPeso()` declares `numeric: true`
  (`house/money-column-numeric`). A single value in a facts block keeps proportional figures.
  Monospace is only for identifiers: references, IDs, account numbers, booking keys, reason
  codes and rule-set versions.
- Text sizes come only from the type scale in `globals.css` `@theme`: `text-2xs` (11px
  labels, table headings), `text-xs` (12), `text-sm` (13), `text-base` (14, body and
  controls), `text-title` (15, card titles), `text-lg` (18), `text-stat` (28), `text-display`
  (32, page titles). No `text-[…px]` (`house/no-arbitrary-text-size`).
- Forms are built only from `Field` with `Input`, `Select` or `Textarea`, laid out with
  `FormGrid` (side by side) or `FormStack` (stacked); never a native control with its own
  classes. Controls and buttons render at the same height.
- `eslint-plugin-jsx-a11y` (recommended) runs on every .tsx; plus the ported nxlvl rules
  `no-title-on-disabled-control`, `require-label-in-name`, `no-ring-color-without-width`,
  `text-size-before-leading`. Visible focus, labels on every input, keyboard-reachable dialogs.
- A field error the API can return is shown even when its input is not rendered in the
  current form branch: next to its field when there is one, otherwise spelled out in the
  dialog's error callout (lesson `ui-ux-20261128-field-error-needs-its-field`).
- An engine figure (affordable amount, PD, indicative repayment) is named as the engine's —
  "Affordable amount (engine)", never a staff word such as "Recommended" — says it is
  indicative and not an offer, and puts its edge value in words ("Nothing is affordable…",
  never ₱0.00). This applies on every screen, not only the case page (lesson
  `ui-ux-20261128-engine-figure-says-basis`).
- A statistic computed on fewer cases than its minimum is not shown as a figure beside its
  thresholds: under an "insufficient data" status it reads "not computed" with the counts
  (lesson `ui-ux-20261128-no-figure-below-minimum`).
- Every interactive part has its states from the shared parts: hover, keyboard focus (never
  the prototype's faint glow: fields — `Input`, `Select`, `Textarea` — show one solid
  gold-700 border, their 1px border plus a 1px inset ring of the same colour, with no offset
  outline, which read as a double border (R7); buttons and every other control keep the
  solid gold-700 ring at a 2px offset, which a dark fill needs), active, disabled (one sunken look;
  a blocked action shows its reason under it), empty, loading and error.

## Lessons

Do not read `lessons.md` whole. Load only the lessons for the files in hand:

```bash
pnpm lessons for <files you are editing or reviewing> --role ui-ux
```

Each line is an instruction with a `Check:`; follow it. `pnpm lessons show <id>` prints the
full story when the reasoning is in question. Lessons a lint rule, check or test enforces are
not listed at all — the rule's message is the lesson, and `pnpm lessons show house/<rule>` has
the why. The grammar and the budget are in the `/lesson` skill (ADR 0016).
