"use client";

import type { SegregationReport } from "@loan/core";
import { SegregationView } from "@/components/compliance/segregation-view";
import { ReportPage } from "@/components/reports/report-page";

/** Segregation of duties (PRD CMP-011): the maker-checker pairs completed in the period. */
export default function SegregationPage() {
  return (
    <ReportPage<SegregationReport>
      title="Segregation of duties"
      description="Maker-checker pairs completed in the period, each read from the record of its two steps, and any made and checked by the same person."
      path="/reports/segregation"
      render={(r) => <SegregationView report={r} />}
    />
  );
}
