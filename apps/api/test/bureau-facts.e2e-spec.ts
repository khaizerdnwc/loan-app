import type { CaseDetail } from "@loan/core";
import { type Harness, setMode, startHarness, submitCase, twin } from "./support/harness";

/**
 * BU-1: the case's decision carries the bureau report it used (PRD WF-006), copied field for
 * field from the stored input snapshot, never re-pulled or recomputed.
 */
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});
afterEach(async () => {
  await h.ds.query("TRUNCATE sim.service_mode");
});

/** The stored snapshot's bureau part, read from the database. */
const storedBureau = async (decisionId: string) =>
  (
    (await h.ds.query("SELECT inputs -> 'bureau' AS bureau FROM decision_record WHERE id = $1", [
      decisionId,
    ])) as { bureau: Record<string, unknown> }[]
  )[0]?.bureau;

const read = async (id: string, persona: "paolo" | "joy" | "diane" = "paolo") =>
  (await h.as(persona).get(`/cases/${id}`).expect(200)).body as CaseDetail;

describe("BU-1 the bureau report a decision used, from its stored snapshot", () => {
  it.each([
    ["a full file", "APL-MARIA", "FULL"],
    ["a thin file", "APL-JOEL", "THIN"],
    ["no bureau record", "APL-NINA", "NO_HIT"],
  ])("%s: every field equals the snapshot's", async (_label, applicantId, depth) => {
    const c = await submitCase(h, { applicantId, amount: "60000.00", tenorMonths: 12 });
    const decision = (await read(c.id)).decision;
    if (!decision) throw new Error("a submitted case has a decision");
    const stored = await storedBureau(decision.id);
    expect(stored?.status).toBe("OK");
    // The persona still gives the file this case covers.
    expect(stored?.fileDepth).toBe(depth);
    // A current record keeps when the report was produced, so a copy that dropped it would fail.
    expect(stored?.retrievedAt).toEqual(expect.any(String));
    expect(decision.bureau).toEqual({
      status: "OK",
      fileDepth: stored?.fileDepth,
      bureauScore: stored?.bureauScore,
      tradeLines: stored?.tradeLines,
      utilisationPct: stored?.utilisationPct,
      delinquencies12m: stored?.delinquencies12m,
      existingDefault: stored?.existingDefault,
      monthsOnFile: stored?.monthsOnFile,
      retrievedAt: stored?.retrievedAt ?? null,
      fromCache: stored?.fromCache ?? false,
    });
    // The same for every reader who sees this case in review (the view has no role branch).
    for (const persona of ["joy", "diane"] as const) {
      expect((await read(c.id, persona)).decision?.bureau).toEqual(decision.bureau);
    }
  });

  it("a recent report reused: fromCache true and the report's own time, as stored", async () => {
    const applicantId = await twin(h, "APL-MARIA");
    const first = await submitCase(h, { applicantId }, { sameApplicant: true });
    await h
      .as("paolo")
      .post(`/cases/${first.id}/withdraw`, { reasonCode: "NOT_PROCEEDING" })
      .expect(200);
    const second = await submitCase(h, { applicantId }, { sameApplicant: true });
    const decision = (await read(second.id)).decision;
    if (!decision) throw new Error("a submitted case has a decision");
    const stored = await storedBureau(decision.id);
    expect(stored?.fromCache).toBe(true);
    expect(decision.bureau).toMatchObject({
      status: "OK",
      fromCache: true,
      retrievedAt: stored?.retrievedAt,
    });
  });

  it.each([
    ["TIMEOUT", /^timeout: /],
    ["MALFORMED", /^malformed: /],
  ] as const)(
    "the bureau in %s mode: the failure kind read from the stored reason, and the case referred",
    async (mode, prefix) => {
      await setMode(h, "CREDIT_BUREAU", mode);
      const c = await submitCase(h, {
        applicantId: "APL-MARIA",
        amount: "60000.00",
        tenorMonths: 12,
      });
      expect(c.status).toBe("REVIEW");
      const decision = (await read(c.id)).decision;
      if (!decision) throw new Error("a submitted case has a decision");
      const stored = await storedBureau(decision.id);
      expect(String(stored?.reason)).toMatch(prefix);
      expect(decision.bureau).toEqual({
        status: "UNAVAILABLE",
        reason: stored?.reason,
        failure: mode,
      });
    },
  );

  it("a bureau outage: the snapshot's unavailable reason, and the case referred", async () => {
    await setMode(h, "CREDIT_BUREAU", "OUTAGE");
    const c = await submitCase(h, {
      applicantId: "APL-MARIA",
      amount: "60000.00",
      tenorMonths: 12,
    });
    expect(c.status).toBe("REVIEW");
    const decision = (await read(c.id)).decision;
    if (!decision) throw new Error("a submitted case has a decision");
    const stored = await storedBureau(decision.id);
    expect(stored?.status).toBe("UNAVAILABLE");
    expect(decision.bureau).toEqual({
      status: "UNAVAILABLE",
      reason: stored?.reason,
      failure: "OUTAGE",
    });
    expect(String(stored?.reason)).toMatch(/^outage: /);
  });

  it("reading the case pulls nothing from the bureau: the provider is down and the facts are unchanged", async () => {
    const c = await submitCase(h, { applicantId: "APL-JOEL", amount: "60000.00", tenorMonths: 12 });
    const before = (await read(c.id)).decision?.bureau;
    const calls = async () =>
      (
        (await h.ds.query(
          "SELECT count(*)::int AS n FROM provider_call WHERE service = 'CREDIT_BUREAU'",
        )) as { n: number }[]
      )[0]?.n;
    const callsBefore = await calls();
    await setMode(h, "CREDIT_BUREAU", "OUTAGE");
    expect((await read(c.id)).decision?.bureau).toEqual(before);
    expect(await calls()).toBe(callsBefore);
  });
});
