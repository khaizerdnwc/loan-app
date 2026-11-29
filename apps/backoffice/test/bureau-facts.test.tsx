import type { DecisionBureauView, DecisionRecordView } from "@loan/core";
import { render, screen, within } from "@testing-library/react";
import { BureauFacts, bureauFacts } from "@/components/case/bureau-facts";
import { DecisionPanel } from "@/components/case/decision-panel";

const FULL: DecisionBureauView = {
  status: "OK",
  fileDepth: "THIN",
  bureauScore: 640,
  tradeLines: 1,
  utilisationPct: 42,
  delinquencies12m: 0,
  existingDefault: false,
  monthsOnFile: 7,
  retrievedAt: "2026-11-28T01:00:00.000Z",
  fromCache: true,
};

const decision = (patch: Partial<DecisionRecordView> = {}): DecisionRecordView =>
  ({
    id: "d1b2c3d4-0000-4000-8000-000000000000",
    caseId: "case-1",
    outcome: "REFER",
    score: 612,
    grade: "C",
    ruleSetVersion: "RS-PL-5",
    scorecardVersion: "SC-PL-2",
    ruleResults: [
      {
        id: "R-DEPTH",
        name: "Bureau file depth",
        kind: "REFERRAL",
        result: "FAIL",
        value: "thin file",
      },
    ],
    scoreContributions: [
      { factor: "Bureau score", detail: "640 (600-659)", points: 20 },
      { factor: "Missed payments", detail: "0", points: 10 },
    ],
    reasonCodes: [],
    referralTriggers: [],
    debtToIncome: "0.3500",
    monthlyRate: "0.0150",
    providerMode: "OK",
    inputs: {},
    inputsHash: "h",
    createdAt: "2026-11-28T01:00:05.000Z",
    automationMode: "LIVE",
    killSwitch: false,
    engineOutcome: "REFER",
    pd: null,
    recommendedAmount: null,
    latencyMs: null,
    scoreBand: { declineBelow: 520, approveFrom: 680 },
    externalEngine: null,
    bureau: FULL,
    ...patch,
  }) as DecisionRecordView;

describe("the bureau facts in the decision panel (WF-006)", () => {
  it("BU-UI-1 a scored decision adds only what the panel does not show: credit lines, months on file, when the report was produced and that it was reused", () => {
    expect(bureauFacts(decision()).map((f) => f.label)).toEqual([
      "Credit lines on file",
      "Months on file",
      "Report produced",
    ]);
    render(<BureauFacts decision={decision()} />);
    const block = screen.getByRole("region", { name: "Credit bureau" });
    expect(block).toHaveTextContent("Credit lines on file");
    expect(block).toHaveTextContent("Months on file7");
    expect(block).toHaveTextContent("(a recent report, reused)");
    expect(block).toHaveTextContent("Credit bureau (simulated)");
    // Which decision it belongs to.
    expect(block).toHaveTextContent(/decision of .* \(rule set RS-PL-5\), as stored with it/);
    expect(block).not.toHaveTextContent("d1b2c3d4");
  });

  it("BU-UI-2 on the panel no bureau figure appears twice", () => {
    render(<DecisionPanel decision={decision()} />);
    const panel = screen.getByRole("region", { name: "Decision summary" });
    expect(within(panel).getAllByText(/640/)).toHaveLength(1);
    expect(within(panel).queryByText("Bureau score", { selector: "dt" })).toBeNull();
    expect(within(panel).getByRole("region", { name: "Credit bureau" })).toBeInTheDocument();
  });

  it("BU-UI-3 a knockout (not scored, no score or depth rows): every bureau fact is listed, in words at the edges", () => {
    const unscored = decision({
      outcome: "AUTO_DECLINE",
      score: null,
      grade: null,
      ruleResults: [
        {
          id: "KO-DEFAULT",
          name: "No existing default",
          kind: "KNOCKOUT",
          result: "FAIL",
          value: "default reported",
        },
      ],
      scoreContributions: [],
      bureau: {
        ...FULL,
        fileDepth: "FULL",
        bureauScore: null,
        utilisationPct: 85,
        delinquencies12m: 0,
        tradeLines: 0,
        monthsOnFile: 0,
      },
    });
    expect(bureauFacts(unscored)).toEqual([
      { label: "File depth", value: "Full file" },
      { label: "Bureau score", value: "The bureau gave no score for this file" },
      { label: "Credit utilisation", value: "85%" },
      { label: "Missed payments, last 12 months", value: "None" },
      { label: "Credit lines on file", value: "None" },
      { label: "Months on file", value: "Less than a month" },
      { label: "Report produced", value: expect.stringContaining("(a recent report, reused)") },
    ]);
  });

  it("BU-UI-4 a record from before the report time was kept says so", () => {
    const old = decision({ bureau: { ...FULL, retrievedAt: null, fromCache: false } });
    expect(bureauFacts(old).at(-1)).toEqual({
      label: "Report produced",
      value: "Not recorded on this older decision record",
    });
  });

  it("BU-UI-5 no bureau record: a sentence, no figures", () => {
    render(<BureauFacts decision={decision({ bureau: { ...FULL, fileDepth: "NO_HIT" } })} />);
    const block = screen.getByRole("region", { name: "Credit bureau" });
    expect(block).toHaveTextContent("had no record of this applicant");
    expect(block).toHaveTextContent("never declines an application");
    expect(within(block).queryByRole("term")).toBeNull();
  });

  it.each([
    ["TIMEOUT", "did not answer in time"],
    ["OUTAGE", "was down"],
    ["MALFORMED", "sent a reply that could not be read"],
    [null, "could not answer"],
  ] as const)(
    "BU-UI-6 a bureau outage (%s): the provider and what went wrong in words, and what happened instead",
    (failure, words) => {
      const reason = "timeout: BUREAU did not answer within 4000 ms (simulated timeout)";
      render(
        <BureauFacts decision={decision({ bureau: { status: "UNAVAILABLE", reason, failure } })} />,
      );
      const block = screen.getByRole("region", { name: "Credit bureau" });
      expect(block).toHaveTextContent(
        `The credit bureau (simulated) ${words} when this decision was made, so there are no bureau facts for it.`,
      );
      expect(block).toHaveTextContent("sends it to a person to review");
      // Never the provider's developer message.
      expect(block).not.toHaveTextContent("4000 ms");
      expect(block).not.toHaveTextContent("BUREAU");
    },
  );

  it("BU-UI-7 a stored record with no bureau part shows no block", () => {
    const { container } = render(<BureauFacts decision={decision({ bureau: null })} />);
    expect(container).toBeEmptyDOMElement();
  });
});
