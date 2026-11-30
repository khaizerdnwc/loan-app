"use client";

import type { RelatedPartyReport } from "@loan/core";
import { ReportPage } from "@/components/reports/report-page";
import { RelatedPartyView } from "@/components/reports/report-views";

/** Related-party lending (PRD CMP-006): how related-party applications were decided and approved. */
export default function RelatedPartyPage() {
  return (
    <ReportPage<RelatedPartyReport>
      title="Related-party lending"
      description="Applications from related parties and insiders decided in the period: how they were decided, who approved them at which level, and any approval outside the delegation."
      path="/reports/related-party"
      csv="/reports/related-party.csv"
      render={(r) => <RelatedPartyView report={r} />}
    />
  );
}
