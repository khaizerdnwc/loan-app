import type {
  CaseList,
  DecisionMixReport,
  OriginationFunnelReport,
  SimulationServiceView,
  SlaView,
} from "@loan/core";
import { expect, type Page, test } from "@playwright/test";
import { formatNumber, formatPeso, formatRatioPercent } from "../../../packages/ui/src/lib/format";
import { DASHBOARD_LINK } from "../src/components/dashboard/links";
import { DECIDED_CENTRE, periodQuery, RATE_NOT_COMPUTED } from "../src/lib/reports";
import { type Persona, signInWithForm, submitApplication } from "./support";

/**
 * The Dashboard home (ADR 0024; UX-5, UX-6, UX-7). Every role lands on it after signing in;
 * each card's figure equals the API response it reads, fetched here from the same signed-in
 * browser, through the shared formatters. A role sees only the cards for sources it may read.
 * The loan officer's journey makes its own referred case (Nico Villareal, APL-NICO, used by no
 * other browser journey), so Recent cases and the queue are never empty and nothing depends on
 * another spec.
 */

/** GET an API path as the signed-in browser. */
async function read<T>(page: Page, path: string): Promise<T> {
  return (await page.evaluate(async (p) => {
    const res = await fetch(`/api${p}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`${p}: HTTP ${res.status}`);
    return res.json();
  }, path)) as T;
}

/**
 * The page's own content, the `<main>` landmark. Every Dashboard query is scoped to it: Next.js
 * puts an empty route announcer (`role="alert"`) at body level, and the shell has its own
 * links, buttons and headings outside main.
 */
function main(page: Page) {
  return page.getByRole("main");
}

/** A KPI card's figure: the paragraph after its label. */
function stat(page: Page, label: string) {
  return main(page)
    .locator("p", { hasText: new RegExp(`^${label}$`) })
    .locator("xpath=following-sibling::p[1]");
}

const atRisk = (clocks: SlaView[]) => clocks.filter((s) => s.state === "AT_RISK").length;
const pastSla = (clocks: SlaView[]) => clocks.filter((s) => s.state === "BREACHED").length;

/** Sign in through the form and check the landing page is the Dashboard, first in the nav (UX-7). */
async function landOnDashboard(page: Page, persona: Persona): Promise<void> {
  await signInWithForm(page, persona);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(main(page).getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  const first = page.getByRole("navigation", { name: "Main" }).getByRole("link").first();
  await expect(first).toHaveAccessibleName(/^Dashboard/);
  await expect(first).toHaveAttribute("aria-current", "page");
  await expect(main(page).getByRole("heading", { name: "Latest alerts" })).toBeVisible();
}

/** The report cards equal the funnel and decision-mix reports for a period. */
async function expectReportCards(page: Page, days: number): Promise<void> {
  const q = periodQuery(days);
  const funnel = await read<OriginationFunnelReport>(page, `/reports/funnel${q}`);
  const mix = await read<DecisionMixReport>(page, `/reports/decision-mix${q}`);
  const approved = funnel.stages.find((s) => s.key === "APPROVED")?.count ?? 0;
  await expect(stat(page, "Approved")).toHaveText(formatNumber(approved));
  await expect(stat(page, "Disbursed amount")).toHaveText(formatPeso(funnel.disbursedAmount));
  // With no decisions the rate is not a figure: the card says so in words.
  await expect(stat(page, "Straight-through rate")).toHaveText(
    mix.decisions === 0 ? RATE_NOT_COMPUTED : formatRatioPercent(mix.straightThroughRate),
  );
  // The charts draw the counts.
  const bars = main(page)
    .getByRole("list", { name: /by stage reached$/ })
    .getByRole("listitem");
  await expect(bars).toHaveText(funnel.stages.map((s) => new RegExp(`${formatNumber(s.count)}$`)));
  await expect(
    page
      .getByRole("list", { name: /by outcome$/ })
      .getByRole("listitem")
      .first(),
  ).toHaveText(`${DECIDED_CENTRE}: ${formatNumber(mix.decisions)}`);
}

/** The queue and clock cards equal /cases?view=queue and /sla/cases?view=queue. */
async function expectQueueCards(page: Page): Promise<void> {
  const queue = await read<CaseList>(page, "/cases?view=queue");
  const clocks = await read<SlaView[]>(page, "/sla/cases?view=queue");
  await expect(stat(page, "My queue")).toHaveText(formatNumber(queue.items.length));
  await expect(stat(page, "At risk")).toHaveText(formatNumber(atRisk(clocks)));
  await expect(stat(page, "Past SLA")).toHaveText(formatNumber(pastSla(clocks)));
  await expect(main(page).getByRole("region", { name: "Needs attention" })).toBeVisible();
}

test("a loan officer lands on the Dashboard; its figures equal the API, the period is in the URL", async ({
  page,
}) => {
  const path = await submitApplication(page, "APL-NICO", "250000", "12");
  const caseId = path.split("/").at(-1) ?? "";
  await landOnDashboard(page, "paolo");
  await expectQueueCards(page);
  await expectReportCards(page, 30);
  // Every source answered: no card shows an error.
  await expect(main(page).getByRole("alert")).toHaveCount(0);

  // Recent cases: the case this journey just referred is the latest, and its row opens it.
  const queue = await read<CaseList>(page, "/cases?view=all");
  const mine = queue.items.find((c) => c.id === caseId);
  expect(mine).toBeDefined();
  const recent = main(page).getByRole("table", { name: "Recent cases" });
  await expect(recent.getByRole("row").nth(1)).toContainText(mine?.reference ?? "");
  await expect(recent.getByRole("row").nth(1)).toContainText("Refer");

  // The period lives in the URL and changes the reports the cards read.
  await main(page).getByRole("button", { name: "7 days", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\?days=7$/);
  await expectReportCards(page, 7);
  await page.reload();
  await expect(main(page).getByRole("button", { name: "7 days", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expectReportCards(page, 7);

  // Card links are named apart from the nav, and open their screens.
  await main(page).getByRole("link", { name: DASHBOARD_LINK.queue }).click();
  await expect(page).toHaveURL(/\/queue$/);
  await page.goBack();
  await recent.getByRole("row").nth(1).click();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
});

test("an approver sees the queue and report cards, equal to the API", async ({ page }) => {
  await landOnDashboard(page, "rina");
  await expectQueueCards(page);
  await expectReportCards(page, 30);
  await expect(main(page).getByRole("table", { name: "Recent cases" })).toBeVisible();
  await expect(main(page).getByRole("alert")).toHaveCount(0);
});

test("Admin sees simulated service and provider cards and the reports, no case cards", async ({
  page,
}) => {
  await landOnDashboard(page, "leo");
  const services = await read<SimulationServiceView[]>(page, "/simulation/services");
  const normal = services.filter((s) => s.mode === "OK").length;
  const status = main(page)
    .locator("section")
    .filter({
      has: page.getByRole("heading", { name: "Service status" }),
    });
  await expect(status).toContainText(
    `${formatNumber(normal)} of ${formatNumber(services.length)} services answering normally`,
  );
  await expect(status.getByText("Simulated", { exact: true })).toBeVisible();
  const usage = main(page)
    .locator("section")
    .filter({
      has: page.getByRole("heading", { name: "Provider usage · last 30 days" }),
    });
  await expect(usage.getByText(/^Simulated/)).toBeVisible();
  await expect(stat(page, "Decision latency")).toBeVisible();
  await expectReportCards(page, 30);
  // Admin reads no cases: those cards are absent, never shown as an error.
  for (const label of ["My queue", "At risk", "Past SLA"]) {
    await expect(main(page).locator("p", { hasText: new RegExp(`^${label}$`) })).toHaveCount(0);
  }
  await expect(main(page).getByRole("heading", { name: "Recent cases" })).toHaveCount(0);
  await expect(main(page).getByRole("heading", { name: "Needs attention" })).toHaveCount(0);
  await expect(main(page).getByRole("alert")).toHaveCount(0);
});

test("loan operations (no reports) sees only its queue, clocks, recent cases and alerts", async ({
  page,
}) => {
  await landOnDashboard(page, "marco");
  await expectQueueCards(page);
  await expect(
    main(page)
      .getByRole("table", { name: "Recent cases" })
      .or(main(page).getByText("No cases yet")),
  ).toBeVisible();
  for (const label of ["Approved", "Disbursed amount", "Straight-through rate"]) {
    await expect(main(page).locator("p", { hasText: new RegExp(`^${label}$`) })).toHaveCount(0);
  }
  await expect(main(page).getByRole("heading", { name: "Applications by stage" })).toHaveCount(0);
  await expect(main(page).getByRole("group", { name: "Period" })).toHaveCount(0);
  await expect(main(page).getByRole("alert")).toHaveCount(0);
});
