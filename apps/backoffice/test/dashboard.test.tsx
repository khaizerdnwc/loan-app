import type {
  CaseStatus,
  CaseSummary,
  DecisionLatencyView,
  DecisionMixReport,
  OriginationFunnelReport,
  ProviderUsageView,
  Role,
  SimulationServiceView,
  SlaState,
  SlaView,
  StaffNotificationList,
} from "@loan/core";
import { formatNumber, formatPeso, formatRatioPercent, formatSeconds } from "@loan/ui";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import DashboardPage from "@/app/(staff)/dashboard/page";
import { DASHBOARD_LINK } from "@/components/dashboard/links";
import { dashboardSources, needsAttention } from "@/components/dashboard/sources";
import { navFor } from "@/lib/navigation";
import { periodQuery, RATE_NOT_COMPUTED } from "@/lib/reports";

// The URL is the period's state: replace() rewrites it, as the browser would.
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
  usePathname: () => "/dashboard",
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

// --- Fixtures -----------------------------------------------------------------------------

const summary = (id: string, status: CaseStatus, name: string, updatedAt: string): CaseSummary => ({
  id,
  reference: `APP-${id}`,
  applicantName: name,
  productCode: "PL",
  requestedAmount: "100000.00",
  requestedTenorMonths: 12,
  status,
  outcome: status === "REVIEW" ? "REFER" : null,
  reason: null,
  reasonCount: 0,
  grade: null,
  escalated: false,
  ownerId: null,
  ownerName: null,
  channel: "BRANCH",
  priority: "NORMAL",
  createdAt: "2026-11-20T01:00:00.000Z",
  updatedAt,
  infoRequestDueOn: null,
  infoRequestOverdue: false,
});

const clock = (caseId: string, state: SlaState, remainingMinutes: number): SlaView => ({
  caseId,
  status: "REVIEW",
  enteredAt: "2026-11-27T01:00:00.000Z",
  targetMinutes: 480,
  elapsedMinutes: 480 - remainingMinutes,
  remainingMinutes,
  dueAt: "2026-11-28T01:00:00.000Z",
  state,
  owner: `Owner ${caseId}`,
  escalateAt: "2026-11-29T01:00:00.000Z",
  escalated: false,
});

const QUEUE = ["1", "2", "3"].map((id, i) =>
  summary(id, "REVIEW", `Applicant ${id}`, `2026-11-2${i}T01:00:00.000Z`),
);
const ALL = [
  ...QUEUE,
  ...["4", "5", "6", "7", "8", "9"].map((id, i) =>
    summary(id, "DISBURSED", `Applicant ${id}`, `2026-11-1${i}T01:00:00.000Z`),
  ),
];
// Every clock state, unsorted: two at risk, one past SLA, one on track.
const CLOCKS: SlaView[] = [
  clock("1", "AT_RISK", 30),
  clock("2", "BREACHED", -10),
  clock("3", "ON_TRACK", 300),
  clock("4", "AT_RISK", 90),
];
const FUNNEL: OriginationFunnelReport = {
  period: { from: "2026-10-31", to: "2026-11-29" },
  stages: [
    { key: "STARTED", count: 2400, conversion: "1.0000" },
    { key: "SUBMITTED", count: 2000, conversion: "0.8333" },
    { key: "APPROVED", count: 1234, conversion: "0.6170" },
    { key: "DISBURSED", count: 900, conversion: "0.7293" },
  ],
  disbursedAmount: "1234567.89",
  byStatus: [],
};
const MIX: DecisionMixReport = {
  period: { from: "2026-10-31", to: "2026-11-29" },
  decisions: 5,
  outcomes: [
    { key: "AUTO_APPROVE", count: 2, share: "0.4000" },
    { key: "REFER", count: 2, share: "0.4000" },
    { key: "AUTO_DECLINE", count: 1, share: "0.2000" },
  ],
  straightThroughRate: "0.6000",
  reasonCodes: [],
  referralTriggers: [],
  recommendations: 0,
  overrides: 0,
  overrideRate: "0.0000",
  overrideReasons: [],
};
const ALERTS: StaffNotificationList = {
  unread: 1,
  items: [
    {
      id: "N1",
      kind: "SLA_BREACH",
      title: "Review is past its SLA",
      caseId: "2",
      caseReference: "APP-2",
      forRole: null,
      createdAt: "2026-11-28T02:00:00.000Z",
      readAt: null,
      readByName: null,
    },
  ],
};
const SERVICES = [
  {
    service: "CREDIT_BUREAU",
    label: "Credit bureau",
    mode: "OUTAGE",
    supportedModes: ["OK", "OUTAGE", "TIMEOUT", "MALFORMED"],
    resetsAt: null,
    setBy: "Leo Santiago",
  },
  {
    service: "CORE_BANKING",
    label: "Core banking",
    mode: "OK",
    supportedModes: ["OK", "OUTAGE", "TIMEOUT", "MALFORMED", "LOST_REPLY"],
    resetsAt: null,
    setBy: null,
  },
] as SimulationServiceView[];
const USAGE: ProviderUsageView = {
  since: "2026-10-30T00:00:00.000Z",
  totalCost: "1500.00",
  services: [
    {
      service: "CREDIT_BUREAU",
      attempts: 12,
      ok: 10,
      failed: 2,
      shortCircuited: 1,
      cacheHits: 3,
      cost: "1500.00",
      circuit: { state: "CLOSED", consecutiveFailures: 0, openUntil: null },
    },
  ],
};
const LATENCY: DecisionLatencyView = {
  since: "2026-10-30T00:00:00.000Z",
  decisions: 40,
  p50Ms: 1200,
  p95Ms: 3400,
  maxMs: 5000,
  targetP95Ms: 60000,
};

const ok = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
const problem = (status: number, code: string, detail: string) =>
  new Response(JSON.stringify({ status, code, detail, title: detail, type: "about:blank" }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });

type Override = (path: string) => Response | undefined;

/** Answer every dashboard source; `override` replaces the answer for a path it matches. */
function stubApi(opts: { clocks?: SlaView[]; override?: Override } = {}) {
  const fetchMock = vi.fn(async (input: string) => {
    const path = String(input).replace(/^\/api/, "");
    const custom = opts.override?.(path);
    if (custom) return custom;
    if (path.startsWith("/cases?view=queue")) return ok({ items: QUEUE });
    if (path.startsWith("/cases?view=all")) return ok({ items: ALL });
    if (path.startsWith("/sla/cases")) return ok(opts.clocks ?? CLOCKS);
    if (path.startsWith("/reports/funnel")) return ok(FUNNEL);
    if (path.startsWith("/reports/decision-mix")) return ok(MIX);
    if (path.startsWith("/notifications")) return ok(ALERTS);
    if (path.startsWith("/simulation/services")) return ok(SERVICES);
    if (path.startsWith("/providers/usage")) return ok(USAGE);
    if (path.startsWith("/decisions/latency")) return ok(LATENCY);
    return problem(404, "NOT_FOUND", "Not here.");
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const fetchedPaths = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls.map(([u]) => String(u).replace(/^\/api/, ""));

/** The KPI cards' labels, in order (each StatCard carries an icon tile). */
function statLabels(container: HTMLElement): string[] {
  return [...container.querySelectorAll("[data-stat-icon]")].map(
    (tile) => tile.parentElement?.querySelector("p")?.textContent ?? "",
  );
}
/** A KPI card's figure. */
function statValue(label: string): string {
  const p = screen.getByText(label, { selector: "p" });
  return p.nextElementSibling?.textContent ?? "";
}
const cardTitles = () =>
  screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent ?? "");

async function renderAs(role: Role) {
  me.role = role;
  const view = render(<DashboardPage />);
  await screen.findByRole("heading", { name: "Latest alerts", level: 2 });
  await waitFor(() => expect(screen.queryByText("Loading…")).not.toBeInTheDocument());
  return view;
}

// --- Per-role cards (UX-5) ----------------------------------------------------------------

const DECISION_READER_STATS = [
  "My queue",
  "At risk",
  "Past SLA",
  "Approved",
  "Disbursed amount",
  "Straight-through rate",
];
const DECISION_READER_CARDS = [
  "Applications by stage",
  "Decisions by outcome",
  "Recent cases",
  "Needs attention",
  "Latest alerts",
];

describe("Dashboard cards per role (UX-5)", () => {
  it.each([
    ["LOAN_OFFICER", DECISION_READER_STATS, DECISION_READER_CARDS],
    ["APPROVER", DECISION_READER_STATS, DECISION_READER_CARDS],
    ["COMPLIANCE", DECISION_READER_STATS, DECISION_READER_CARDS],
    [
      "LOAN_OPERATIONS",
      ["My queue", "At risk", "Past SLA"],
      ["Recent cases", "Needs attention", "Latest alerts"],
    ],
    [
      "LOAN_OPERATIONS_SUPERVISOR",
      ["My queue", "At risk", "Past SLA"],
      ["Recent cases", "Needs attention", "Latest alerts"],
    ],
    [
      "ADMIN",
      ["Decision latency", "Approved", "Disbursed amount", "Straight-through rate"],
      [
        "Service status",
        "Provider usage · last 30 days",
        "Applications by stage",
        "Decisions by outcome",
        "Latest alerts",
      ],
    ],
  ] as [Role, string[], string[]][])("%s sees exactly its cards", async (role, stats, cards) => {
    const fetchMock = stubApi();
    const { container } = await renderAs(role);
    expect(statLabels(container)).toEqual(stats);
    expect(cardTitles()).toEqual(cards);
    // A source the role cannot read is never asked for.
    const sources = dashboardSources(role, periodQuery(30));
    const unread = Object.values(sources).filter((s) => s === null).length;
    expect(new Set(fetchedPaths(fetchMock)).size).toBe(Object.values(sources).length - unread);
    for (const path of fetchedPaths(fetchMock)) {
      expect(Object.values(sources)).toContain(path);
    }
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("names the sources per role from the ACCEPTANCE table, nothing more", () => {
    const q = periodQuery(30);
    expect(dashboardSources("LOAN_OPERATIONS", q)).toEqual({
      queue: "/cases?view=queue",
      sla: "/sla/cases?view=queue",
      recent: "/cases?view=all",
      funnel: null,
      decisionMix: null,
      notifications: "/notifications",
      services: null,
      providerUsage: null,
      latency: null,
    });
    expect(dashboardSources("ADMIN", q)).toEqual({
      queue: null,
      sla: null,
      recent: null,
      funnel: `/reports/funnel${q}`,
      decisionMix: `/reports/decision-mix${q}`,
      notifications: "/notifications",
      services: "/simulation/services",
      providerUsage: "/providers/usage",
      latency: "/decisions/latency",
    });
  });

  it("puts the Simulated label on Admin's service status and provider usage cards", async () => {
    stubApi();
    await renderAs("ADMIN");
    for (const title of ["Service status", "Provider usage · last 30 days"]) {
      const card = screen.getByRole("heading", { name: title }).closest("section") as HTMLElement;
      expect(within(card).getByText(/^Simulated/)).toBeInTheDocument();
    }
    const status = screen.getByRole("heading", { name: "Service status" }).closest("section");
    expect(status).toHaveTextContent("1 of 2 services answering normally");
    expect(
      within(screen.getByRole("list", { name: "Services with a failure mode" })).getByText(
        "Credit bureau",
      ),
    ).toBeInTheDocument();
    const usage = screen
      .getByRole("heading", { name: "Provider usage · last 30 days" })
      .closest("section") as HTMLElement;
    expect(within(usage).getByText("Attempts").parentElement).toHaveTextContent("12");
    expect(within(usage).getByText("Cost").parentElement).toHaveTextContent(formatPeso("1500.00"));
    expect(statValue("Decision latency")).toBe(formatSeconds(3400));
  });

  it("says in words when no decision latency has been measured", async () => {
    stubApi({
      override: (p) =>
        p.startsWith("/decisions/latency")
          ? ok({ ...LATENCY, decisions: 0, p50Ms: null, p95Ms: null, maxMs: null })
          : undefined,
    });
    await renderAs("ADMIN");
    expect(statValue("Decision latency")).toBe("Not measured");
    expect(screen.getByText(/carries a measurement yet/)).toBeInTheDocument();
  });

  it("says in words when nothing was decided, never a 0.0% straight-through rate", async () => {
    // The API's share of a zero count is "0.0000": not a rate to show.
    stubApi({
      override: (p) =>
        p.startsWith("/reports/decision-mix")
          ? ok({
              ...MIX,
              decisions: 0,
              outcomes: MIX.outcomes.map((o) => ({ ...o, count: 0, share: "0.0000" })),
              straightThroughRate: "0.0000",
            })
          : undefined,
    });
    await renderAs("LOAN_OFFICER");
    // The same words as the Decisioning report (one shared constant), with the zero count.
    expect(RATE_NOT_COMPUTED).toBe("Not computed");
    expect(statValue("Straight-through rate")).toBe(RATE_NOT_COMPUTED);
    expect(
      screen.getByText("0 decisions in the last 30 days, so there is no rate"),
    ).toBeInTheDocument();
    const card = screen.getByText("Straight-through rate", { selector: "p" }).parentElement;
    expect(card).not.toHaveTextContent(formatRatioPercent("0.0000"));
  });

  it("names a Needs attention case it has no summary for by its stage", async () => {
    stubApi({ clocks: [clock("99", "BREACHED", -15)] });
    await renderAs("LOAN_OFFICER");
    const row = within(
      screen.getByRole("list", { name: "Cases by SLA, most overdue first" }),
    ).getByRole("listitem");
    expect(within(row).getByRole("link", { name: "Case waiting at In review" })).toHaveAttribute(
      "href",
      "/cases/99",
    );
  });

  it("leaves a card out on a 403 with no error text, and the other cards render", async () => {
    stubApi({
      override: (p) =>
        p.startsWith("/reports/")
          ? problem(403, "FORBIDDEN_ROLE", "Your role cannot do this.")
          : undefined,
    });
    const { container } = await renderAs("LOAN_OFFICER");
    expect(statLabels(container)).toEqual(["My queue", "At risk", "Past SLA"]);
    expect(cardTitles()).toEqual(["Recent cases", "Needs attention", "Latest alerts"]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("Your role cannot do this.")).not.toBeInTheDocument();
  });

  it("shows any other failure as an error with retry on that card only, never a zero", async () => {
    let failing = true;
    const fetchMock = stubApi({
      override: (p) =>
        p.startsWith("/sla/cases") && failing
          ? problem(500, "INTERNAL_ERROR", "The SLA clocks could not be read.")
          : undefined,
    });
    const { container } = await renderAs("LOAN_OFFICER");
    // Three cards read the clocks: At risk, Past SLA and Needs attention each say so.
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(3);
    for (const a of alerts) expect(a).toHaveTextContent("The SLA clocks could not be read.");
    for (const title of ["At risk", "Past SLA", "Needs attention"]) {
      const card = screen.getByRole("heading", { name: title }).closest("section") as HTMLElement;
      expect(within(card).getByRole("button", { name: "Try again" })).toBeInTheDocument();
      // No figure stands in for the missing one (no zero, no blank stat).
      expect(card.querySelector("[data-stat-icon]")).toBeNull();
      expect(card).toHaveTextContent(`${title}The SLA clocks could not be read.Try again`);
    }
    expect(statLabels(container)).toEqual([
      "My queue",
      "Approved",
      "Disbursed amount",
      "Straight-through rate",
    ]);
    expect(screen.getByRole("heading", { name: "Recent cases" })).toBeInTheDocument();

    failing = false;
    await userEvent.click(screen.getAllByRole("button", { name: "Try again" })[0] as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(statValue("At risk")).toBe("2");
    expect(fetchedPaths(fetchMock).filter((p) => p.startsWith("/sla/cases"))).toHaveLength(2);
  });
});

// --- Figures (UX-6) -----------------------------------------------------------------------

describe("Dashboard figures equal the API's, through the shared formatters (UX-6)", () => {
  it("counts, rates and amounts", async () => {
    stubApi();
    await renderAs("LOAN_OFFICER");
    expect(statValue("My queue")).toBe(formatNumber(QUEUE.length));
    expect(statValue("At risk")).toBe("2");
    expect(statValue("Past SLA")).toBe("1");
    expect(statValue("Approved")).toBe("1,234");
    expect(statValue("Approved")).toBe(formatNumber(1234));
    expect(statValue("Disbursed amount")).toBe(formatPeso("1234567.89"));
    expect(statValue("Disbursed amount")).toBe("₱1,234,567.89");
    expect(statValue("Straight-through rate")).toBe(formatRatioPercent("0.6000"));
    // R6: the peso figure is a type step down so it stays inside its card, and the KPI grid
    // goes four across only from 1440px (px-only breakpoints); the side panels likewise.
    const amount = screen.getByText("Disbursed amount", { selector: "p" }).nextElementSibling;
    expect(amount).toHaveClass("text-lg");
    expect(screen.getByText("My queue", { selector: "p" }).nextElementSibling).toHaveClass(
      "text-stat",
    );
    const kpis = amount?.closest(".grid");
    expect(kpis?.className).toMatch(/min-\[1100px\]:grid-cols-3/);
    expect(kpis?.className).toMatch(/min-\[1440px\]:grid-cols-4/);
    expect(kpis?.className).not.toMatch(/min-\[1100px\]:grid-cols-4/);
    // The side panels: two across beneath the charts from 1100px, one column beside them from
    // 1440px, where the outer grid splits 2fr / 1fr.
    const side = screen
      .getByRole("heading", { level: 2, name: "Needs attention" })
      .closest('[class*="min-[1440px]:grid-cols-1"]');
    expect(side?.className).toContain("min-[1100px]:grid-cols-2");
    const outer = side?.parentElement;
    expect(outer?.className).toContain("min-[1440px]:grid-cols-[2fr_1fr]");
    expect(outer?.className).not.toContain("min-[1100px]:grid-cols-[2fr_1fr]");
    // The charts draw counts: the funnel's stages and the decisions by outcome.
    const bars = within(screen.getByRole("list", { name: /by stage reached$/ })).getAllByRole(
      "listitem",
    );
    expect(bars.map((b) => b.textContent)).toEqual([
      "Started: 2,400",
      "Submitted: 2,000",
      "Approved: 1,234",
      "Disbursed: 900",
    ]);
    const slices = within(screen.getByRole("list", { name: /by outcome$/ })).getAllByRole(
      "listitem",
    );
    expect(slices.map((s) => s.textContent)).toEqual([
      "Decided: 5",
      "Auto-approve: 2, 40.0%",
      "Refer: 2, 40.0%",
      "Auto-decline: 1, 20.0%",
    ]);
  });

  it.each(["7", "30", "90"])(
    "the %s-day period is kept in the URL and changes the report query",
    async (days) => {
      const fetchMock = stubApi();
      url.search = "?days=90";
      const { rerender } = await renderAs("APPROVER");
      await userEvent.click(screen.getByRole("button", { name: `${days} days` }));
      expect(url.search).toBe(days === "30" ? "" : `?days=${days}`);
      rerender(<DashboardPage />);
      const q = periodQuery(Number(days));
      await waitFor(() => {
        expect(fetchedPaths(fetchMock)).toContain(`/reports/funnel${q}`);
        expect(fetchedPaths(fetchMock)).toContain(`/reports/decision-mix${q}`);
      });
      expect(screen.getByRole("button", { name: `${days} days` })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    },
  );

  it("offers no period to a role without reports", async () => {
    stubApi();
    await renderAs("LOAN_OPERATIONS");
    expect(screen.queryByRole("group", { name: "Period" })).not.toBeInTheDocument();
  });
});

// --- Needs attention and recent cases (UX-10) ---------------------------------------------

describe("Needs attention and recent cases (UX-10)", () => {
  const MANY: SlaView[] = [
    clock("1", "AT_RISK", 30),
    clock("2", "BREACHED", -10),
    clock("3", "ON_TRACK", 500),
    clock("4", "BREACHED", -200),
    clock("5", "AT_RISK", 100),
    clock("6", "AT_RISK", 5),
    clock("7", "BREACHED", -50),
  ];

  it("orders past SLA first, then at risk, each by time left, and cuts at five", () => {
    expect(needsAttention(MANY).map((s) => s.caseId)).toEqual(["4", "7", "2", "6", "1"]);
    expect(needsAttention([clock("3", "ON_TRACK", 500)])).toEqual([]);
  });

  it("lists each case with its stage, who acts next and its SLA state in words", async () => {
    stubApi({ clocks: MANY });
    await renderAs("LOAN_OFFICER");
    const rows = within(
      screen.getByRole("list", { name: "Cases by SLA, most overdue first" }),
    ).getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => within(r).getByRole("link").textContent)).toEqual([
      "APP-4",
      "APP-7",
      "APP-2",
      "APP-6",
      "APP-1",
    ]);
    expect(rows[0]).toHaveTextContent("Past SLA · 3h 20m over");
    expect(rows[0]).toHaveTextContent("Waiting at In review");
    expect(rows[0]).toHaveTextContent("Next: Owner 4");
    expect(rows[3]).toHaveTextContent("At risk · 5m left");
    expect(within(rows[0] as HTMLElement).getByRole("link")).toHaveAttribute("href", "/cases/4");
  });

  it('reads "Nothing needs attention" when no clock is at risk or past SLA', async () => {
    stubApi({ clocks: [clock("3", "ON_TRACK", 500)] });
    await renderAs("LOAN_OFFICER");
    expect(screen.getByText("Nothing needs attention")).toBeInTheDocument();
  });

  it("shows the latest alerts", async () => {
    stubApi();
    await renderAs("LOAN_OPERATIONS");
    const list = screen.getByRole("list", { name: "Latest alerts" });
    expect(list).toHaveTextContent("Review is past its SLA");
    expect(within(list).getByRole("link", { name: "APP-2" })).toHaveAttribute("href", "/cases/2");
  });

  it("recent cases is a table of the five latest, each row opening its case, with a stage pill", async () => {
    stubApi();
    await renderAs("COMPLIANCE");
    const table = screen.getByRole("table", { name: "Recent cases" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("link")[0]?.textContent)).toEqual([
      "APP-3",
      "APP-2",
      "APP-1",
      "APP-9",
      "APP-8",
    ]);
    const first = within(rows[0] as HTMLElement).getAllByRole("link")[0];
    expect(first).toHaveAttribute("data-row-link");
    expect(first).toHaveAttribute("href", "/cases/3");
    expect(rows[0]).toHaveTextContent("In review");
    expect(rows[3]).toHaveTextContent("Disbursed");
  });
});

// --- Link names (UX-7) --------------------------------------------------------------------

describe("Dashboard links are named apart from the nav (UX-7)", () => {
  it.each([
    "LOAN_OFFICER",
    "APPROVER",
    "LOAN_OPERATIONS",
    "LOAN_OPERATIONS_SUPERVISOR",
    "COMPLIANCE",
    "ADMIN",
  ] as Role[])("no %s dashboard link name contains a nav label", async (role) => {
    stubApi();
    await renderAs(role);
    const labels = navFor(role).flatMap((g) => g.items.map((i) => i.label.toLowerCase()));
    const names = screen.getAllByRole("link").map((l) => (l.textContent ?? "").toLowerCase());
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      for (const label of labels) expect(name).not.toContain(label);
    }
  });

  it("no card link name contains any role's nav label", () => {
    const roles: Role[] = [
      "LOAN_OFFICER",
      "APPROVER",
      "LOAN_OPERATIONS",
      "LOAN_OPERATIONS_SUPERVISOR",
      "COMPLIANCE",
      "ADMIN",
    ];
    const labels = new Set([
      ...roles.flatMap((r) => navFor(r).flatMap((g) => g.items.map((i) => i.label.toLowerCase()))),
      // The shell's own controls (ADR 0024, R7): the bell, the list search, sign out (in the
      // user menu), the drawer's menu button.
      "alerts",
      "search this list",
      "sign out",
      "menu",
    ]);
    for (const name of Object.values(DASHBOARD_LINK)) {
      for (const label of labels) expect(name.toLowerCase()).not.toContain(label);
    }
  });
});
