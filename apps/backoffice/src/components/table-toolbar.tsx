"use client";

import { Button, cn, EmptyState, formatNumber, Input } from "@loan/ui";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useId, useState } from "react";

/**
 * A list screen's URL as its state (UX-8): read a parameter, or change some and keep the rest.
 * An empty value removes the parameter, so the default view has a clean URL. It replaces the
 * history entry (no entry per keystroke); Back from a record opened from the list returns to
 * the URL with the search and filters in force. A page using it wraps its body in `<Suspense>`
 * (useSearchParams).
 */
export function useListUrl() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return {
    get: (key: string): string => params.get(key) ?? "",
    set: (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
  };
}

/**
 * Whether any of a row's fields contains the search, ignoring case and surrounding spaces; an
 * empty search matches every row. Searching is on the page, over the rows already fetched (no
 * endpoint takes a search).
 */
export function matchesText(q: string, ...fields: (string | null | undefined)[]): boolean {
  const text = q.trim().toLowerCase();
  if (!text) return true;
  return fields.some((f) => f?.toLowerCase().includes(text));
}

export interface TableToolbarSearch {
  /** The search in force, as the URL holds it (`?q=`). */
  value: string;
  /** Called with the trimmed text on every change; the page writes it to the URL. */
  onChange: (q: string) => void;
  /** What the box searches, as an example ("Reference or applicant name"). */
  placeholder: string;
}

/**
 * The one toolbar over a list (ADR 0024, UX-8): a labelled search box on the left and the
 * screen's own filters (segmented filters, selects) beside it, wrapping on a phone. The box is
 * named "Search this list", never "Search" (the audit log's own button) and never a nav label
 * (the journeys find nav links by name, unscoped); its placeholder says it filters this list,
 * so it never reads like the top bar's case search. While a search is in force, a live line
 * says how many rows match (counts only). A page passes no `search` while its list is empty:
 * there is nothing to search.
 *
 * The box follows the URL: typing updates `?q=` (through `onChange`); a change made elsewhere
 * (Back, a reload, Clear search) puts the URL's value back in the box. Values the box itself
 * sent are not echoed back, so a slow URL update never eats a keystroke.
 */
export function TableToolbar({
  search,
  matched,
  children,
}: {
  search?: TableToolbarSearch;
  /** Rows matching the search and the total, for the live line; shown only while searching. */
  matched?: { shown: number; total: number };
  /** The screen's filters. */
  children?: ReactNode;
}) {
  if (!search && !children) return null;
  return (
    <div
      data-part="table-toolbar"
      className="mb-4 flex flex-wrap items-center justify-between gap-3"
    >
      {search && <SearchBox {...search} />}
      {children && (
        // With no search box (the audit log's server-side filters), the filters take the row.
        <div
          className={cn(
            "flex max-w-full min-w-0 flex-wrap items-center gap-3",
            !search && "w-full",
          )}
        >
          {children}
        </div>
      )}
      {search && matched && (
        <MatchStatus
          text={
            search.value
              ? `${formatNumber(matched.shown)} of ${formatNumber(matched.total)} match`
              : ""
          }
        />
      )}
    </div>
  );
}

/** How long typing must pause before the live line changes, so it is not read per keystroke. */
const STATUS_PAUSE_MS = 400;

/**
 * The live line: counts only, never the query (a screen reader would repeat what was just
 * typed); written after a short pause in typing. The query itself shows in `NoMatches`.
 */
function MatchStatus({ text }: { text: string }) {
  const [said, setSaid] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSaid(text), STATUS_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <p role="status" className="w-full text-xs text-mist-500 empty:hidden">
      {said}
    </p>
  );
}

/** Hand focus back to the list's search box (marked `data-list-search`) after Clear search. */
function focusListSearch(): void {
  document.querySelector<HTMLInputElement>("[data-list-search]")?.focus();
}

function SearchBox({ value, onChange, placeholder }: TableToolbarSearch) {
  const id = useId();
  const [text, setText] = useState(value);
  // Values this box sent that the URL has not shown yet, oldest first.
  const [sent, setSent] = useState<string[]>([]);
  const [seen, setSeen] = useState(value);
  // Adjusted during render (not in an effect) when the URL's value changes.
  if (seen !== value) {
    setSeen(value);
    const at = sent.indexOf(value);
    if (at >= 0) {
      setSent(sent.slice(at + 1));
    } else {
      setSent([]);
      if (value !== text.trim()) setText(value);
    }
  }
  return (
    <div className="w-full min-w-0 min-[640px]:max-w-sm min-[640px]:flex-1">
      <label htmlFor={id} className="sr-only">
        Search this list
      </label>
      <Input
        id={id}
        type="search"
        value={text}
        placeholder={placeholder}
        autoComplete="off"
        data-list-search=""
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          const q = next.trim();
          if (q !== text.trim()) {
            setSent((s) => [...s, q]);
            onChange(q);
          }
        }}
      />
    </div>
  );
}

/**
 * A search that matches nothing: names the search and offers to clear it (the filters stay).
 * `what` is the plural the list holds ("cases", "drafts"). `inView` adds "in this view" when a
 * filter is narrowing the list, as All applications says it. Clear search hands focus back to
 * the search box, since the button itself goes away with the message.
 */
export function NoMatches({
  query,
  what,
  hint,
  onClear,
  inView = false,
}: {
  query: string;
  what: string;
  hint: string;
  onClear: () => void;
  inView?: boolean;
}) {
  return (
    <EmptyState
      title={`No ${what} match '${query}'${inView ? " in this view" : ""}`}
      hint={
        <>
          {hint}{" "}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onClear();
              focusListSearch();
            }}
          >
            Clear search
          </Button>
        </>
      }
    />
  );
}
