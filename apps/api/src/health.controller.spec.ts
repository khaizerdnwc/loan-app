import { DomainError } from "@loan/base";
import { HealthController, READY_DB_TIMEOUT_MS } from "./health.controller";
import type { HealthRepository } from "./health.repository";

const controller = (repo: Partial<HealthRepository>) =>
  new HealthController(repo as HealthRepository);

/** The refusal `ready()` throws, as status, code and detail. */
async function refusal(c: HealthController) {
  try {
    await c.ready();
  } catch (err) {
    if (err instanceof DomainError)
      return { status: err.status, code: err.code, detail: err.detail };
    throw err;
  }
  throw new Error("expected a refusal");
}

describe("health probes (DB-3)", () => {
  afterEach(() => jest.useRealTimers());

  it("liveness answers ok without touching the database", () => {
    const ping = jest.fn();
    expect(controller({ ping }).health()).toEqual({ status: "ok" });
    expect(ping).not.toHaveBeenCalled();
  });

  it("readiness is ready when the database answers and nothing is pending", async () => {
    const c = controller({ ping: async () => {}, pendingMigrations: async () => false });
    await expect(c.ready()).resolves.toEqual({ status: "ready" });
  });

  it("a database that refuses, or does not answer in time, is 503 NOT_READY naming that check only", async () => {
    const refused = controller({
      ping: async () => {
        throw new Error("connect ECONNREFUSED 10.0.0.5:5432 password=secret");
      },
      pendingMigrations: async () => false,
    });
    const answer = await refusal(refused);
    expect(answer).toEqual({
      status: 503,
      code: "NOT_READY",
      detail: "Not ready: the database did not answer.",
    });

    jest.useFakeTimers();
    const silent = controller({
      ping: () => new Promise(() => {}),
      pendingMigrations: async () => false,
    });
    const pending = refusal(silent);
    await jest.advanceTimersByTimeAsync(READY_DB_TIMEOUT_MS + 1);
    expect(await pending).toEqual(answer);
  });

  it("pending migrations are 503 NOT_READY, saying so", async () => {
    const c = controller({ ping: async () => {}, pendingMigrations: async () => true });
    expect(await refusal(c)).toEqual({
      status: 503,
      code: "NOT_READY",
      detail: "Not ready: database migrations are pending.",
    });
  });
});
