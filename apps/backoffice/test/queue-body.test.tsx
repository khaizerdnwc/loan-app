import type { CaseStatus, CaseSummary, Role } from "@loan/core";
import { ToastProvider } from "@loan/ui";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, vi } from "vitest";
import QueuePage from "@/app/(staff)/queue/page";
import { QueueBody, type StageFilter } from "@/components/queue-body";

// The URL is the queue's state: replace() rewrites it, as the browser would.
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
vi.mock("@/lib/session", () => ({
  useSession: () => ({ id: "STF-PAOLO", fullName: "Paolo Tan", role: "LOAN_OFFICER" }),
}));
// The page shows the queue to a role with a work queue (`hasWorkQueue`): the loan officer has one.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  url.search = "";
});

function summary(id: string, status: CaseStatus, patch: Partial<CaseSummary> = {}): CaseSummary {
  return {
    id,
    reference: `APP-${id}`,
    applicantName: `Applicant ${id}`,
    productCode: "PL",
    requestedAmount: "150000.00",
    requestedTenorMonths: 24,
    status,
    outcome: status === "DRAFT" ? null : "REFER",
    reason: status === "DRAFT" ? null : "Thin bureau file",
    reasonCount: status === "DRAFT" ? 0 : 1,
    grade: status === "DRAFT" ? null : "C",
    escalated: false,
    ownerId: null,
    ownerName: null,
    channel: "BRANCH",
    priority: "NORMAL",
    createdAt: "2026-11-27T02:00:00.000Z",
    updatedAt: "2026-11-27T02:00:00.000Z",
    infoRequestDueOn: null,
    infoRequestOverdue: false,
    ...patch,
  };
}

/** The body with its own filter state, as the page holds it. */
function Harness({
  staffRole,
  items,
  initial = "ALL",
}: {
  staffRole: Role;
  items: CaseSummary[];
  initial?: StageFilter;
}) {
  const [stage, setStage] = useState<StageFilter>(initial);
  return (
    <QueueBody
      staffRole={staffRole}
      items={items}
      stage={stage}
      onStage={setStage}
      empty="Queue is clear."
    />
  );
}

const figures = () =>
  within(screen.getByRole("list", { name: "Queue figures" }))
    .getAllByRole("listitem")
    .map((li) => li.textContent);

const rows = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((r) => within(r).getByRole("link").textContent);

const officerQueue = [
  summary("1", "REVIEW"),
  summary("2", "DRAFT"),
  summary("3", "REVIEW"),
  summary("4", "REVIEW"),
];

describe("queue figures and the stage filter", () => {
  it("counts the queue and each stage it holds, in lifecycle order", () => {
    render(<Harness staffRole="LOAN_OFFICER" items={officerQueue} />);
    expect(figures()).toEqual(["In my queue4", "Draft1", "In review3"]);
  });

  it("filters the table to the chosen stage, and back to all", async () => {
    render(<Harness staffRole="LOAN_OFFICER" items={officerQueue} />);
    const filter = screen.getByRole("group", { name: "Filter by stage" });
    expect(within(filter).getByRole("button", { name: /^All/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(within(filter).getByRole("button", { name: /^Draft/ }));
    expect(within(filter).getByRole("button", { name: /^Draft/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(rows()).toEqual(["Applicant 2"]);
    await userEvent.click(within(filter).getByRole("button", { name: /^All/ }));
    expect(rows()).toHaveLength(4);
  });

  it("a single-stage queue shows only the total and no filter", () => {
    render(
      <Harness
        staffRole="LOAN_OPERATIONS"
        items={[summary("1", "BOOKING"), summary("2", "BOOKING")]}
      />,
    );
    expect(figures()).toEqual(["In my queue2"]);
    expect(screen.queryByRole("group", { name: "Filter by stage" })).not.toBeInTheDocument();
    expect(rows()).toHaveLength(2);
  });

  it("a chosen stage that has left the queue falls back to all, so nothing is hidden", () => {
    render(
      <Harness
        staffRole="LOAN_OFFICER"
        initial="DRAFT"
        items={[summary("1", "REVIEW"), summary("3", "APPROVAL")]}
      />,
    );
    expect(rows()).toEqual(["Applicant 1", "Applicant 3"]);
    expect(
      within(screen.getByRole("group", { name: "Filter by stage" })).getByRole("button", {
        name: /^All/,
      }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("shows Escalated only on the approver's queue, where escalated cases land", () => {
    const { unmount } = render(
      <Harness
        staffRole="APPROVER"
        items={[summary("1", "APPROVAL", { escalated: true }), summary("2", "APPROVAL")]}
      />,
    );
    expect(figures()).toEqual(["In my queue2", "Escalated1from a lower approval limit"]);
    unmount();
    render(<Harness staffRole="LOAN_OFFICER" items={officerQueue} />);
    expect(figures().some((f) => f?.startsWith("Escalated"))).toBe(false);
  });

  it("lays the figures out as the prototype's grid: one a row on a phone, two, then four", () => {
    render(<Harness staffRole="LOAN_OFFICER" items={officerQueue} />);
    const list = screen.getByRole("list", { name: "Queue figures" });
    expect(list).toHaveAttribute("data-layout", "figures-grid");
    expect(list.className).toMatch(/(^| )grid-cols-1( |$)/);
    expect(list.className).toMatch(/min-\[521px\]:grid-cols-2/);
    expect(list.className).toMatch(/min-\[1101px\]:grid-cols-4/);
    // No fixed card width: a card fills its column at 390px.
    for (const li of within(list).getAllByRole("listitem")) {
      expect(li.className).not.toMatch(/max-w-/);
    }
  });
});

/** The body with its own search state, as the page holds it in the URL. */
function Searching({ items }: { items: CaseSummary[] }) {
  const [stage, setStage] = useState<StageFilter>("ALL");
  const [q, setQ] = useState("");
  return (
    <QueueBody
      staffRole="LOAN_OFFICER"
      items={items}
      stage={stage}
      onStage={setStage}
      empty="Queue is clear."
      search={{ value: q, onChange: setQ }}
    />
  );
}

describe("the queue's table toolbar (UX-8)", () => {
  const box = () => screen.getByRole("searchbox", { name: "Search this list" });

  it("narrows the table by reference or applicant name; the figures still count the queue", async () => {
    render(<Searching items={officerQueue} />);
    await userEvent.type(box(), "applicant 3");
    expect(rows()).toEqual(["Applicant 3"]);
    // Counts only, after a pause in typing; the query is never read back.
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("1 of 4 match"));
    expect(screen.getByRole("status").textContent).not.toContain("applicant 3");
    expect(figures()).toEqual(["In my queue4", "Draft1", "In review3"]);
    await userEvent.clear(box());
    await userEvent.type(box(), "app-2");
    expect(rows()).toEqual(["Applicant 2"]);
  });

  it("a search matching nothing names it and offers Clear search, which brings the rows back", async () => {
    render(<Searching items={officerQueue} />);
    await userEvent.type(box(), "zzz");
    expect(screen.getByText("No cases match 'zzz'")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(rows()).toHaveLength(4);
    expect(box()).toHaveValue("");
    // The Clear search button is gone with the message: focus goes back to the box.
    expect(box()).toHaveFocus();
  });

  it("adds 'in this view' while the stage filter narrows the queue", async () => {
    render(<Searching items={officerQueue} />);
    await userEvent.click(
      within(screen.getByRole("group", { name: "Filter by stage" })).getByRole("button", {
        name: /^Draft/,
      }),
    );
    await userEvent.type(box(), "zzz");
    expect(screen.getByText("No cases match 'zzz' in this view")).toBeInTheDocument();
  });

  it("says it filters this queue", () => {
    render(<Searching items={officerQueue} />);
    expect(box()).toHaveAttribute("placeholder", "Filter this queue by reference or name");
  });
});

describe("Work queue page: search and filters in the URL (UX-8)", () => {
  const queue = [
    summary("1", "REVIEW", { applicantName: "Nina Cruz", ownerId: "STF-PAOLO" }),
    summary("2", "DRAFT", { applicantName: "Ramon Cruz", ownerId: "STF-PAOLO" }),
    summary("3", "REVIEW", { applicantName: "Liza Ramos" }),
  ];

  function stubQueue() {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) =>
        u.includes("/sla/")
          ? new Response("[]", { status: 200 })
          : new Response(JSON.stringify({ items: queue }), { status: 200 }),
      ),
    );
  }

  const ui = () => (
    <ToastProvider>
      <QueuePage />
    </ToastProvider>
  );
  const owner = (name: RegExp) =>
    within(screen.getByRole("group", { name: "Filter by owner" })).getByRole("button", { name });

  it("opens on the search and filters the URL names (a reload, or Back from a case)", async () => {
    url.search = "?owner=mine&stage=REVIEW&q=nina";
    stubQueue();
    render(ui());
    await screen.findByRole("table");
    expect(rows()).toEqual(["Nina Cruz"]);
    expect(screen.getByRole("searchbox", { name: "Search this list" })).toHaveValue("nina");
    expect(owner(/^Mine/)).toHaveAttribute("aria-pressed", "true");
    // The search filters on the page: no request carries it.
    expect(vi.mocked(fetch).mock.calls.every((c) => !String(c[0]).includes("q="))).toBe(true);
  });

  it("offers no search box while the queue is empty", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) =>
        u.includes("/sla/")
          ? new Response("[]", { status: 200 })
          : new Response(JSON.stringify({ items: [] }), { status: 200 }),
      ),
    );
    render(ui());
    expect(
      await screen.findByText("Queue is clear: no referred cases or drafts."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("searchbox", { name: "Search this list" })).toBeNull();
  });

  it("writes the search beside the filters, and a filter change keeps the search", async () => {
    url.search = "?stage=REVIEW";
    stubQueue();
    const replace = vi.spyOn(router, "replace");
    const { rerender } = render(ui());
    await screen.findByRole("table");
    await userEvent.type(screen.getByRole("searchbox", { name: "Search this list" }), "cruz");
    expect(replace).toHaveBeenLastCalledWith("/queue?stage=REVIEW&q=cruz", { scroll: false });
    rerender(ui());
    expect(rows()).toEqual(["Nina Cruz"]);
    await userEvent.click(owner(/^Unassigned/));
    expect(replace).toHaveBeenLastCalledWith("/queue?stage=REVIEW&q=cruz&owner=unassigned", {
      scroll: false,
    });
  });

  it("an unmatched search says so; Clear search drops only q from the URL", async () => {
    url.search = "?owner=mine&q=zzz";
    stubQueue();
    const replace = vi.spyOn(router, "replace");
    render(ui());
    // The owner filter narrows the queue, so the message says "in this view".
    expect(await screen.findByText("No cases match 'zzz' in this view")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(replace).toHaveBeenLastCalledWith("/queue?owner=mine", { scroll: false });
    expect(screen.getByRole("searchbox", { name: "Search this list" })).toHaveFocus();
  });

  // R8b regression (the Repro-Test): choosing Mine or Unassigned made the stage filter vanish.
  // The stage options were built from the owner-filtered rows, and the filter hid itself below
  // two stages; a chosen stage the owner filter emptied also fell back to All.
  it("keeps the stage filter, with the whole queue's stages, for every owner choice (R8b)", async () => {
    stubQueue();
    for (const owner of ["", "?owner=mine", "?owner=unassigned"]) {
      url.search = owner;
      const { unmount } = render(ui());
      await screen.findByRole("table");
      const group = screen.getByRole("group", { name: "Filter by stage" });
      const options = within(group)
        .getAllByRole("button")
        .map((b) => b.textContent);
      // Unassigned holds only a review: Draft still shows, at 0.
      expect(options).toEqual(
        owner === "?owner=unassigned"
          ? ["All1", "Draft0", "In review1"]
          : owner === "?owner=mine"
            ? ["All2", "Draft1", "In review1"]
            : ["All3", "Draft1", "In review2"],
      );
      expect(within(group).getByRole("button", { name: /^All/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      unmount();
    }
  });

  it("keeps a chosen stage the owner filter leaves empty, and says the view has none (R8b)", async () => {
    url.search = "?owner=unassigned&stage=DRAFT";
    stubQueue();
    render(ui());
    expect(
      await screen.findByText(
        "No cases in this view are at this stage. Choose All to see the rest.",
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("group", { name: "Filter by stage" })).getByRole("button", {
        name: /^Draft\s*0$/,
      }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});
