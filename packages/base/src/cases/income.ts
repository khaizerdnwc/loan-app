import type { Money } from "@loan/core";
import { CURRENT_RULE_SET, ruleSet } from "../decisioning/engine";

/**
 * How far an income read from a document may differ from the declared one before it is
 * flagged: the current rule set's income-mismatch tolerance (RS-PL-2: 15%), so an OCR flag
 * (intake, counter scans) and the decision's referral trigger never disagree on what a mismatch
 * is.
 */
export function mismatchTolerance(): string {
  return ruleSet(CURRENT_RULE_SET).incomeMismatchTolerance ?? "0.15";
}

/** |declared − read| > read × tolerance, exactly; a read income of zero mismatches any other. */
export function incomeMismatch(declared: Money, read: Money, tolerance: string): boolean {
  const gap = declared.greaterThan(read) ? declared.minus(read) : read.minus(declared);
  return read.isZero() ? !declared.isZero() : gap.greaterThan(read.times(tolerance));
}
