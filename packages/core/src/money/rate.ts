import Decimal from "decimal.js";
import type { Money } from "./money";

/** Working precision for the rate search: far beyond what two decimal places need. */
const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

/** The search stops when the monthly rate is known to within this (1e-15 per month). */
export const EFFECTIVE_RATE_TOLERANCE = "1e-15";

/** The monthly rate is settled to this many places before it is scaled and rounded. */
const MONTHLY_PLACES = 12;

/**
 * The bracket is doubled at most this many times (a monthly rate up to 2^40, about 10^12 a
 * month, far past any loan): then it refuses rather than search on.
 */
const MAX_DOUBLINGS = 40;

/**
 * The effective interest rate a borrower is shown on the disclosure statement (PRD CMP-002):
 * the monthly rate at which the instalments, discounted month by month, repay exactly the
 * amount financed, times 12, as a percentage rounded half-up to 2 decimal places ("25.60").
 * Our reading of BSP disclosure practice, pending legal review (the borrower's statement words
 * the basis plainly; the caveat stays here and in ASSUMPTIONS). With no fees, the amount
 * financed is the principal.
 *
 * A disclosure figure only: it never feeds the money that books a loan (core banking owns
 * the schedule and the interest, ADR 0019). Exact decimals: bisection, starting between 0% and
 * 100% a month, until the bracket is narrower than EFFECTIVE_RATE_TOLERANCE; the monthly rate
 * is then rounded to 12 places, so a value exactly on a half (x.xx5) rounds up, as written.
 */
export function effectiveAnnualRate(
  amountFinanced: Money,
  regularInstalment: Money,
  finalInstalment: Money,
  instalments: number,
): string {
  if (!Number.isInteger(instalments) || instalments < 1) {
    throw new Error(`instalments must be a whole number of at least 1, got ${instalments}`);
  }
  const principal = new D(amountFinanced.toString());
  const regular = new D(regularInstalment.toString());
  const final = new D(finalInstalment.toString());
  if (!principal.greaterThan(0)) throw new Error("the amount financed must be positive");
  if (regular.isNegative() || final.isNegative()) {
    throw new Error("an instalment cannot be negative");
  }
  const presentValue = (monthly: Decimal): Decimal => {
    const factor = monthly.plus(1);
    let total = new D(0);
    for (let k = 1; k < instalments; k += 1) total = total.plus(regular.div(factor.pow(k)));
    return total.plus(final.div(factor.pow(instalments)));
  };
  // Instalments that add up to no more than the amount financed carry no interest.
  if (presentValue(new D(0)).lessThanOrEqualTo(principal)) return "0.00";
  let low = new D(0);
  let high = new D(1);
  // A rate above 100% a month is not a loan this product makes; widen the bracket, within reason.
  for (let doublings = 0; presentValue(high).greaterThan(principal); doublings += 1) {
    if (doublings >= MAX_DOUBLINGS) throw new Error("the instalments imply no finite rate");
    high = high.times(2);
  }
  const tolerance = new D(EFFECTIVE_RATE_TOLERANCE);
  while (high.minus(low).greaterThan(tolerance)) {
    const mid = low.plus(high).div(2);
    if (presentValue(mid).greaterThan(principal)) low = mid;
    else high = mid;
  }
  const monthly = low.plus(high).div(2).toDecimalPlaces(MONTHLY_PLACES, Decimal.ROUND_HALF_UP);
  return monthly.times(1200).toFixed(2, Decimal.ROUND_HALF_UP);
}

/** A rate held as a decimal string, as a percentage to 2 places ("0.0120" → "1.20%"). */
export function ratePercent(rate: string): string {
  return `${new D(rate).times(100).toFixed(2, Decimal.ROUND_HALF_UP)}%`;
}
