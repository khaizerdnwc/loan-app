"use client";

import {
  type CaseList,
  type DecisionLatencyView,
  type DecisionMixReport,
  type OriginationFunnelReport,
  type ProviderUsageView,
  type SimulationServiceView,
  SlaState,
  type SlaView,
  type StaffNotificationList,
} from "@loan/core";
import {
  formatNumber,
  formatPeso,
  formatRatioPercent,
  formatSeconds,
  SegmentedFilter,
  StatCard,
} from "@loan/ui";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/app-shell";
import { hasWorkQueue } from "@/lib/navigation";
import {
  notComputedNote,
  PERIODS,
  type PeriodDays,
  periodQuery,
  RATE_NOT_COMPUTED,
} from "@/lib/reports";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { LatestAlerts, NeedsAttention } from "./attention";
import {
  DecisionMixCard,
  FunnelCard,
  ProviderUsageCard,
  RecentCasesCard,
  ServiceStatusCard,
} from "./cards";
import { DASHBOARD_LINK } from "./links";
import { Slot } from "./slot";
import { countIn, dashboardSources, readsReports } from "./sources";

const linkClass = "font-semibold text-ink-900 underline-offset-2 hover:underline";

/**
 * The role-aware Dashboard home (ADR 0024, UX-5..UX-7, UX-10): only the cards whose sources
 * the role may read (docs/ACCEPTANCE.md, the role-to-card table), each figure as the API sent
 * it through the shared formatters. The 7/30/90-day period (`?days=`, none means 30) applies
 * to the report cards only; the queue, clocks and alerts are as of now.
 */
export function Dashboard() {
  // useSearchParams needs a Suspense boundary in a statically rendered page.
  return (
    <Suspense fallback={null}>
      <Body />
    </Suspense>
  );
}

function Body() {
  const me = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const asked = useSearchParams().get("days");
  const days: PeriodDays = PERIODS.find((p) => p.value === asked)?.value ?? "30";
  const setDays = (next: PeriodDays) =>
    router.replace(next === "30" ? pathname : `${pathname}?days=${next}`, { scroll: false });
  const periodLabel = PERIODS.find((p) => p.value === days)?.label ?? `${days} days`;
  const src = dashboardSources(me.role, periodQuery(Number(days)));

  const queue = useApi<CaseList>(src.queue);
  const sla = useApi<SlaView[]>(src.sla);
  const recent = useApi<CaseList>(src.recent);
  const funnel = useApi<OriginationFunnelReport>(src.funnel);
  const mix = useApi<DecisionMixReport>(src.decisionMix);
  const alerts = useApi<StaffNotificationList>(src.notifications);
  const services = useApi<SimulationServiceView[]>(src.services);
  const usage = useApi<ProviderUsageView>(src.providerUsage);
  const latency = useApi<DecisionLatencyView>(src.latency);

  const periodNote = `Applications started in the last ${periodLabel}`;
  const queueLink = hasWorkQueue(me.role) ? (
    <Link href="/queue" className={linkClass}>
      {DASHBOARD_LINK.queue}
    </Link>
  ) : undefined;

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Your work and the figures your role can read, at a glance."
        actions={
          readsReports(me.role) && (
            <SegmentedFilter
              label="Period"
              value={days}
              options={PERIODS.map((p) => ({ value: p.value, label: p.label }))}
              onChange={setDays}
            />
          )
        }
      />
      <div className="flex flex-col gap-6">
        {/* Four across only from 1440px: at 1100px a four-column card is too narrow for a peso
            figure (R6 walk). Px-only breakpoints (house/no-mixed-breakpoint-units). */}
        <div className="grid gap-4 min-[521px]:grid-cols-2 min-[1100px]:grid-cols-3 min-[1440px]:grid-cols-4">
          <Slot resource={latency} title="Decision latency">
            {(l) => (
              <StatCard
                icon="chart"
                label="Decision latency"
                value={l.p95Ms === null ? "Not measured" : formatSeconds(l.p95Ms)}
                note={
                  l.p95Ms === null
                    ? "No decision in the last 30 days carries a measurement yet."
                    : `95th percentile of ${formatNumber(l.decisions)} decisions, last 30 days · target ${formatSeconds(l.targetP95Ms)}`
                }
              />
            )}
          </Slot>
          <Slot resource={queue} title="My queue">
            {(q) => (
              <StatCard
                icon="inbox"
                label="My queue"
                value={formatNumber(q.items.length)}
                note="Cases waiting for your role now"
              />
            )}
          </Slot>
          <Slot resource={sla} title="At risk">
            {(clocks) => (
              <StatCard
                icon="alert"
                label="At risk"
                value={formatNumber(countIn(clocks, SlaState.AtRisk))}
                note="Close to their stage's target"
              />
            )}
          </Slot>
          <Slot resource={sla} title="Past SLA">
            {(clocks) => (
              <StatCard
                icon="alert"
                label="Past SLA"
                value={formatNumber(countIn(clocks, SlaState.Breached))}
                note="Over their stage's target"
              />
            )}
          </Slot>
          <Slot resource={funnel} title="Approved">
            {(f) => (
              <StatCard
                icon="check"
                label="Approved"
                value={formatNumber(f.stages.find((s) => s.key === "APPROVED")?.count ?? 0)}
                note={periodNote}
              />
            )}
          </Slot>
          <Slot resource={funnel} title="Disbursed amount">
            {(f) => (
              <StatCard
                icon="book"
                label="Disbursed amount"
                value={formatPeso(f.disbursedAmount)}
                note={periodNote}
              />
            )}
          </Slot>
          <Slot resource={mix} title="Straight-through rate">
            {(m) => (
              <StatCard
                icon="pie"
                label="Straight-through rate"
                // No decisions: the API's share of a zero count is "0.0000", which is not a
                // rate; the same words as the Decisioning report instead of "0.0%".
                value={
                  m.decisions === 0 ? RATE_NOT_COMPUTED : formatRatioPercent(m.straightThroughRate)
                }
                note={
                  m.decisions === 0
                    ? notComputedNote("decisions", `in the last ${periodLabel}`)
                    : `Decided with no human touch, last ${periodLabel}`
                }
              />
            )}
          </Slot>
        </div>

        {/* The side panels beside the charts only from 1440px; below that the charts take the
            full width and Needs attention and the alerts sit beneath them. */}
        <div className="grid gap-6 min-[1440px]:grid-cols-[2fr_1fr]">
          <div className="flex min-w-0 flex-col gap-6">
            {(src.services || src.providerUsage) && (
              <div className="grid gap-6 min-[1100px]:grid-cols-2">
                <Slot resource={services} title="Service status">
                  {(s) => (
                    <ServiceStatusCard
                      services={s}
                      aside={
                        <Link href="/simulation" className={linkClass}>
                          {DASHBOARD_LINK.modes}
                        </Link>
                      }
                    />
                  )}
                </Slot>
                <Slot resource={usage} title="Provider usage">
                  {(u) => <ProviderUsageCard usage={u} />}
                </Slot>
              </div>
            )}
            {(src.funnel || src.decisionMix) && (
              <div className="grid gap-6 min-[1100px]:grid-cols-2">
                <Slot resource={funnel} title="Applications by stage">
                  {(f) => (
                    <FunnelCard
                      report={f}
                      period={periodLabel}
                      aside={
                        <Link href="/reports/funnel" className={linkClass}>
                          {DASHBOARD_LINK.funnel}
                        </Link>
                      }
                    />
                  )}
                </Slot>
                <Slot resource={mix} title="Decisions by outcome">
                  {(m) => (
                    <DecisionMixCard
                      report={m}
                      period={periodLabel}
                      aside={
                        <Link href="/reports/decisions" className={linkClass}>
                          {DASHBOARD_LINK.decisions}
                        </Link>
                      }
                    />
                  )}
                </Slot>
              </div>
            )}
            <Slot resource={recent} title="Recent cases">
              {(r) => (
                <RecentCasesCard
                  items={r.items}
                  aside={
                    <Link href="/cases" className={linkClass}>
                      {DASHBOARD_LINK.cases}
                    </Link>
                  }
                />
              )}
            </Slot>
          </div>
          <div className="grid min-w-0 content-start gap-6 min-[1100px]:grid-cols-2 min-[1440px]:grid-cols-1">
            <Slot resource={sla} title="Needs attention">
              {(clocks) => (
                <NeedsAttention
                  clocks={clocks}
                  cases={[...(queue.data?.items ?? []), ...(recent.data?.items ?? [])]}
                  aside={queueLink}
                />
              )}
            </Slot>
            <Slot resource={alerts} title="Latest alerts">
              {(list) => (
                <LatestAlerts
                  list={list}
                  aside={
                    <Link href="/notifications" className={linkClass}>
                      {DASHBOARD_LINK.alerts}
                    </Link>
                  }
                />
              )}
            </Slot>
          </div>
        </div>
      </div>
    </>
  );
}
