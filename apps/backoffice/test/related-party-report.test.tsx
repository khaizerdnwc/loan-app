import type { RelatedPartyReport } from "@loan/core";
import { render, screen, within } from "@testing-library/react";
import { RelatedPartyView } from "@/components/reports/report-views";

const report = (patch: Partial<RelatedPartyReport> = {}): RelatedPartyReport => ({
  period: { from: "2026-11-01", to: "2026-11-30" },
  applications: 2,
  unflaggedDecisions: 0,
  outcomes: [
    { key: "AUTO_APPROVE", count: 0, share: "0.0000" },
    { key: "REFER", count: 2, share: "1.0000" },
    { key: "AUTO_DECLINE", count: 0, share: "0.0000" },
  ],
  statuses: [
    { key: "OFFER", label: "Offer", count: 1, share: "0.5000" },
    { key: "REVIEW", label: "In review", count: 1, share: "0.5000" },
  ],
  approvals: [{ key: "L3", label: "Head of credit", count: 1, share: "1.0000" }],
  approvedOutsideDelegation: 0,
  requestedAmount: "105000.50",
  approvedAmount: "60000.00",
  ...patch,
});

describe("the related-party lending report (CMP-006)", () => {
  it("RP-UI-1 shows the counts, the peso totals formatted, how they were decided, the approvals by level and where they are", () => {
    render(<RelatedPartyView report={report()} />);
    expect(screen.getByText("₱105,000.50")).toBeInTheDocument();
    expect(screen.getByText("₱60,000.00")).toBeInTheDocument();
    expect(screen.getByText(/None: every approval was by a level delegated/)).toBeInTheDocument();
    expect(screen.queryByText("Check these approvals.")).toBeNull();
    const decided = screen.getByRole("region", { name: "How they were decided" });
    expect(decided).toHaveTextContent("Refer");
    expect(screen.getByText("L3 · Head of credit")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Where they are now" })).toHaveTextContent("In review");
  });

  it("RP-UI-2 an approval outside the delegation is called out, and decisions without the flag are explained", () => {
    render(
      <RelatedPartyView report={report({ approvedOutsideDelegation: 1, unflaggedDecisions: 3 })} />,
    );
    expect(screen.getByText("Check these approvals.")).toBeInTheDocument();
    expect(
      screen.getByText(/1 related-party application was approved outside/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /3 decisions in this period were made under a rule set that does not record/,
      ),
    ).toBeInTheDocument();
  });

  it("RP-UI-4 an automatic approval reads in words, not as a machine key", () => {
    render(
      <RelatedPartyView
        report={report({
          approvals: [
            { key: "AUTOMATIC", label: "Approved automatically", count: 1, share: "1.0000" },
          ],
          approvedOutsideDelegation: 1,
        })}
      />,
    );
    const levels = screen.getByRole("list", { name: "Approved by level" });
    expect(levels).toHaveTextContent("Approved automatically");
    expect(levels).not.toHaveTextContent("AUTOMATIC");
    expect(screen.getByText(/Compliance can find them in the audit log/)).toBeInTheDocument();
  });

  it("RP-UI-3 no related-party applications: empty states, not empty charts", () => {
    render(
      <RelatedPartyView
        report={report({
          applications: 0,
          outcomes: [],
          statuses: [],
          approvals: [],
          requestedAmount: "0.00",
          approvedAmount: "0.00",
        })}
      />,
    );
    const decided = screen.getByRole("region", { name: "How they were decided" });
    expect(
      within(decided).getByText("No related-party applications in this period."),
    ).toBeInTheDocument();
    expect(screen.getByText("No related-party approvals in this period.")).toBeInTheDocument();
  });
});
