import { type Role, SlaState, type SlaView } from "@loan/core";

/**
 * The API reads behind each Dashboard card, per role (docs/ACCEPTANCE.md, "UI refresh (ADR
 * 0024)", the role-to-card table). A source the role may not read is `null`, so `useApi` never
 * sends it; the API still refuses on its own, and a 403 leaves its card out (never an error).
 */
export interface DashboardSources {
  queue: string | null;
  sla: string | null;
  recent: string | null;
  funnel: string | null;
  decisionMix: string | null;
  notifications: string;
  services: string | null;
  providerUsage: string | null;
  latency: string | null;
}

/** The roles that read cases and their clocks (every role but the administrator). */
const readsCases = (role: Role) => role !== "ADMIN";
/** The roles that read the reports (REPORT_READERS in the API). */
export const readsReports = (role: Role) =>
  role === "LOAN_OFFICER" || role === "APPROVER" || role === "COMPLIANCE" || role === "ADMIN";

/** The reads for a role; `period` is the reports' `?from=&to=` query. */
export function dashboardSources(role: Role, period: string): DashboardSources {
  const cases = readsCases(role);
  const reports = readsReports(role);
  const admin = role === "ADMIN";
  return {
    queue: cases ? "/cases?view=queue" : null,
    sla: cases ? "/sla/cases?view=queue" : null,
    recent: cases ? "/cases?view=all" : null,
    funnel: reports ? `/reports/funnel${period}` : null,
    decisionMix: reports ? `/reports/decision-mix${period}` : null,
    notifications: "/notifications",
    services: admin ? "/simulation/services" : null,
    providerUsage: admin ? "/providers/usage" : null,
    latency: admin ? "/decisions/latency" : null,
  };
}

/** How many cases to list under Needs attention and Recent cases, and alerts under Latest alerts. */
export const DASHBOARD_LIST_SIZE = 5;

/**
 * Needs attention (UX-10): the clocks past SLA first, then at risk, each by the time left
 * ascending (most overdue first), cut at five. On-track clocks are not listed.
 */
export function needsAttention(clocks: SlaView[], size = DASHBOARD_LIST_SIZE): SlaView[] {
  const rank = (s: SlaView) => (s.state === SlaState.Breached ? 0 : 1);
  return clocks
    .filter((s) => s.state === SlaState.Breached || s.state === SlaState.AtRisk)
    .sort((a, b) => rank(a) - rank(b) || a.remainingMinutes - b.remainingMinutes)
    .slice(0, size);
}

/** How many clocks are in a state (the At risk and Past SLA cards). */
export function countIn(clocks: SlaView[], state: SlaState): number {
  return clocks.filter((s) => s.state === state).length;
}
