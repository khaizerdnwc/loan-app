import { CASE_STATUSES, type CaseStatus, type CaseSummary, CLOSED_CASE_STATUSES } from "@loan/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import AllCasesPage from "@/app/(staff)/cases/page";
import { inScope, parseScope } from "@/components/case-scope";

// The URL is the filter's state: replace() rewrites it, as the browser would.
const { me, url, router } = vi.hoisted(() => {
  const url = { search: "" };
  return {
    me: { role: "LOAN_OFFICER" as string },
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
  usePathname: () => "/cases",
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(url.search),
}));
vi.mock("@/lib/session", () => ({
  useSession: () => ({ id: "STF-1", fullName: "Paolo Tan", role: me.role }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  me.role = "LOAN_OFFICER";
  url.search = "";
});

const summary = (id: string, status: CaseStatus, name: string): CaseSummary => ({
  id,
  reference: `APP-${id}`,
  applicantName: name,
  productCode: "PL",
  requestedAmount: "100000.00",
  requestedTenorMonths: 12,
  status,
  outcome: null,
  reason: null,
  reasonCount: 0,
  grade: null,
  escalated: false,
  ownerId: null,
  ownerName: null,
  channel: "BRANCH",
  priority: "NORMAL",
  createdAt: "2026-11-28T01:00:00.000Z",
  updatedAt: "2026-11-28T01:00:00.000Z",
  infoRequestDueOn: null,
  infoRequestOverdue: false,
});

const mixed = [
  summary("1", "REVIEW", "Joel Reyes"),
  summary("2", "DISBURSED", "Maria Santos"),
  summary("3", "WITHDRAWN", "Rosa Santos"),
  summary("4", "DRAFT", "Liza Ramos"),
];

function stubList(items: CaseSummary[]) {
  vi.stubGlobal(
    "fetch",
    // The page also reads the stage clocks (/sla/cases): none here.
    vi.fn(
      async (url: string) =>
        new Response(JSON.stringify(String(url).includes("/sla/") ? [] : { items }), {
          status: 200,
        }),
    ),
  );
}

const names = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((r) => within(r).getByRole("link").textContent);

const scopeButton = (label: string, count: number) =>
  screen.getByRole("button", { name: new RegExp(`^${label}\\s*${count}$`) });

describe("All applications scopes (U-5)", () => {
  it.each(
    CASE_STATUSES.map((s) => [s, CLOSED_CASE_STATUSES.includes(s) ? "closed" : "open"] as const),
  )("%s is %s", (status, scope) => {
    expect(inScope(status, scope)).toBe(true);
    expect(inScope(status, scope === "open" ? "closed" : "open")).toBe(false);
    expect(inScope(status, "all")).toBe(true);
  });

  it.each([
    [null, "open"],
    ["closed", "closed"],
    ["all", "all"],
    ["anything", "open"],
  ] as const)("reads ?scope=%s as %s", (value, scope) => {
    expect(parseScope(value)).toBe(scope);
  });
});

describe("All applications screen (U-5)", () => {
  it("opens on In progress, with counts for In progress, Closed and All", async () => {
    stubList(mixed);
    render(<AllCasesPage />);
    await screen.findByRole("table");
    expect(names()).toEqual(["Joel Reyes", "Liza Ramos"]);
    expect(scopeButton("In progress", 2)).toHaveAttribute("aria-pressed", "true");
    expect(scopeButton("Closed", 2)).toBeInTheDocument();
    expect(scopeButton("All", 4)).toBeInTheDocument();
  });

  it("keeps the choice in the URL, so Back from a case restores it", async () => {
    stubList(mixed);
    const replace = vi.spyOn(router, "replace");
    const { rerender } = render(<AllCasesPage />);
    await screen.findByRole("table");
    await userEvent.click(scopeButton("Closed", 2));
    expect(replace).toHaveBeenLastCalledWith("/cases?scope=closed", { scroll: false });
    rerender(<AllCasesPage />);
    expect(names()).toEqual(["Maria Santos", "Rosa Santos"]);
    await userEvent.click(scopeButton("All", 4));
    expect(replace).toHaveBeenLastCalledWith("/cases?scope=all", { scroll: false });
    rerender(<AllCasesPage />);
    expect(names()).toHaveLength(4);
    await userEvent.click(scopeButton("In progress", 2));
    expect(replace).toHaveBeenLastCalledWith("/cases", { scroll: false });
  });

  it("opens on the scope the URL names (coming Back to ?scope=closed)", async () => {
    url.search = "?scope=closed";
    stubList(mixed);
    render(<AllCasesPage />);
    await screen.findByRole("table");
    expect(scopeButton("Closed", 2)).toHaveAttribute("aria-pressed", "true");
    expect(names()).toEqual(["Maria Santos", "Rosa Santos"]);
  });

  it.each([
    ["", [summary("2", "DISBURSED", "Maria Santos")], "No applications in progress."],
    ["?scope=closed", [summary("1", "REVIEW", "Joel Reyes")], "No closed applications yet."],
    ["?scope=all", [], "No applications yet."],
  ])("with nothing in scope %s it says so: %s", async (search, items, sentence) => {
    url.search = search;
    stubList(items);
    render(<AllCasesPage />);
    expect(await screen.findByText(sentence)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("offers New application to a loan officer only", async () => {
    stubList(mixed);
    const { unmount } = render(<AllCasesPage />);
    await screen.findByRole("table");
    expect(screen.getByRole("link", { name: "New application" })).toHaveAttribute(
      "href",
      "/cases/new",
    );
    unmount();
    for (const role of ["APPROVER", "LOAN_OPERATIONS", "COMPLIANCE"]) {
      me.role = role;
      const view = render(<AllCasesPage />);
      await screen.findByRole("table");
      expect(screen.queryByRole("link", { name: "New application" })).toBeNull();
      view.unmount();
    }
  });
});

describe("All applications search in its toolbar (UX-4, R7)", () => {
  // "app-1001" matches Joel only by his reference; "RAMOS" matches Liza only by her name.
  const searchable = [
    summary("1001", "REVIEW", "Joel Reyes"),
    summary("1002", "DRAFT", "Liza Ramos"),
    summary("1003", "DISBURSED", "Maria Santos"),
    summary("1004", "WITHDRAWN", "Rosa Santos"),
  ];
  const box = () => screen.getByRole("searchbox", { name: "Search this list" });
  const toolbar = (container: HTMLElement) =>
    container.querySelector('[data-part="table-toolbar"]') as HTMLElement;

  it("puts a labelled search box in the list's table toolbar beside the scope filter", async () => {
    stubList(searchable);
    const { container } = render(<AllCasesPage />);
    await screen.findByRole("table");
    const bar = toolbar(container);
    expect(within(bar).getByRole("searchbox", { name: "Search this list" })).toBe(box());
    expect(box()).toHaveAttribute("placeholder", "Filter by reference or applicant name");
    expect(within(bar).getByRole("group", { name: "Show applications" })).toBeInTheDocument();
    expect(screen.getAllByRole("searchbox")).toHaveLength(1);
  });

  it.each(["LOAN_OFFICER", "APPROVER", "LOAN_OPERATIONS", "COMPLIANCE"])(
    "gives %s the search box",
    async (role) => {
      me.role = role;
      stubList(searchable);
      render(<AllCasesPage />);
      await screen.findByRole("table");
      expect(box()).toBeInTheDocument();
    },
  );

  it("has no search box while the list holds no case at all", async () => {
    stubList([]);
    render(<AllCasesPage />);
    expect(await screen.findByText("No applications in progress.")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("typing writes ?q= beside the scope, and the list narrows to the matches", async () => {
    url.search = "?scope=all";
    stubList(searchable);
    const replace = vi.spyOn(router, "replace");
    const { rerender } = render(<AllCasesPage />);
    await screen.findByRole("table");
    await userEvent.type(box(), "ramos");
    expect(replace).toHaveBeenLastCalledWith("/cases?scope=all&q=ramos", { scroll: false });
    rerender(<AllCasesPage />);
    expect(names()).toEqual(["Liza Ramos"]);
    expect(box()).toHaveValue("ramos");
  });

  it.each([
    ["app-1001", ["Joel Reyes"]],
    ["RAMOS", ["Liza Ramos"]],
  ])(
    "?q=%s lists only the matching case (by reference or by name, ignoring case), and the box shows it",
    async (q, expected) => {
      url.search = `?q=${q}`;
      stubList(searchable);
      render(<AllCasesPage />);
      await screen.findByRole("table");
      expect(names()).toEqual(expected);
      expect(box()).toHaveValue(q);
    },
  );

  it("filters on the page over GET /cases?view=all: the API is never sent q", async () => {
    url.search = "?q=reyes";
    stubList(searchable);
    render(<AllCasesPage />);
    await screen.findByRole("table");
    const urls = vi.mocked(fetch).mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes("/cases?view=all"))).toBe(true);
    expect(urls.some((u) => u.includes("q="))).toBe(false);
  });

  it("with no match says so, keeps the box, and Clear search keeps the scope and hands focus back to the box", async () => {
    url.search = "?scope=all&q=zzz";
    stubList(searchable);
    const replace = vi.spyOn(router, "replace");
    render(<AllCasesPage />);
    expect(await screen.findByText("No cases match 'zzz'")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(box()).toHaveValue("zzz");
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(replace).toHaveBeenLastCalledWith("/cases?scope=all", { scroll: false });
    expect(box()).toHaveFocus();
  });

  it("keeps q in the URL beside the scope (U-5): the counts follow the search, a scope change keeps it", async () => {
    url.search = "?q=santos";
    stubList(searchable);
    const replace = vi.spyOn(router, "replace");
    const { rerender } = render(<AllCasesPage />);
    expect(await screen.findByText("No cases match 'santos' in this view")).toBeInTheDocument();
    // Both Santos cases are closed; the counts are of the matches only.
    expect(scopeButton("In progress", 0)).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(scopeButton("Closed", 2));
    expect(replace).toHaveBeenLastCalledWith("/cases?scope=closed&q=santos", { scroll: false });
    rerender(<AllCasesPage />);
    expect(names()).toEqual(["Maria Santos", "Rosa Santos"]);
    expect(box()).toHaveValue("santos");
    // Clearing the box drops q and keeps the scope; the counts are of every case again.
    await userEvent.clear(box());
    expect(replace).toHaveBeenLastCalledWith("/cases?scope=closed", { scroll: false });
    rerender(<AllCasesPage />);
    expect(scopeButton("All", 4)).toBeInTheDocument();
  });

  it("announces counts only in its live line, never the query", async () => {
    url.search = "?scope=all&q=santos";
    stubList(searchable);
    render(<AllCasesPage />);
    await screen.findByRole("table");
    await vi.waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("2 of 4 match"));
    expect(screen.getByRole("status")).not.toHaveTextContent("santos");
  });
});
