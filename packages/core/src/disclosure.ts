/**
 * The disclosure statement (PRD CMP-002, Truth in Lending): the loan's cost as the borrower
 * must see it before signing, generated from the approved terms and core banking's quote.
 * Amounts are decimal strings; rates are decimal strings too.
 */
import type { ProviderMode } from "./domain";

/** What the statement says. Its hash is over exactly these fields. */
export interface DisclosureContent {
  caseReference: string;
  borrowerName: string;
  product: string;
  amountFinanced: string;
  /** The interest charged over the loan (the only finance charge: no fees). */
  financeCharge: string;
  totalPayable: string;
  /** The contractual add-on rate a month, as a decimal ("0.0120"). */
  monthlyRate: string;
  /** Per year, a percentage to 2 decimals ("25.60"); see effectiveRateBasis. */
  effectiveAnnualRate: string;
  effectiveRateBasis: string;
  instalments: number;
  regularInstalment: string;
  finalInstalment: string;
  firstPayment: string;
  schedule: string;
  fees: string;
  /** Where the figures came from (core banking's quote; SIMULATED here). */
  quoteMode: ProviderMode;
}

export interface DisclosureStatementView {
  content: DisclosureContent;
  /** SHA-256 of the content; the e-signature request must carry it. */
  hash: string;
  /** Null while the offer waits for signature; once signed, who recorded the acknowledgement. */
  acknowledged: { byName: string; at: string } | null;
}

/** POST /cases/:id/sign: the borrower's acknowledgement of the statement they were shown. */
export interface SignRequest {
  disclosureAcknowledged: true;
  disclosureHash: string;
}
