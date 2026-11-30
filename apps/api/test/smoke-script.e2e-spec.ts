import { spawn } from "node:child_process";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { type Harness, resetData, startHarness } from "./support/harness";

/**
 * SM-4: scripts/deploy/smoke.mjs against the real API (the harness app on an ephemeral port,
 * the seeded test database), so drift in a route, a role's landing read or the seeded account
 * list breaks this test rather than the first run in the field.
 */
const SCRIPT = resolve(__dirname, "../../../scripts/deploy/smoke.mjs");

let h: Harness;
let url: string;
beforeAll(async () => {
  h = await startHarness();
  await h.app.listen(0, "127.0.0.1");
  const { port } = h.app.getHttpServer().address() as AddressInfo;
  url = `http://127.0.0.1:${port}`;
});
afterAll(async () => {
  await h.close();
});

function smoke(args: string[] = []): Promise<{ code: number | null; stdout: string }> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      env: { PATH: process.env.PATH ?? "", SMOKE_URL: url },
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
    let stdout = "";
    child.stdout.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr.on("data", (d) => {
      stdout += String(d);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ code, stdout });
    });
  });
}

/**
 * Every user table's content (all schemas: lending, simulator, migrations), as a row count and an
 * md5 over its rows in text form, sorted, so an UPDATE shows as well as an INSERT or DELETE.
 * audit_event is left out here: a sign-in legitimately appends to it, so the test checks it by
 * seq instead (exactly the sign-in entries). No other table is excluded: signing in updates no
 * row (no last-sign-in column; the session is a cookie, not a row).
 */
async function fingerprints(): Promise<Record<string, string>> {
  const tables = (await h.ds.query(
    `SELECT schemaname || '.' || relname AS t FROM pg_stat_user_tables
      WHERE (schemaname, relname) <> ('public', 'audit_event') ORDER BY 1`,
  )) as { t: string }[];
  const prints: Record<string, string> = {};
  for (const { t } of tables) {
    const [schema, table] = t.split(".");
    const [row] = (await h.ds.query(
      `SELECT count(*)::int AS n, md5(coalesce(string_agg(r::text, E'\\n' ORDER BY r::text), '')) AS h
         FROM "${schema}"."${table}" r`,
    )) as { n: number; h: string }[];
    prints[t] = `${row?.n} ${row?.h}`;
  }
  return prints;
}

describe("the smoke script against the real API (SM-4)", () => {
  it("default mode passes every check: probes, every seeded account and its landing read, the simulators, each demo feature's read", async () => {
    const r = await smoke();
    expect(r.stdout).toContain("✔ /health is ok");
    expect(r.stdout).toContain("✔ /health/ready is ready");
    expect(r.stdout.match(/^✔ \w+ \([A-Z_]+\) signs in and reads/gm)).toHaveLength(11);
    expect(r.stdout).toMatch(/✔ all \d+ simulated services are in OK mode/);
    // Every demo feature answers its read on the seeded deployment (all modules on).
    expect(r.stdout.match(/^✔ [^:]+: \/[a-z/-]+ answers \(as [a-z]+\)$/gm)).toHaveLength(16);
    expect(r.stdout).toMatch(/✔ audit chain intact \(\d+ entries checked\)/);
    expect(r.stdout).toContain("smoke: every check passed");
    expect(r.code).toBe(0);
  }, 60_000);

  it("default mode writes nothing but the sign-in audit entries: every other table's content is unchanged", async () => {
    const before = await fingerprints();
    const [{ seq }] = (await h.ds.query(
      "SELECT COALESCE(max(seq), 0)::text AS seq FROM audit_event",
    )) as [{ seq: string }];
    const r = await smoke();
    expect(r.code).toBe(0);
    const after = await fingerprints();
    expect(Object.keys(before).length).toBeGreaterThan(20);
    expect(after).toEqual(before);
    const added = (await h.ds.query(
      "SELECT action, count(*)::int AS n FROM audit_event WHERE seq > $1::bigint GROUP BY action",
      [seq],
    )) as { action: string; n: number }[];
    expect(added).toEqual([{ action: "SIGN_IN_SUCCEEDED", n: 11 }]);
  }, 60_000);

  it("--journey on a reset database takes one application to DISBURSED", async () => {
    await resetData(h.ds);
    const r = await smoke(["--journey"]);
    expect(r.stdout).toMatch(/✔ journey: APP-\d+ was approved, booked and disbursed/);
    expect(r.code).toBe(0);
    const [row] = await h.ds.query(
      "SELECT status FROM loan_case WHERE applicant_id = 'APL-HERNAN' ORDER BY created_at DESC LIMIT 1",
    );
    expect(row?.status).toBe("DISBURSED");
  }, 60_000);
});
