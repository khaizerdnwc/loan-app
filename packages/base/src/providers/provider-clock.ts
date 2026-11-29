import { Injectable } from "@nestjs/common";

/**
 * The time the provider circuit breakers read (PRD IH-003). The system clock in every
 * deployment; a provider of its own so an integration test can hold it still and move it past
 * the open window explicitly, instead of sleeping and racing the machine's load.
 */
@Injectable()
export class ProviderClock {
  now(): number {
    return Date.now();
  }
}
