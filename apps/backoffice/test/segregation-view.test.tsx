import type { SegregationPairView, SegregationReport, SegregationTypeCount } from "@loan/core";
import { render, screen, within } from "@testing-library/react";
import { SegregationView } from "@/components/compliance/segregation-view";

const type = (patch: Partial<SegregationTypeCount>): SegregationTypeCount => ({
  type: "CASE_APPROVAL",
  label: "Recommendation and approval",
  source: "The approval in the case history, and the recommendation it acted on.",
  checked: 0,
  selfApproved: 0,
  makerMissing: 0,
  ...patch,
});

const pair = (patch: Partial<SegregationPairView> = {}): SegregationPairView => ({
  type: "CASE_APPROVAL",
  at: "2026-11-28T03:00:00.000Z",
  makerId: "STF-PAOLO",
  makerName: "Paolo Tan",
  checkerId: "STF-RINA",
  checkerName: "Rina Cruz",
  action: "Approved the case",
  target: "APP-1002",
  selfApproved: false,
  ...patch,
});

const report = (patch: Partial<SegregationReport> = {}): SegregationReport => ({
  period: { from: "2026-10-30", to: "2026-11-28" },
  types: [type({ checked: 1 })],
  selfApprovals: [],
  pairs: [pair()],
  cap: 200,
  truncated: false,
  selfApprovalsTruncated: false,
  ...patch,
});

describe("SegregationView (SD-5, PRD CMP-011)", () => {
  it("with no self-approvals says so in a sentence, and that refused attempts are not recorded", () => {
    render(<SegregationView report={report()} />);
    expect(screen.getByText("0 self-approvals got through.")).toBeInTheDocument();
    expect(
      screen.getByText(
        /were made and checked by different people|was made and checked by different people/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Self-approval attempts are refused when they are made and are not recorded/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Self-approvals" })).not.toBeInTheDocument();
    const pairs = screen.getByRole("region", { name: "Pairs completed in the period" });
    expect(pairs).toHaveTextContent("Paolo Tan");
    expect(pairs).toHaveTextContent("Rina Cruz");
    expect(pairs).toHaveTextContent("APP-1002");
    expect(pairs).toHaveTextContent("At most 200 are listed");
  });

  it("lists every self-approval first, in its own section, and flags the count by kind", () => {
    const self = pair({
      makerId: "STF-RINA",
      makerName: "Rina Cruz",
      selfApproved: true,
      target: "APP-1009",
    });
    render(
      <SegregationView
        report={report({
          types: [type({ checked: 2, selfApproved: 1 })],
          selfApprovals: [self],
          pairs: [self, pair()],
        })}
      />,
    );
    expect(screen.getByText("1 self-approval got through.")).toBeInTheDocument();
    const section = screen.getByRole("region", { name: "Self-approvals" });
    expect(within(section).getByText("APP-1009")).toBeInTheDocument();
    expect(within(section).queryByText("APP-1002")).not.toBeInTheDocument();
    const byKind = screen.getByRole("region", { name: "By kind of pair" });
    expect(byKind).toHaveTextContent("Recommendation and approval");
    expect(byKind).toHaveTextContent("The approval in the case history");
  });

  it("states the cap on the self-approvals list when it is cut", () => {
    const self = pair({ makerId: "STF-RINA", makerName: "Rina Cruz", selfApproved: true });
    render(
      <SegregationView
        report={report({
          types: [type({ checked: 300, selfApproved: 250 })],
          selfApprovals: [self],
          pairs: [self],
          selfApprovalsTruncated: true,
        })}
      />,
    );
    expect(screen.getByText("250 self-approvals got through.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Self-approvals" })).toHaveTextContent(
      "Showing the latest 200 of 250 self-approvals",
    );
  });

  it("names a pair with no maker step, and states the cap when the list is cut", () => {
    render(
      <SegregationView
        report={report({
          types: [type({ checked: 250, makerMissing: 1 })],
          pairs: [pair({ makerId: null, makerName: null })],
          truncated: true,
        })}
      />,
    );
    const pairs = screen.getByRole("region", { name: "Pairs completed in the period" });
    expect(pairs).toHaveTextContent("No maker step found");
    expect(pairs).toHaveTextContent("Showing the latest 200 of 250");
  });

  it("with no pair in the period says there is nothing to check, not that the check passed", () => {
    render(<SegregationView report={report({ types: [type({})], pairs: [] })} />);
    expect(
      screen.getByText(
        "No maker-checker pair was completed in the period, so there is nothing to check.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("0 self-approvals got through.")).not.toBeInTheDocument();
    expect(
      screen.getByText("No maker-checker pair was completed in the period."),
    ).toBeInTheDocument();
  });
});
