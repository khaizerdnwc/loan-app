import { DEFAULT_DRAFT_EXPIRY_DAYS, OFFER_EXPIRY_DAYS } from "@loan/core";
import { Inject, Injectable } from "@nestjs/common";
import { LENDING_OPTIONS, type LendingModuleOptions } from "../lending.options";

/** How long a draft and an offer last before they expire, in days. */
export interface ExpiryPeriods {
  draftDays: number;
  offerDays: number;
}

/**
 * The deployment's expiry periods (PRD INT-003): the draft period from the API's
 * DRAFT_EXPIRY_DAYS setting (bounded at boot, 1 to 90, default 30), the offer period fixed at
 * OFFER_EXPIRY_DAYS. Every expiry check, the sweep, the refusal wording and the case view read
 * them from here, so no screen or service carries its own number.
 */
@Injectable()
export class ExpiryPolicy {
  readonly periods: ExpiryPeriods;

  constructor(@Inject(LENDING_OPTIONS) options: LendingModuleOptions) {
    this.periods = {
      draftDays: options.draftExpiryDays ?? DEFAULT_DRAFT_EXPIRY_DAYS,
      offerDays: OFFER_EXPIRY_DAYS,
    };
  }
}
