import { SegmentedFilter } from "@loan/ui";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import {
  matchesText,
  NoMatches,
  TableToolbar,
  type TableToolbarSearch,
  useListUrl,
} from "@/components/table-toolbar";

// The URL is the list's state: replace() rewrites it, as the browser would.
const { url, router } = vi.hoisted(() => {
  const url = { search: "" };
  return {
    url,
    router: {
      push: () => {},
      replace: (href: string) => {
        url.search = href.includes("?") ? href.slice(href.indexOf("?")) : "";
      },
    },
  };
});
vi.mock("next/navigation", () => ({
  usePathname: () => "/queue",
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(url.search),
}));

afterEach(() => {
  vi.restoreAllMocks();
  url.search = "";
});

describe("matchesText", () => {
  it("matches any field containing the search, ignoring case and surrounding spaces", () => {
    expect(matchesText("  nina ", "Nina Cruz", "APP-1001")).toBe(true);
    expect(matchesText("app-1001", "Nina Cruz", "APP-1001")).toBe(true);
    expect(matchesText("ramon", "Nina Cruz", null, undefined)).toBe(false);
  });

  it("an empty search matches every row", () => {
    expect(matchesText("", null)).toBe(true);
    expect(matchesText("   ", "x")).toBe(true);
  });
});

/** Reads `?stage=` and applies the given changes on click. */
function Probe({ changes }: { changes: Record<string, string | null> }) {
  const list = useListUrl();
  return (
    <button type="button" onClick={() => list.set(changes)}>
      Change {list.get("stage") || "none"}
    </button>
  );
}

describe("useListUrl (UX-8)", () => {
  it("changes one parameter and keeps the others, replacing the history entry", async () => {
    url.search = "?owner=mine&stage=REVIEW";
    const replace = vi.spyOn(router, "replace");
    render(<Probe changes={{ q: "nina" }} />);
    expect(screen.getByRole("button")).toHaveTextContent("Change REVIEW");
    await userEvent.click(screen.getByRole("button"));
    expect(replace).toHaveBeenLastCalledWith("/queue?owner=mine&stage=REVIEW&q=nina", {
      scroll: false,
    });
  });

  it("an empty value removes its parameter; nothing left gives the bare path", async () => {
    url.search = "?q=nina";
    const replace = vi.spyOn(router, "replace");
    render(<Probe changes={{ q: "", stage: null }} />);
    await userEvent.click(screen.getByRole("button"));
    expect(replace).toHaveBeenLastCalledWith("/queue", { scroll: false });
  });
});

describe("TableToolbar (UX-8)", () => {
  const box = () => screen.getByRole("searchbox", { name: "Search this list" });

  function toolbar(
    search: Partial<TableToolbarSearch> = {},
    matched?: { shown: number; total: number },
  ) {
    return (
      <TableToolbar
        search={{ value: "", onChange: () => {}, placeholder: "Reference or name", ...search }}
        matched={matched}
      >
        <SegmentedFilter
          label="Filter by stage"
          value="ALL"
          onChange={() => {}}
          options={[{ value: "ALL", label: "All", count: 3 }]}
        />
      </TableToolbar>
    );
  }

  it("shows a labelled search box beside the screen's filters, and no control named exactly Search", () => {
    render(toolbar());
    expect(box()).toHaveAttribute("placeholder", "Reference or name");
    expect(screen.getByRole("group", { name: "Filter by stage" })).toBeInTheDocument();
    // The audit log's own button is "Search"; the e2e finds it by that exact name.
    expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
    expect(screen.queryByRole("searchbox", { name: "Search" })).toBeNull();
  });

  it("sends the trimmed text on each change, once per real change", async () => {
    const onChange = vi.fn();
    render(toolbar({ onChange }));
    await userEvent.type(box(), "ni ");
    expect(onChange.mock.calls.map((c) => c[0])).toEqual(["n", "ni"]);
    expect(box()).toHaveValue("ni ");
  });

  it("shows the URL's search on load, and follows a change made elsewhere (Back, Clear search)", () => {
    const { rerender } = render(toolbar({ value: "nina" }));
    expect(box()).toHaveValue("nina");
    rerender(toolbar({ value: "ramon" }));
    expect(box()).toHaveValue("ramon");
    rerender(toolbar({ value: "" }));
    expect(box()).toHaveValue("");
  });

  it("does not echo back a value it sent, so a slow URL update never eats a keystroke", async () => {
    const { rerender } = render(toolbar());
    await userEvent.type(box(), "nin");
    // The URL catches up one value at a time, behind the typing.
    rerender(toolbar({ value: "n" }));
    expect(box()).toHaveValue("nin");
    rerender(toolbar({ value: "nin" }));
    expect(box()).toHaveValue("nin");
  });

  it("announces counts only, never the query, and only after a 400 ms pause in typing", () => {
    vi.useFakeTimers();
    try {
      const status = () => screen.getByRole("status");
      const { rerender } = render(toolbar({ value: "" }, { shown: 4, total: 4 }));
      expect(status()).toBeEmptyDOMElement();
      rerender(toolbar({ value: "nina" }, { shown: 1, total: 4 }));
      // Not yet: the line waits for a pause, so it is not read per keystroke.
      act(() => vi.advanceTimersByTime(399));
      expect(status()).toBeEmptyDOMElement();
      act(() => vi.advanceTimersByTime(1));
      expect(status()).toHaveTextContent("1 of 4 match");
      expect(status().textContent).not.toContain("nina");
      rerender(toolbar({ value: "" }, { shown: 4, total: 4 }));
      act(() => vi.advanceTimersByTime(400));
      expect(status()).toBeEmptyDOMElement();
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders the filters alone when the list has no search box (the audit log)", () => {
    render(
      <TableToolbar>
        <span>Server filters</span>
      </TableToolbar>,
    );
    expect(screen.getByText("Server filters")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("renders nothing with neither a search nor filters (an empty list offers no search)", () => {
    const { container } = render(<TableToolbar />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("NoMatches", () => {
  it("names the search, clears it and hands focus back to the search box", async () => {
    const onClear = vi.fn();
    render(
      <>
        {toolbarAlone()}
        <NoMatches query="zzz" what="drafts" hint="Search by name." onClear={onClear} />
      </>,
    );
    expect(screen.getByText("No drafts match 'zzz'")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(onClear).toHaveBeenCalledOnce();
    expect(screen.getByRole("searchbox", { name: "Search this list" })).toHaveFocus();
  });

  it("adds 'in this view' while a filter narrows the list", () => {
    render(<NoMatches query="zzz" what="cases" hint="Search." onClear={() => {}} inView />);
    expect(screen.getByText("No cases match 'zzz' in this view")).toBeInTheDocument();
  });
});

/** A toolbar with only its search box. */
function toolbarAlone() {
  return <TableToolbar search={{ value: "zzz", onChange: () => {}, placeholder: "Filter" }} />;
}
