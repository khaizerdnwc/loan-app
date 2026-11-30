"use client";

import type { CaseDetail, DisclosureStatementView, SignRequest } from "@loan/core";
import { Checkbox, ConfirmDialog, SimulatedLabel } from "@loan/ui";
import { useEffect, useRef, useState } from "react";
import { DisclosureFigures } from "@/components/case/disclosure-statement";
import { LoadState } from "@/components/load-state";
import { useApi } from "@/lib/use-api";

/**
 * Recording the borrower's e-signature (OFFER → booking) with their acknowledgement of the
 * disclosure statement (PRD CMP-002). The dialog shows the statement as it stands now, and the
 * confirm button stays disabled until the acknowledgement is ticked; the request carries the
 * statement's hash, so the server refuses (409) if it changed meanwhile. After every refusal
 * (counted, so the same refusal twice still counts) the statement is read again and the
 * acknowledgement is cleared, so the dialog never offers to sign a statement the borrower was
 * not shown. If the statement read back is already acknowledged (a colleague signed first),
 * the dialog hands over to `onAlreadySigned` with who recorded it.
 */
export function SignDialog({
  detail,
  busy,
  error,
  refusals,
  onCancel,
  onSubmit,
  onAlreadySigned,
}: {
  detail: CaseDetail;
  busy: boolean;
  error: string | null;
  /** How many requests this dialog has had refused; each new one re-reads the statement. */
  refusals: number;
  onCancel: () => void;
  onSubmit: (body: SignRequest) => void;
  onAlreadySigned: (byName: string) => void;
}) {
  const statement = useApi<DisclosureStatementView>(`/cases/${detail.id}/disclosure`);
  const { reload } = statement;
  const [acknowledged, setAcknowledged] = useState(false);
  const seenRefusals = useRef(refusals);
  useEffect(() => {
    if (refusals === seenRefusals.current) return;
    seenRefusals.current = refusals;
    setAcknowledged(false);
    void reload();
  }, [refusals, reload]);
  const d = statement.data;
  const signedBy = d?.acknowledged?.byName ?? null;
  useEffect(() => {
    if (signedBy) onAlreadySigned(signedBy);
  }, [signedBy, onAlreadySigned]);
  return (
    <ConfirmDialog
      open
      title="Record the borrower's e-signature?"
      description={`The borrower side is simulated: once the borrower has read the disclosure statement below and acknowledged it, the e-signature service signs the loan agreement for ${detail.applicant.fullName} and the case moves to booking.`}
      confirmLabel="Record borrower e-signature"
      busy={busy}
      error={error}
      confirmDisabled={
        !d
          ? "The disclosure statement must be shown before the borrower can sign."
          : acknowledged
            ? null
            : "Tick the acknowledgement once the borrower has read the statement."
      }
      onConfirm={() => {
        if (d && acknowledged) onSubmit({ disclosureAcknowledged: true, disclosureHash: d.hash });
      }}
      onCancel={onCancel}
    >
      <section aria-label="Disclosure statement" className="rounded-card border border-line p-4">
        <p className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-ink-900">
          Disclosure statement <SimulatedLabel what="core banking's quote" />
        </p>
        <LoadState
          loading={statement.loading && !d}
          error={statement.error}
          onRetry={statement.reload}
        />
        {d && <DisclosureFigures content={d.content} />}
      </section>
      {d && (
        <div className="mt-4">
          <Checkbox
            label="The borrower has read and acknowledged this disclosure statement."
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
          />
        </div>
      )}
    </ConfirmDialog>
  );
}
