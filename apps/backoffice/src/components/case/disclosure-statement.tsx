"use client";

import {
  type CaseStatus,
  type DisclosureContent,
  type DisclosureStatementView,
  ratePercent,
} from "@loan/core";
import { Card, formatDateTime, formatPeso, KeyValues, SimulatedLabel } from "@loan/ui";
import { useEffect, useRef } from "react";
import { LoadState } from "@/components/load-state";
import { useApi } from "@/lib/use-api";

/** The statuses a disclosure statement exists for: the offer, then every signed stage. */
const WITH_STATEMENT = new Set<CaseStatus>([
  "OFFER",
  "BOOKING",
  "PENDING_CHECKER",
  "BOOKING_FAILED",
  "DISBURSED",
]);

export function hasDisclosure(status: CaseStatus): boolean {
  return WITH_STATEMENT.has(status);
}

/** The instalments in words ("36 monthly instalments of ₱5,000.00", or with a final one). */
export function instalmentWords(s: DisclosureContent): string {
  if (s.regularInstalment === s.finalInstalment) {
    return `${s.instalments} monthly ${s.instalments === 1 ? "instalment" : "instalments"} of ${formatPeso(s.regularInstalment)}`;
  }
  const regular = s.instalments - 1;
  return `${regular} monthly ${regular === 1 ? "instalment" : "instalments"} of ${formatPeso(s.regularInstalment)}, then a final ${formatPeso(s.finalInstalment)}`;
}

/**
 * The statement's figures and terms, as the borrower sees them (PRD CMP-002): the amount
 * financed, the finance charge, the total, the monthly rate, the effective rate with its basis
 * right under it, the instalments, the first-payment rule, the schedule note and the fees line.
 */
export function DisclosureFigures({ content: s }: { content: DisclosureContent }) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <KeyValues
        items={[
          { label: "Amount financed", value: formatPeso(s.amountFinanced) },
          { label: "Finance charge (interest)", value: formatPeso(s.financeCharge) },
          { label: "Total amount payable", value: formatPeso(s.totalPayable) },
          { label: "Monthly rate (add-on)", value: ratePercent(s.monthlyRate) },
        ]}
      />
      <div>
        <KeyValues
          items={[
            {
              label: "Effective interest rate",
              // The disclosure statement's own figure, printed exactly as the borrower's copy
              // states it (a decimal percent string, not a ratio or a number to round).
              // eslint-disable-next-line house/percent-through-formatter -- the statement's exact figure
              value: `${s.effectiveAnnualRate}% a year`,
            },
          ]}
        />
        <p className="mt-1 text-xs text-mist-500">{s.effectiveRateBasis}</p>
      </div>
      <KeyValues items={[{ label: "Instalments", value: instalmentWords(s) }]} />
      <p>{s.firstPayment}</p>
      <p>{s.schedule}</p>
      <p>{s.fees}</p>
    </div>
  );
}

/**
 * The case's disclosure statement card: the offer's statement while it waits for signature
 * (generated from the approved terms and core banking's quote), then the statement exactly as
 * the borrower acknowledged it, with who recorded that and when. Reloads after any action.
 */
export function DisclosureStatementCard({ caseId, version }: { caseId: string; version: number }) {
  const statement = useApi<DisclosureStatementView>(`/cases/${caseId}/disclosure`);
  const { reload } = statement;
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    void reload();
  }, [version, reload]);
  const d = statement.data;
  return (
    <Card
      region
      title="Disclosure statement"
      aside={<SimulatedLabel what="core banking's quote" />}
    >
      <LoadState
        loading={statement.loading && !d}
        error={statement.error}
        onRetry={statement.reload}
      />
      {d && (
        <>
          <p className="mb-3 text-sm">
            {d.acknowledged
              ? `Acknowledged by the borrower before signing; recorded by ${d.acknowledged.byName} on ${formatDateTime(d.acknowledged.at)}. This is the statement exactly as shown then.`
              : "Shown to the borrower before signing. Recording the e-signature also records that they read and acknowledged it."}
          </p>
          <DisclosureFigures content={d.content} />
        </>
      )}
    </Card>
  );
}
