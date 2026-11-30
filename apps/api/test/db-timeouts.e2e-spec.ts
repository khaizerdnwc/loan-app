import { createDataSource } from "@loan/base";
import { resetEnvForTests } from "../src/config/env";
import { count, type Harness, startHarness, submitCase } from "./support/harness";

/**
 * Postgres session timeouts and the readiness probe (DB-1..DB-3). The suite runs with the
 * timeouts off (test/support/env.ts: several specs hold a row lock on purpose); this file
 * switches a short lock timeout on for itself, and the statement and idle ones to show they
 * reach every pooled connection.
 */
let h: Harness;
const LOCK_MS = 500;
beforeAll(async () => {
  process.env.DB_LOCK_TIMEOUT_MS = String(LOCK_MS);
  process.env.DB_STATEMENT_TIMEOUT_MS = "15000";
  process.env.DB_IDLE_TX_TIMEOUT_MS = "30000";
  resetEnvForTests();
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
  process.env.DB_LOCK_TIMEOUT_MS = "0";
  process.env.DB_STATEMENT_TIMEOUT_MS = "0";
  process.env.DB_IDLE_TX_TIMEOUT_MS = "0";
  resetEnvForTests();
});

describe("DB-1 every API connection carries the timeouts", () => {
  it("the pool's sessions report the configured lock, statement and idle-in-transaction timeouts", async () => {
    const [lock] = await h.ds.query("SHOW lock_timeout");
    const [statement] = await h.ds.query("SHOW statement_timeout");
    const [idle] = await h.ds.query("SHOW idle_in_transaction_session_timeout");
    expect([
      lock.lock_timeout,
      statement.statement_timeout,
      idle.idle_in_transaction_session_timeout,
    ]).toEqual(["500ms", "15s", "30s"]);
  });

  it("a script's DataSource (migrate, seed) carries none", async () => {
    const script = createDataSource(process.env.DATABASE_URL as string);
    await script.initialize();
    try {
      const [statement] = await script.query("SHOW statement_timeout");
      const [lock] = await script.query("SHOW lock_timeout");
      expect([statement.statement_timeout, lock.lock_timeout]).toEqual(["0", "0"]);
    } finally {
      await script.destroy();
    }
  });
});

describe("DB-2 a request that waits too long for a locked case gives up, writing nothing", () => {
  it("a recommendation behind a held case lock answers 503 DATABASE_BUSY within about the lock timeout; afterwards it succeeds", async () => {
    const c = await submitCase(h, {
      applicantId: "APL-JOEL",
      amount: "200000.00",
      tenorMonths: 36,
    });
    const snapshot = async () => ({
      case: await h.ds.query("SELECT status, version FROM loan_case WHERE id = $1", [c.id]),
      events: await count(h.ds, "SELECT count(*) AS n FROM activity_event WHERE case_id = $1", [
        c.id,
      ]),
      audit: await count(h.ds, "SELECT count(*) AS n FROM audit_event"),
    });
    const before = await snapshot();
    const body = { type: "APPROVE", rationale: "Income verified; approve as requested." };
    // Another session holds the case row (as a long-running request would).
    const qr = h.ds.createQueryRunner();
    await qr.connect();
    try {
      await qr.startTransaction();
      // The holder is the test's own session: no lock timeout on it.
      await qr.query("SET LOCAL lock_timeout = 0");
      await qr.query("SELECT id FROM loan_case WHERE id = $1 FOR UPDATE", [c.id]);
      const started = Date.now();
      // Raced against a timer: if the lock timeout stopped applying, fail fast, not at 30 s.
      const refused = await Promise.race([
        h
          .as("paolo")
          .post(`/cases/${c.id}/recommendation`, body)
          .then((r) => r),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error("no answer within 5 s: lock timeout not applied")),
            5_000,
          ),
        ),
      ]);
      const waited = Date.now() - started;
      expect(refused.status).toBe(503);
      expect(refused.body).toMatchObject({
        code: "DATABASE_BUSY",
        detail: "The database was busy. This request was not recorded; try again.",
      });
      expect(waited).toBeGreaterThanOrEqual(LOCK_MS - 50);
      expect(waited).toBeLessThan(LOCK_MS + 4_000);
    } finally {
      if (qr.isTransactionActive) await qr.rollbackTransaction();
      await qr.release();
    }
    expect(await snapshot()).toEqual(before);
    await h.as("paolo").post(`/cases/${c.id}/recommendation`, body).expect(200);
  });
});

describe("DB-3 readiness", () => {
  it("/health/ready is 200 when the database answers and nothing is pending; /health stays liveness", async () => {
    expect((await h.anonymous().get("/health/ready").expect(200)).body).toEqual({
      status: "ready",
    });
    expect((await h.anonymous().get("/health").expect(200)).body).toEqual({ status: "ok" });
  });

  it("a migration listed in code but not applied makes it 503 NOT_READY, saying only that", async () => {
    const [last] = await h.ds.query(
      "SELECT id, timestamp, name FROM migrations ORDER BY timestamp DESC LIMIT 1",
    );
    await h.ds.query("DELETE FROM migrations WHERE id = $1", [last.id]);
    try {
      const res = await h.anonymous().get("/health/ready").expect(503);
      expect(res.body).toMatchObject({
        code: "NOT_READY",
        detail: "Not ready: database migrations are pending.",
      });
      expect(JSON.stringify(res.body)).not.toMatch(connectionDetails());
    } finally {
      await h.ds.query("INSERT INTO migrations (id, timestamp, name) VALUES ($1, $2, $3)", [
        last.id,
        last.timestamp,
        last.name,
      ]);
    }
    await h.anonymous().get("/health/ready").expect(200);
  });

  it("with no migrations table at all it is 503 too, and it does not create one (the probe never writes)", async () => {
    const rows = (await h.ds.query("SELECT id, timestamp, name FROM migrations ORDER BY id")) as {
      id: number;
      timestamp: string;
      name: string;
    }[];
    await h.ds.query("ALTER TABLE migrations RENAME TO migrations_held");
    try {
      const res = await h.anonymous().get("/health/ready").expect(503);
      expect(res.body.detail).toBe("Not ready: database migrations are pending.");
      const [table] = await h.ds.query("SELECT to_regclass('public.migrations') AS t");
      expect(table.t).toBeNull();
    } finally {
      await h.ds.query("ALTER TABLE migrations_held RENAME TO migrations");
    }
    expect(await count(h.ds, "SELECT count(*) AS n FROM migrations")).toBe(rows.length);
    await h.anonymous().get("/health/ready").expect(200);
  });
});

/** Every part of the test database's URL that a response must never show. */
function connectionDetails(): RegExp {
  const url = new URL(process.env.DATABASE_URL as string);
  const parts = [url.hostname, url.port, url.pathname.slice(1), url.username, url.password]
    .filter((p) => p.length > 0)
    .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`${parts.join("|")}|postgres`, "i");
}
