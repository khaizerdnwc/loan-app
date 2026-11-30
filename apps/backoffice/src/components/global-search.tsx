"use client";

import type { ApplicantView, CaseList, CaseSummary, Role } from "@loan/core";
import { Button, cn, formatNumber, formatPeso, Icon, Input, StagePill } from "@loan/ui";
import { useRouter } from "next/navigation";
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { matchesSearch } from "@/components/case-scope";
import { api, errorMessage } from "@/lib/api";
import type { NavGroup } from "@/lib/navigation";

/** Characters typed before the results open. */
export const SEARCH_MIN_CHARS = 2;
/** The pause in typing before the results follow the field. */
export const SEARCH_DEBOUNCE_MS = 250;
/** How long the fetched cases (and customers) serve the search before a fresh read. */
export const SEARCH_CACHE_MS = 60_000;
const SCREEN_CAP = 5;
const CASE_CAP = 6;
const CUSTOMER_CAP = 4;

export interface ScreenHit {
  href: string;
  label: string;
  heading: string;
}

/**
 * The role's screens matching a query, ranked as mifos-web-app's header search does: labels
 * that start with it, then labels with a word that starts with it, then labels that contain
 * it; the navigation order breaks ties. A screen in two groups is listed once.
 */
export function rankScreens(groups: NavGroup[], query: string, cap = SCREEN_CAP): ScreenHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const seen = new Set<string>();
  const hits: { hit: ScreenHit; rank: number; order: number }[] = [];
  for (const group of groups) {
    for (const item of group.items) {
      if (seen.has(item.href)) continue;
      seen.add(item.href);
      const label = item.label.toLowerCase();
      const rank = label.startsWith(q)
        ? 0
        : label.split(/\s+/).some((w) => w.startsWith(q))
          ? 1
          : label.includes(q)
            ? 2
            : -1;
      if (rank >= 0)
        hits.push({
          hit: { href: item.href, label: item.label, heading: group.heading },
          rank,
          order: hits.length,
        });
    }
  }
  return hits
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .slice(0, cap)
    .map((h) => h.hit);
}

/** The roles that read cases (GET /cases): everyone but the administrator. */
function readsCases(role: Role): boolean {
  return role !== "ADMIN";
}

/** The roles that read the applicant register (GET /applicants): the loan officer only. */
function readsCustomers(role: Role): boolean {
  return role === "LOAN_OFFICER";
}

/**
 * What the search is named, what its field suggests and what its narrow-screen icon button is
 * called, by what the role can find.
 */
export function searchCopy(role: Role): { name: string; placeholder: string; opener: string } {
  if (!readsCases(role))
    return { name: "Search screens", placeholder: "Search screens", opener: "Find a screen" };
  if (readsCustomers(role))
    return {
      name: "Search screens and cases",
      placeholder: "Search screens, customers or references",
      opener: "Find a screen or case",
    };
  return {
    name: "Search screens and cases",
    placeholder: "Search screens or references",
    opener: "Find a screen or case",
  };
}

/** Where "See all results" goes: All applications' own search, over every case. */
export function seeAllHref(query: string): string {
  return `/cases?scope=all&q=${encodeURIComponent(query.trim())}`;
}

/** A customer's cases in the case list: those under their full name (case-insensitive). */
function applicationsOf(cases: CaseSummary[], fullName: string): CaseSummary[] {
  const name = fullName.trim().toLowerCase();
  return cases.filter((c) => c.applicantName.trim().toLowerCase() === name);
}

/** "No applications yet", "1 application", "2 applications". */
export function applicationsCaption(count: number): string {
  if (count === 0) return "No applications yet";
  return `${formatNumber(count)} ${count === 1 ? "application" : "applications"}`;
}

interface Records {
  cases: CaseSummary[] | null;
  customers: ApplicantView[] | null;
  /** A read of the cases that failed, in words; screens still search. */
  error: string | null;
  loading: boolean;
}

/**
 * The cases (and, for the loan officer, the applicant register) the search reads: fetched on
 * first use (focus or typing), not with every page, and kept for SEARCH_CACHE_MS.
 */
function useRecords(role: Role): { records: Records; ensure: () => void } {
  const [records, setRecords] = useState<Records>({
    cases: null,
    customers: null,
    error: null,
    loading: false,
  });
  const fetchedAt = useRef(0);
  const inFlight = useRef(false);
  const ensure = useCallback(() => {
    if (!readsCases(role) || inFlight.current) return;
    if (fetchedAt.current && Date.now() - fetchedAt.current < SEARCH_CACHE_MS) return;
    inFlight.current = true;
    setRecords((r) => ({ ...r, loading: true }));
    void Promise.allSettled([
      api<CaseList>("/cases?view=all"),
      readsCustomers(role) ? api<ApplicantView[]>("/applicants") : Promise.resolve(null),
    ]).then(([cases, customers]) => {
      inFlight.current = false;
      // A failed read is tried again on the next use, not served from the cache.
      fetchedAt.current = cases.status === "fulfilled" ? Date.now() : 0;
      setRecords((r) => ({
        cases: cases.status === "fulfilled" ? cases.value.items : r.cases,
        customers: customers.status === "fulfilled" ? customers.value : r.customers,
        error: cases.status === "rejected" ? errorMessage(cases.reason) : null,
        loading: false,
      }));
    });
  }, [role]);
  return { records, ensure };
}

interface Option {
  id: string;
  href: string;
  content: ReactNode;
}

interface Group {
  key: string;
  heading: string;
  options: Option[];
}

/**
 * The top bar's global search (R8b, UX-13), after mifos-web-app's header search: a typeahead
 * under an inline field, built as the APG combobox with a listbox popup.
 *
 * - It opens at SEARCH_MIN_CHARS characters, SEARCH_DEBOUNCE_MS after typing stops, with up to
 *   five screens (the role's own navigation, `navFor`), six cases (reference or applicant name,
 *   the same match as All applications' search) and, for the loan officer, four customers (GET
 *   /applicants, which only that role reads; each says how many applications they have, opens
 *   the case when there is exactly one, and otherwise All applications searching the name),
 *   then "See all results for '<q>'" (All applications searching every case). The
 *   administrator, who reads no cases, finds screens only, with no See all.
 * - Arrow keys move through the options while focus stays in the field (none is active until
 *   an arrow is pressed); Enter opens the active one, or See all when none is; Escape closes.
 *   Choosing one clears the field and goes there.
 * - "Searching…" and "No results found" are status lines, not options; a polite live region
 *   says the same, or the number of results (never the query).
 * - Under 860px it is an icon button ("Find a screen or case"; "Find a screen" for the
 *   administrator) that opens the field across the top bar, with a "Close search" button;
 *   Escape with the results closed, or Close search, shuts it and returns focus to the icon
 *   button.
 *
 * Names: "Search screens and cases" (or "Search screens"), never plain "Search" (the audit
 * log's button) and no nav label (the browser journeys find nav links by name, unscoped).
 */
export function GlobalSearch({ role, groups }: { role: Role; groups: NavGroup[] }) {
  const router = useRouter();
  const copy = searchCopy(role);
  const baseId = useId();
  const listId = `${baseId}-list`;
  const panelId = `${baseId}-panel`;
  const inputRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [expanded, setExpanded] = useState(false);
  const { records, ensure } = useRecords(role);

  // The results follow the field after a pause in typing.
  useEffect(() => {
    const next = text.trim();
    if (next === query) return;
    const timer = setTimeout(() => {
      setQuery(next);
      // New results: nothing is active until an arrow is pressed.
      setActive(-1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, query]);
  // Opened under 860px: the field takes focus. Closed by Escape or Close search: focus goes back
  // to the icon button that opened it (not after a blur, which already put focus somewhere,
  // nor after choosing a result, which navigates).
  const returnFocus = useRef(false);
  useEffect(() => {
    if (expanded) inputRef.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      openerRef.current?.focus();
    }
  }, [expanded]);
  /** Close the narrow-screen field and hand focus back to its icon button. */
  function collapse() {
    returnFocus.current = true;
    setOpen(false);
    setActive(-1);
    setExpanded(false);
  }

  const typed = text.trim();
  const showing = open && typed.length >= SEARCH_MIN_CHARS;
  const pending = typed !== query || records.loading;

  const groupsShown: Group[] = [];
  if (showing && !pending) {
    const screens = rankScreens(groups, query);
    if (screens.length)
      groupsShown.push({
        key: "screens",
        heading: "Screens",
        options: screens.map((s) => ({
          id: `screen-${s.href}`,
          href: s.href,
          content: (
            <>
              <Icon name="grid" className="size-4 shrink-0 text-mist-600" />
              <span className="min-w-0 flex-1 truncate font-semibold text-ink-900">{s.label}</span>
              <span className="shrink-0 text-xs text-mist-600">{s.heading}</span>
            </>
          ),
        })),
      });
    const cases = (records.cases ?? []).filter((c) => matchesSearch(c, query)).slice(0, CASE_CAP);
    if (cases.length)
      groupsShown.push({
        key: "cases",
        heading: "Cases",
        options: cases.map((c) => ({
          id: `case-${c.id}`,
          href: `/cases/${c.id}`,
          content: (
            <>
              <span className="shrink-0 font-mono text-xs font-bold text-ink-900">
                {c.reference}
              </span>
              <span className="min-w-0 flex-1 truncate text-ink-800">{c.applicantName}</span>
              <StagePill status={c.status} />
              <span className="shrink-0 text-xs font-bold text-ink-900 tabular-nums">
                {formatPeso(c.requestedAmount)}
              </span>
            </>
          ),
        })),
      });
    const lower = query.toLowerCase();
    const customers = (records.customers ?? [])
      .filter((a) => a.fullName.toLowerCase().includes(lower))
      .slice(0, CUSTOMER_CAP);
    if (customers.length)
      groupsShown.push({
        key: "customers",
        heading: "Customers",
        options: customers.map((a) => {
          // Their applications, counted in the case list already read (a case summary carries
          // the applicant's name, not their id, so the full name is the match): exactly one
          // opens that case; otherwise All applications searching the name, over every case.
          const theirs = applicationsOf(records.cases ?? [], a.fullName);
          return {
            id: `customer-${a.id}`,
            href: theirs.length === 1 ? `/cases/${theirs[0]?.id}` : seeAllHref(a.fullName),
            content: (
              <>
                {/* No person icon in the set yet: the file icon stands for their file. */}
                <Icon name="file" className="size-4 shrink-0 text-mist-600" />
                <span className="min-w-0 flex-1 truncate font-semibold text-ink-900">
                  {a.fullName}
                </span>
                <span className="shrink-0 text-xs text-mist-600">
                  {applicationsCaption(theirs.length)}
                </span>
              </>
            ),
          };
        }),
      });
  }
  const found = groupsShown.reduce((n, g) => n + g.options.length, 0);
  const seeAll: Option | null =
    readsCases(role) && found > 0
      ? {
          id: "see-all",
          href: seeAllHref(query),
          content: (
            <>
              <Icon name="search" className="size-4 shrink-0 text-mist-600" />
              <span className="min-w-0 flex-1 truncate font-semibold text-ink-900">
                See all results for &lsquo;{query}&rsquo;
              </span>
            </>
          ),
        }
      : null;
  const flat = [...groupsShown.flatMap((g) => g.options), ...(seeAll ? [seeAll] : [])];
  const optionId = (o: Option) => `${baseId}-${o.id}`;
  const activeOption = active >= 0 ? flat[active] : undefined;
  const activeId = activeOption ? optionId(activeOption) : undefined;

  // Keep the active option in sight inside the scrolling list.
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeId]);

  const status = !showing
    ? ""
    : pending
      ? "Searching…"
      : found === 0
        ? "No results found"
        : `${found} ${found === 1 ? "result" : "results"}`;

  function go(href: string) {
    setText("");
    setQuery("");
    setOpen(false);
    setActive(-1);
    setExpanded(false);
    router.push(href);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!showing) {
        setOpen(true);
        return;
      }
      if (!flat.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) =>
        i < 0 ? (step > 0 ? 0 : flat.length - 1) : (i + step + flat.length) % flat.length,
      );
    } else if (e.key === "Enter") {
      if (typed.length < SEARCH_MIN_CHARS) return;
      e.preventDefault();
      if (showing && activeOption) go(activeOption.href);
      else if (readsCases(role)) go(seeAllHref(typed));
    }
  }

  // Escape anywhere in the search (the field, or Close search under 860px): close the list
  // first if it is open, otherwise close the narrow-screen field, focus back on its opener.
  function onEscape(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Escape") return;
    if (showing) {
      e.preventDefault();
      setOpen(false);
      setActive(-1);
    } else if (expanded) {
      e.preventDefault();
      collapse();
    }
  }

  // Focus leaving the whole search (the field and Close search) closes the results and the
  // narrow-screen field, so the overlay never covers where focus went (WCAG 2.4.11). The
  // options never take focus (a press on one is kept from blurring the field).
  function onBlur(e: FocusEvent<HTMLDivElement>) {
    if (wrapRef.current?.contains(e.relatedTarget as Node | null)) return;
    setOpen(false);
    setActive(-1);
    setExpanded(false);
  }

  return (
    <div className="relative flex min-w-0 shrink-[3] justify-end min-[860px]:w-88">
      {/* Under 860px: an icon button that opens the field across the top bar (hidden while
          the field is open, and kept in the DOM so focus can come back to it). */}
      <button
        ref={openerRef}
        type="button"
        hidden={expanded}
        aria-label={copy.opener}
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => {
          ensure();
          setExpanded(true);
        }}
        className="grid size-11 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-700 hover:bg-mist-050 min-[860px]:hidden"
      >
        <Icon name="search" className="size-5" />
      </button>
      {/* The container catches focus leaving and Escape for everything inside it; it is not
          itself a control (the field and Close search are). */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: focusout and Escape bubbling from the field and Close search */}
      <div // eslint-disable-line jsx-a11y/no-static-element-interactions -- see above
        ref={wrapRef}
        id={panelId}
        data-testid="global-search"
        onBlur={onBlur}
        onKeyDown={onEscape}
        className={cn(
          "min-w-0",
          expanded
            ? "fixed inset-x-0 top-0 z-30 flex items-center gap-2 border-b border-line bg-surface px-4 py-3 min-[860px]:static min-[860px]:z-auto min-[860px]:block min-[860px]:w-full min-[860px]:border-0 min-[860px]:bg-transparent min-[860px]:p-0"
            : "hidden min-[860px]:block min-[860px]:w-full",
        )}
      >
        <div className="relative w-full">
          <Input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label={copy.name}
            aria-expanded={showing}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            autoComplete="off"
            spellCheck={false}
            placeholder={copy.placeholder}
            value={text}
            onFocus={ensure}
            onChange={(e) => {
              ensure();
              setText(e.target.value);
              setOpen(true);
            }}
            onKeyDown={onKeyDown}
          />
          <div
            hidden={!showing}
            data-testid="global-search-results"
            className="absolute top-full right-0 z-30 mt-2 max-h-[70vh] w-full min-w-72 overflow-y-auto rounded-card border border-line-soft bg-surface p-1.5 shadow-card"
          >
            {showing && (pending || found === 0) && (
              <p className="px-3 py-2 text-sm text-mist-500">
                {pending ? "Searching…" : "No results found"}
              </p>
            )}
            {showing && !pending && records.error && (
              <p className="px-3 py-2 text-xs text-mist-500">
                Cases could not be read just now ({records.error}); screens are still listed.
              </p>
            )}
            {/* Always in the DOM: the field's aria-controls names it. */}
            <div id={listId} role="listbox" aria-label={copy.name}>
              {groupsShown.map((g) => (
                // biome-ignore lint/a11y/useSemanticElements: an APG listbox groups its options with role="group"; a fieldset is not allowed inside a listbox.
                <div
                  key={g.key}
                  role="group"
                  aria-labelledby={`${baseId}-${g.key}`}
                  className="py-1"
                >
                  <div
                    role="presentation"
                    id={`${baseId}-${g.key}`}
                    className="px-3 pt-1 pb-1 text-2xs font-bold tracking-widest text-mist-500 uppercase"
                  >
                    {g.heading}
                  </div>
                  {g.options.map((o) => (
                    <SearchOption
                      key={o.id}
                      id={optionId(o)}
                      active={activeOption === o}
                      onChoose={() => go(o.href)}
                    >
                      {o.content}
                    </SearchOption>
                  ))}
                </div>
              ))}
              {seeAll && (
                <div role="presentation" className="mt-1 border-t border-line-soft pt-1">
                  <SearchOption
                    id={optionId(seeAll)}
                    active={activeOption === seeAll}
                    onChoose={() => go(seeAll.href)}
                  >
                    {seeAll.content}
                  </SearchOption>
                </div>
              )}
            </div>
          </div>
        </div>
        {/* The narrow-screen field's own way out (Escape also closes it). Rendered only while
            open, so no other journey's "Close" lookup can meet it. */}
        {expanded && (
          <span className="shrink-0 min-[860px]:hidden">
            <Button
              variant="ghost"
              size="sm"
              // Keep focus in the field until the click lands (a browser that does not focus
              // buttons on press would otherwise blur the field and close it first).
              onMouseDown={(e) => e.preventDefault()}
              onClick={collapse}
            >
              Close search
            </Button>
          </span>
        )}
        {/* States and counts only, never the query. */}
        <div aria-live="polite" className="sr-only">
          {status}
        </div>
      </div>
    </div>
  );
}

/**
 * One option of the search's listbox. Focus stays in the field (aria-activedescendant), so a
 * press must not take it (mousedown is prevented), and the keyboard reaches it by the arrows,
 * not Tab; the active one is tinted and outlined in gold-700.
 */
function SearchOption({
  id,
  active,
  onChoose,
  children,
}: {
  id: string;
  active: boolean;
  onChoose: () => void;
  children: ReactNode;
}) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onChoose}
      // The field handles the keyboard; this only covers an option focused some other way.
      onKeyDown={(e) => {
        if (e.key === "Enter") onChoose();
      }}
      className={cn(
        "flex cursor-pointer items-center gap-2.5 rounded-btn px-3 py-2 text-sm",
        active ? "bg-mist-100 ring-2 ring-gold-700 ring-inset" : "hover:bg-mist-050",
      )}
    >
      {children}
    </div>
  );
}
