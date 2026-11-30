/** The report periods a screen offers, in days back from today (today included). */
export const PERIODS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
] as const;
export type PeriodDays = (typeof PERIODS)[number]["value"];

/**
 * A rate over a zero denominator (the API sends "0.0000" for it) is not a figure: the report
 * screens and the Dashboard both show this instead of "0.0%", with `notComputedNote` naming
 * the zero count (lesson ui-ux-20261128-no-figure-below-minimum).
 */
export const RATE_NOT_COMPUTED = "Not computed";

/** "0 decisions in the last 30 days, so there is no rate." */
export function notComputedNote(counted: string, period: string): string {
  return `0 ${counted} ${period}, so there is no rate`;
}

/**
 * The centre label of a decision donut. Not "Decisions": that is the decision count card's
 * label, and the journeys find that card by its exact text.
 */
export const DECIDED_CENTRE = "Decided";

const PH_OFFSET_MS = 8 * 3_600_000;
const DAY_MS = 86_400_000;

/** The `?from=&to=` query for the last `days` business days (Philippines, UTC+8). */
export function periodQuery(days: number, now = new Date()): string {
  const today = new Date(now.getTime() + PH_OFFSET_MS);
  const from = new Date(today.getTime() - (days - 1) * DAY_MS);
  return `?from=${from.toISOString().slice(0, 10)}&to=${today.toISOString().slice(0, 10)}`;
}
