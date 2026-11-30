/**
 * The Dashboard's card links (UX-7). Each name differs from every nav label and every top-bar
 * control, and contains none: the browser journeys find nav links by name, and Playwright's
 * substring match would find these too. No imports, so the browser specs can read it.
 */
export const DASHBOARD_LINK = {
  queue: "Go to my queue",
  funnel: "Open the funnel report",
  decisions: "Open the decision report",
  alerts: "Read every alert",
  cases: "See every case",
  modes: "Change failure modes",
} as const;
