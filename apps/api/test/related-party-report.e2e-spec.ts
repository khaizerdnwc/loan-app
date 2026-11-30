import type { RelatedPartyReport } from "@loan/core";
import { type Harness, type Persona, startHarness, submitCase } from "./support/harness";

/**
 * RP-1..RP-3 (PRD CMP-006 reporting): related-party lending in the period, from the decisions'
 * stored snapshots; counts and peso totals only; the same readers as the other reports; the CSV
 * matches and each download is audited.
 */
let h: Harness;
const refs: string[] = [];
let approvedId = "";

beforeAll(async () => {
  h = await startHarness();
  // One related party approved by the head of credit (L3), one still in review, and one
  // applicant who is not a related party.
  const approved = await submitCase(h, {
    applicantId: "APL-NAVARRO",
    amount: "60000.00",
    tenorMonths: 12,
  });
  const waiting = await submitCase(h, {
    applicantId: "APL-NAVARRO",
    amount: "45000.50",
    tenorMonths: 12,
  });
  const other = await submitCase(h, {
    applicantId: "APL-MARIA",
    amount: "70000.00",
    tenorMonths: 12,
  });
  refs.push(approved.reference, waiting.reference, other.reference);
  approvedId = approved.id;
  await h
    .as("paolo")
    .post(`/cases/${approved.id}/recommendation`, {
      type: "APPROVE",
      rationale: "Staff loan, standard terms.",
    })
    .expect(200);
  await h.as("teo").post(`/cases/${approved.id}/approve`).expect(200);
});
afterAll(async () => {
  await h.close();
});

/** The CSV download, its body read as text (the response is a stream). */
const download = (persona: Persona = "diane") =>
  h
    .as(persona)
    .get("/reports/related-party.csv")
    .buffer(true)
    .parse((r, done) => {
      let text = "";
      r.on("data", (chunk: Buffer) => {
        text += chunk.toString("utf8");
      });
      r.on("end", () => done(null, text));
    });
/** Rewrite the approved case's APPROVED event details (insert-only: the trigger is off for it). */
async function writeApprovedEvent(set: string, params: unknown[] = []): Promise<void> {
  await h.ds.query("ALTER TABLE activity_event DISABLE TRIGGER activity_event_insert_only");
  try {
    await h.ds.query(
      `UPDATE activity_event SET details = ${set} WHERE case_id = $1 AND action = 'APPROVED'`,
      [approvedId, ...params],
    );
  } finally {
    await h.ds.query("ALTER TABLE activity_event ENABLE TRIGGER activity_event_insert_only");
  }
}

/**
 * Run `check` with the APPROVED event's details edited by `set`, then put back exactly what the
 * event held before (read first, so the restore follows whatever the API wrote).
 */
async function withApprovedEvent(set: string, check: () => Promise<void>): Promise<void> {
  const [before] = (await h.ds.query(
    "SELECT details FROM activity_event WHERE case_id = $1 AND action = 'APPROVED'",
    [approvedId],
  )) as { details: Record<string, unknown> }[];
  if (!before) throw new Error("the approved case has its APPROVED event");
  await writeApprovedEvent(set);
  try {
    await check();
  } finally {
    await writeApprovedEvent("$2::jsonb", [JSON.stringify(before.details)]);
  }
}

/**
 * Run `check` with the approved case's approver set to `approvedBy` (null: approved
 * automatically), then put back exactly the approver it had before (read first).
 */
async function withApprovedBy(
  approvedBy: string | null,
  check: () => Promise<void>,
): Promise<void> {
  const [before] = (await h.ds.query("SELECT approved_by FROM loan_case WHERE id = $1", [
    approvedId,
  ])) as { approved_by: string | null }[];
  if (!before) throw new Error("the approved case exists");
  await h.ds.query("UPDATE loan_case SET approved_by = $2 WHERE id = $1", [approvedId, approvedBy]);
  try {
    await check();
  } finally {
    await h.ds.query("UPDATE loan_case SET approved_by = $2 WHERE id = $1", [
      approvedId,
      before.approved_by,
    ]);
  }
}

const report = async (persona: Persona = "diane") =>
  (await h.as(persona).get("/reports/related-party").expect(200)).body as RelatedPartyReport;
const exportsAudited = async () =>
  (
    (await h.ds.query(
      "SELECT count(*)::int AS n FROM audit_event WHERE action = 'REPORT_EXPORTED' AND details->>'report' = 'RELATED_PARTY'",
    )) as { n: number }[]
  )[0]?.n ?? 0;

describe("RP-1 the related-party lending report (PRD CMP-006)", () => {
  it("counts the related-party applications from the snapshots: how decided, where now, approved by which level, and peso totals summed exactly", async () => {
    const r = await report();
    expect(r).toMatchObject({
      applications: 2,
      unflaggedDecisions: 0,
      approvedOutsideDelegation: 0,
      requestedAmount: "105000.50",
      approvedAmount: "60000.00",
    });
    expect(r.outcomes).toEqual([
      { key: "AUTO_APPROVE", count: 0, share: "0.0000" },
      { key: "REFER", count: 2, share: "1.0000" },
      { key: "AUTO_DECLINE", count: 0, share: "0.0000" },
    ]);
    expect(r.statuses.map((s) => [s.key, s.count])).toEqual([
      ["OFFER", 1],
      ["REVIEW", 1],
    ]);
    expect(r.approvals).toEqual([
      expect.objectContaining({ key: "L3", count: 1, share: "1.0000", label: expect.any(String) }),
    ]);
  });

  it("carries no applicant and no case reference, in the report or the file", async () => {
    const body = JSON.stringify(await report());
    const file = (await download().expect(200)).body as string;
    for (const text of [body, file]) {
      for (const ref of refs) expect(text).not.toContain(ref);
      expect(text).not.toMatch(/Navarro|Santos|APL-/);
    }
  });

  it("an approval recorded at a level not delegated related-party loans is counted as outside the delegation", async () => {
    // As if an L2 approver had approved it (the API refuses that; the report must still see it).
    await withApprovedEvent(
      `details || '{"approvalLevel": "L2", "exceptionsDelegated": []}'`,
      async () => {
        const r = await report();
        expect(r.approvedOutsideDelegation).toBe(1);
        expect(r.approvals.map((a) => a.key)).toEqual(["L2"]);
      },
    );
  });

  it("an older approval with no level on its event falls back to the approver's level today", async () => {
    await withApprovedEvent(`details - 'approvalLevel' - 'exceptionsDelegated'`, () =>
      withApprovedBy("STF-RINA", async () => {
        const r = await report();
        expect(r.approvedOutsideDelegation).toBe(1);
        expect(r.approvals.map((a) => a.key)).toEqual(["L2"]);
      }),
    );
  });

  it("an automatic approval of a related party is outside the delegation, under AUTOMATIC", async () => {
    // As if the engine had approved it (a related party is always referred from RS-PL-2 on):
    // no approver, and no APPROVED event for this decision (its decision id taken off the
    // event), so the report has no recorded level and no person to fall back on.
    await withApprovedEvent(`details - 'decisionId'`, () =>
      withApprovedBy(null, async () => {
        const r = await report();
        expect(r.approvedOutsideDelegation).toBe(1);
        expect(r.approvals).toEqual([
          { key: "AUTOMATIC", label: "Approved automatically", count: 1, share: "1.0000" },
        ]);
      }),
    );
  });

  it("the delegation is judged by the level recorded at approval: changing the approver's level later changes nothing", async () => {
    const event = (
      (await h.ds.query(
        "SELECT details FROM activity_event WHERE case_id = $1 AND action = 'APPROVED'",
        [approvedId],
      )) as { details: Record<string, unknown> }[]
    )[0]?.details;
    expect(event).toMatchObject({ approvalLevel: "L3", decisionId: expect.any(String) });
    expect(event?.exceptionsDelegated).toContain("RELATED_PARTY");
    // Staff rows outlive this file (the harness resets cases, not staff): put back what was read.
    const [teo] = (await h.ds.query("SELECT approval_level FROM staff WHERE id = 'STF-TEO'")) as {
      approval_level: string | null;
    }[];
    if (!teo) throw new Error("the head of credit is seeded");
    await h.ds.query("UPDATE staff SET approval_level = 'L1' WHERE id = 'STF-TEO'");
    try {
      const r = await report();
      expect(r.approvedOutsideDelegation).toBe(0);
      expect(r.approvals.map((a) => a.key)).toEqual(["L3"]);
    } finally {
      await h.ds.query("UPDATE staff SET approval_level = $1 WHERE id = 'STF-TEO'", [
        teo.approval_level,
      ]);
    }
  });

  it("a decision made before the flag existed (no related-party field) is left out and counted apart", async () => {
    const other = await submitCase(h, {
      applicantId: "APL-MARIA",
      amount: "50000.00",
      tenorMonths: 12,
    });
    await h.ds.query("ALTER TABLE decision_record DISABLE TRIGGER decision_record_insert_only");
    try {
      await h.ds.query(
        `UPDATE decision_record SET inputs = inputs #- '{applicant,relatedParty}'
          WHERE id = (SELECT decision_id FROM loan_case WHERE id = $1)`,
        [other.id],
      );
    } finally {
      await h.ds.query("ALTER TABLE decision_record ENABLE TRIGGER decision_record_insert_only");
    }
    const r = await report();
    expect(r.unflaggedDecisions).toBe(1);
    expect(r.applications).toBe(2);
  });
});

describe("RP-2 who may read it", () => {
  it("the readers of the other reports, and no one else", async () => {
    // Every reader gets the same figures (the report has no per-role view).
    const expected = await report();
    for (const persona of ["paolo", "rina", "diane", "leo"] as const) {
      expect(await report(persona)).toEqual(expected);
    }
    for (const persona of ["marco", "ella"] as const) {
      await h.as(persona).get("/reports/related-party").expect(403);
      await h.as(persona).get("/reports/related-party.csv").expect(403);
    }
    await h.anonymous().get("/reports/related-party").expect(401);
    await h.anonymous().get("/reports/related-party.csv").expect(401);
    await h.as("diane").get("/reports/related-party?from=yesterday").expect(400);
    await h.as("diane").get("/reports/related-party.csv?from=yesterday").expect(400);
  });
});

describe("RP-3 the CSV file", () => {
  it("holds the same figures as the report, not cached, and each download is audited", async () => {
    const r = await report();
    const before = await exportsAudited();
    const res = await download().expect(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["content-disposition"]).toBe(
      `attachment; filename="related-party-lending-${r.period.from}-to-${r.period.to}.csv"`,
    );
    const file = res.body as string;
    expect(file).toContain(`Related-party applications,${r.applications}`);
    expect(file).toContain(`Requested amount (PHP),${r.requestedAmount}`);
    expect(file).toContain(`Approved amount (PHP),${r.approvedAmount}`);
    expect(file).toContain(`Approved outside the delegation,${r.approvedOutsideDelegation}`);
    expect(file).toContain(
      `"Decisions without the related-party flag (before RS-PL-2, not counted)",${r.unflaggedDecisions}`,
    );
    const lines = file.split("\r\n");
    for (const o of r.outcomes) expect(lines).toContain(`${o.key},,${o.count},${o.share}`);
    for (const s of r.statuses)
      expect(lines).toContain(`${s.key},${s.label},${s.count},${s.share}`);
    for (const a of r.approvals)
      expect(lines).toContain(`${a.key},${a.label},${a.count},${a.share}`);
    expect(await exportsAudited()).toBe(before + 1);
  });
});
