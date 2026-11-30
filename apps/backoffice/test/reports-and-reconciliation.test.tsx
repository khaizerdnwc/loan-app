import type {
  DecisionMixReport,
  LatestReconciliationView,
  OriginationFunnelReport,
  ReconciliationRunView,
} from "@loan/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import { ReconciliationPanel } from "@/components/operations/reconciliation-panel";
import { DecisionMixView, FunnelView, TurnaroundView } from "@/components/reports/report-views";
import { periodQuery, RATE_NOT_COMPUTED } from "@/lib/reports";

afterEach(() => vi.unstubAllGlobals());

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("report helpers (RPT-1, RPT-2)", () => {
  it("periodQuery asks for the last N Philippine business days, today included", () => {
    expect(periodQuery(30, new Date("2026-11-28T17:00:00.000Z"))).toBe(
      "?from=2026-10-31&to=2026-11-29",
    );
    expect(periodQuery(7, new Date("2026-11-28T03:00:00.000Z"))).toBe(
      "?from=2026-11-22&to=2026-11-28",
    );
  });
});

describe("DecisionMixView and FunnelView (RPT-1, RPT-2)", () => {
  const mix: DecisionMixReport = {
    period: { from: "2026-10-30", to: "2026-11-28" },
    decisions: 5,
    outcomes: [
      { key: "AUTO_APPROVE", count: 2, share: "0.4000" },
      { key: "REFER", count: 2, share: "0.4000" },
      { key: "AUTO_DECLINE", count: 1, share: "0.2000" },
    ],
    straightThroughRate: "0.6000",
    reasonCodes: [{ key: "R11", label: "Sanctions or watchlist match", count: 1, share: "0.2000" }],
    referralTriggers: [{ key: "Thin bureau file", count: 1, share: "0.5000" }],
    recommendations: 2,
    overrides: 1,
    overrideRate: "0.5000",
    overrideReasons: [{ key: "OV04", count: 1, share: "1.0000" }],
  };

  it("shows the straight-through and override rates and each mix in words", () => {
    render(<DecisionMixView report={mix} />);
    // One percent formatter on every screen (formatRatioPercent): "60.0%", as on the Dashboard.
    expect(screen.getByText("Straight-through rate").parentElement).toHaveTextContent("60.0%");
    expect(screen.getByText("Override rate").parentElement).toHaveTextContent(
      "50.0%1 of 2 recommendations",
    );
    // The mix is a donut whose legend is the text equivalent: the total, then each outcome's
    // count and the API's share of the counts.
    const legend = within(screen.getByRole("list", { name: "Decision mix" })).getAllByRole(
      "listitem",
    );
    expect(legend.map((b) => b.textContent)).toEqual([
      "Decided: 5",
      "Auto-approve: 2, 40.0%",
      "Refer: 2, 40.0%",
      "Auto-decline: 1, 20.0%",
    ]);
    expect(screen.getByText("R11 · Sanctions or watchlist match")).toBeInTheDocument();
    expect(screen.getByText(/^OV04 · /)).toBeInTheDocument();
  });

  it("RPT-UI-ONE exactly one element reads exactly 'Decisions': the count card's label, not the donut's centre", () => {
    // The journey finds the Decisions card by `getByText("Decisions", { exact: true })`; the
    // donut's centre once read "Decisions" too and made that locator ambiguous.
    render(<DecisionMixView report={mix} />);
    expect(screen.getAllByText("Decisions", { exact: true })).toHaveLength(1);
    expect(screen.getByText("Decisions", { exact: true }).parentElement).toHaveTextContent("5");
  });

  it("says so when a period has no decisions", () => {
    render(
      <DecisionMixView
        report={{
          ...mix,
          decisions: 0,
          outcomes: mix.outcomes.map((o) => ({ ...o, count: 0, share: "0.0000" })),
          reasonCodes: [],
          referralTriggers: [],
          overrideReasons: [],
        }}
      />,
    );
    expect(screen.getByText("No decisions in this period.")).toBeInTheDocument();
    expect(screen.getByText("No overrides in this period.")).toBeInTheDocument();
  });

  it("RPT-UI-ZERO a rate over no decisions or no recommendations reads as words, never 0.0%", () => {
    render(
      <DecisionMixView
        report={{
          ...mix,
          decisions: 0,
          outcomes: mix.outcomes.map((o) => ({ ...o, count: 0, share: "0.0000" })),
          straightThroughRate: "0.0000",
          recommendations: 0,
          overrides: 0,
          overrideRate: "0.0000",
          reasonCodes: [],
          referralTriggers: [],
          overrideReasons: [],
        }}
      />,
    );
    // One wording with the Dashboard (RATE_NOT_COMPUTED), and a note naming the zero count.
    expect(RATE_NOT_COMPUTED).toBe("Not computed");
    const stp = screen.getByText("Straight-through rate").parentElement as HTMLElement;
    expect(stp).toHaveTextContent(RATE_NOT_COMPUTED);
    expect(stp).toHaveTextContent("0 decisions in this period, so there is no rate");
    const override = screen.getByText("Override rate").parentElement as HTMLElement;
    expect(override).toHaveTextContent(RATE_NOT_COMPUTED);
    expect(override).toHaveTextContent("0 recommendations in this period, so there is no rate");
    expect(screen.queryByText(/^0(\.0)?%$/)).toBeNull();
  });

  it("RPT-UI-SLA a Within SLA share the API leaves null says why: no SLA, or no visits", () => {
    const stage = {
      medianMinutes: null,
      p90Minutes: null,
      withinTarget: 0,
    };
    render(
      <TurnaroundView
        report={{
          period: { from: "2026-10-30", to: "2026-11-28" },
          stages: [
            {
              ...stage,
              status: "REVIEW",
              visits: 4,
              targetMinutes: 480,
              withinTarget: 3,
              withinTargetShare: "0.7500",
            },
            {
              ...stage,
              status: "APPROVAL",
              visits: 0,
              targetMinutes: 240,
              withinTargetShare: null,
            },
            { ...stage, status: "DRAFT", visits: 2, targetMinutes: null, withinTargetShare: null },
          ],
          openNow: { onTrack: 0, atRisk: 0, breached: 0 },
          businessDay: { start: "09:00", end: "18:00" },
          holidays: [],
          holidayCalendarEnds: "2027-12-31",
        }}
      />,
    );
    const rows = within(screen.getByRole("table", { name: "Business time per stage" }))
      .getAllByRole("row")
      .slice(1);
    expect(rows[0]).toHaveTextContent("75.0%");
    expect(rows[1]).toHaveTextContent(/No visits$/);
    expect(rows[2]).toHaveTextContent(/No SLA$/);
  });

  it("RPT-UI-ZERO a funnel conversion from a stage nobody reached reads as words", () => {
    render(
      <FunnelView
        report={{
          period: { from: "2026-10-30", to: "2026-11-28" },
          stages: [
            { key: "STARTED", count: 3, conversion: "1.0000" },
            { key: "SUBMITTED", count: 2, conversion: "0.6667" },
            { key: "APPROVED", count: 0, conversion: "0.0000" },
            { key: "DISBURSED", count: 0, conversion: "0.0000" },
          ],
          disbursedAmount: "0.00",
          byStatus: [{ key: "REVIEW", count: 3, share: "1.0000" }],
        }}
      />,
    );
    // Approved over 2 submitted is a real 0.0%; disbursed over 0 approved is not a rate.
    expect(screen.getByText("0.0% of submitted")).toBeInTheDocument();
    expect(screen.getByText("None approved, so no conversion · ₱0.00")).toBeInTheDocument();
  });

  it("shows each funnel stage with its conversion and the disbursed amount through formatPeso", () => {
    const funnel: OriginationFunnelReport = {
      period: { from: "2026-10-30", to: "2026-11-28" },
      stages: [
        { key: "STARTED", count: 6, conversion: "1.0000" },
        { key: "SUBMITTED", count: 5, conversion: "0.8333" },
        { key: "APPROVED", count: 2, conversion: "0.4000" },
        { key: "DISBURSED", count: 1, conversion: "0.5000" },
      ],
      disbursedAmount: "60000.00",
      byStatus: [{ key: "APPROVAL", count: 2, share: "0.3333" }],
    };
    render(<FunnelView report={funnel} />);
    expect(screen.getByText("83.3% of started")).toBeInTheDocument();
    expect(screen.getByText("40.0% of submitted")).toBeInTheDocument();
    expect(screen.getByText("50.0% of approved · ₱60,000.00")).toBeInTheDocument();
    // The funnel is drawn as bars whose ordered list names every stage and count.
    const stages = within(screen.getByRole("list", { name: "Funnel" })).getAllByRole("listitem");
    expect(stages.map((s) => s.textContent)).toEqual([
      "Started: 6",
      "Submitted: 5",
      "Approved: 2",
      "Disbursed: 1",
    ]);
    expect(
      within(screen.getByRole("list", { name: "Where they are now" })).getByRole("listitem"),
    ).toHaveTextContent("2 · 33.3%");
  });
});

describe("ReconciliationPanel (REC-2, REC-5, REC-6)", () => {
  const run: ReconciliationRunView = {
    id: "run-1",
    runAt: "2026-11-28T01:00:00.000Z",
    runByName: "Ella Reyes",
    providerMode: "SIMULATED",
    summary: {
      bookingRequests: 3,
      matched: 2,
      coreAccounts: 3,
      payments: 2,
      findings: 1,
      duplicates: 0,
      settledDuringRun: 0,
    },
    findings: [
      {
        kind: "CORE_ACCOUNT_UNDISBURSED",
        idempotencyKey: "bk-1",
        caseId: "case-1",
        caseReference: "APP-1001",
        coreAccountNumber: "LN-2026-001001",
        lendingAccountNumber: null,
        coreAmount: "60000.00",
        lendingAmount: null,
        detail: "Core holds open account LN-2026-001001; nothing was paid out.",
      },
    ],
  };

  it("loan operations runs it and sees the findings, in words, with the case and amounts", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ run: null } satisfies LatestReconciliationView))
      .mockResolvedValueOnce(json(run, 201));
    vi.stubGlobal("fetch", fetchMock);
    const onRan = vi.fn();
    render(<ReconciliationPanel canRun onRan={onRan} />);
    expect(await screen.findByText(/No reconciliation has run yet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Run reconciliation" }));

    expect(await screen.findByText("Open in core, not disbursed")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "APP-1001" })).toHaveAttribute("href", "/cases/case-1");
    expect(screen.getByText("Core: ₱60,000.00")).toBeInTheDocument();
    expect(screen.getByText("Lending: none")).toBeInTheDocument();
    expect(onRan).toHaveBeenCalledWith(run);
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("/api/operations/reconciliation/runs");
    expect(init.method).toBe("POST");
  });

  it("Compliance reads the latest run but has no button to run one", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json({ run })));
    render(<ReconciliationPanel canRun={false} />);
    expect(await screen.findByText(/Last run .* by Ella Reyes/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Run reconciliation" })).not.toBeInTheDocument();
    expect(screen.getByText("Loan operations runs the reconciliation.")).toBeInTheDocument();
  });

  it("a run over empty feeds says so in words, and bookings that settled during a run are explained", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        json({
          run: {
            ...run,
            providerMode: "NO_RECORDS",
            findings: [],
            summary: { ...run.summary, findings: 0, settledDuringRun: 2 },
          },
        }),
      ),
    );
    render(<ReconciliationPanel canRun />);
    expect(await screen.findByText(/the feeds held no records/)).toBeInTheDocument();
    expect(screen.queryByText(/NO_RECORDS/)).not.toBeInTheDocument();
    expect(screen.getByText(/2 booking\(s\) completed during the run/)).toBeInTheDocument();
  });

  it("a feed that cannot answer is said in words, and the last run stays on screen", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(json({ run }))
        .mockResolvedValueOnce(
          json(
            {
              type: "about:blank",
              title: "Service Unavailable",
              status: 503,
              code: "PROVIDER_UNAVAILABLE",
              detail:
                "Core banking could not answer, so nothing was reconciled and no run was recorded. Try again once it is back.",
            },
            503,
          ),
        ),
    );
    render(<ReconciliationPanel canRun />);
    await userEvent.click(await screen.findByRole("button", { name: "Run reconciliation" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/nothing was reconciled/);
    expect(screen.getByText("Open in core, not disbursed")).toBeInTheDocument();
  });
});
