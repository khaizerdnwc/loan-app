"use client";

import type { DecisionBureauView, DecisionRecordView } from "@loan/core";
import { formatDateTime, formatNumber, formatPercent, KeyValues } from "@loan/ui";

const DEPTH_WORDS: Record<"FULL" | "THIN", string> = {
  FULL: "Full file",
  THIN: "Thin file (little credit history)",
};

/** What the bureau's failure was, in a loan officer's words. */
const FAILURE_WORDS: Record<"OUTAGE" | "TIMEOUT" | "MALFORMED", string> = {
  OUTAGE: "was down",
  TIMEOUT: "did not answer in time",
  MALFORMED: "sent a reply that could not be read",
};

/**
 * The bureau facts the decision panel does not already show (PRD WF-006), from the decision's
 * stored snapshot. On a scored decision, file depth, utilisation, the bureau score and missed
 * payments are already policy-rule or score rows, so only credit lines, months on file and the
 * report's time are added. A decision that was not scored (a knockout ended it first) shows
 * none of those rows, so it lists them all. Never a figure twice, never one missing.
 */
export function bureauFacts(decision: DecisionRecordView): { label: string; value: string }[] {
  const b = decision.bureau;
  if (b?.status !== "OK" || b.fileDepth === "NO_HIT") return [];
  const scored = decision.scoreContributions.length > 0;
  const facts: { label: string; value: string }[] = [];
  if (!scored) {
    facts.push({ label: "File depth", value: DEPTH_WORDS[b.fileDepth] });
    facts.push({
      label: "Bureau score",
      value:
        b.bureauScore === null
          ? "The bureau gave no score for this file"
          : formatNumber(b.bureauScore),
    });
    facts.push({ label: "Credit utilisation", value: formatPercent(b.utilisationPct, 0) });
    facts.push({
      label: "Missed payments, last 12 months",
      value: b.delinquencies12m === 0 ? "None" : formatNumber(b.delinquencies12m),
    });
  }
  facts.push({
    label: "Credit lines on file",
    value: b.tradeLines === 0 ? "None" : formatNumber(b.tradeLines),
  });
  facts.push({
    label: "Months on file",
    value: b.monthsOnFile === 0 ? "Less than a month" : formatNumber(b.monthsOnFile),
  });
  facts.push({
    label: "Report produced",
    value: b.retrievedAt
      ? `${formatDateTime(b.retrievedAt)}${b.fromCache ? " (a recent report, reused)" : ""}`
      : "Not recorded on this older decision record",
  });
  return facts;
}

/** Which decision the facts belong to, in words. */
export function bureauSource(decision: DecisionRecordView): string {
  return `From the bureau report used by the decision of ${formatDateTime(decision.createdAt)} (rule set ${decision.ruleSetVersion}), as stored with it.`;
}

function outageSentence(b: Extract<DecisionBureauView, { status: "UNAVAILABLE" }>): string {
  const what = b.failure ? FAILURE_WORDS[b.failure] : "could not answer";
  return `The credit bureau (simulated) ${what} when this decision was made, so there are no bureau facts for it. A bureau outage on its own never declines an application: it sends it to a person to review.`;
}

/** The credit bureau block of the decision panel. */
export function BureauFacts({ decision }: { decision: DecisionRecordView }) {
  const b = decision.bureau;
  if (!b) return null;
  return (
    <section aria-label="Credit bureau" className="mt-5">
      <h3 className="text-2xs font-bold tracking-wider text-mist-500 uppercase">
        Credit bureau (simulated)
      </h3>
      <p className="mt-1 text-xs text-mist-500">{bureauSource(decision)}</p>
      {b.status === "UNAVAILABLE" ? (
        <p className="mt-2 text-sm text-ink-900">{outageSentence(b)}</p>
      ) : b.fileDepth === "NO_HIT" ? (
        <p className="mt-2 text-sm text-ink-900">
          The credit bureau (simulated) had no record of this applicant: no score, credit lines or
          payment history. A missing bureau file on its own never declines an application: it sends
          it to a person to review.
        </p>
      ) : (
        <KeyValues className="mt-2" items={bureauFacts(decision)} />
      )}
    </section>
  );
}
