import { DomainError, Public } from "@loan/base";
import { ProblemCode } from "@loan/core";
import { Controller, Get } from "@nestjs/common";
import { HealthRepository } from "./health.repository";

/** How long the readiness probe waits for each database check. */
export const READY_DB_TIMEOUT_MS = 2_000;

const notReady = (detail: string) => new DomainError(503, ProblemCode.NotReady, detail);

/**
 * Health probes. `GET /health` is liveness only: the process answers, whatever the database
 * does, so a database blip does not get the container restarted. `GET /health/ready` is
 * readiness: 503 NOT_READY until the database answers within READY_DB_TIMEOUT_MS and no
 * migration is pending, saying only which check failed (no connection details). Point the
 * platform's readiness (traffic) check at /health/ready and its liveness (restart) check at
 * /health (docs/DEPLOY.md).
 */
@Controller("health")
export class HealthController {
  constructor(private readonly repo: HealthRepository) {}

  @Get()
  @Public()
  health(): { status: "ok" } {
    return { status: "ok" };
  }

  @Get("ready")
  @Public()
  async ready(): Promise<{ status: "ready" }> {
    let pending: boolean;
    try {
      await withTimeout(this.repo.ping(), READY_DB_TIMEOUT_MS);
      pending = await withTimeout(this.repo.pendingMigrations(), READY_DB_TIMEOUT_MS);
    } catch {
      throw notReady("Not ready: the database did not answer.");
    }
    if (pending) throw notReady("Not ready: database migrations are pending.");
    return { status: "ready" };
  }
}

/** Reject when `p` has not settled within `ms`. */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timed out")), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}
