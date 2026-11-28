import { AuditService, EXCLUDED_TABLES, READ_TABLES } from "@loan/base";
import type { DataAccessExport } from "@loan/core";
import {
  count,
  type Harness,
  readyForChecker,
  setMode,
  startHarness,
  submitCase,
} from "./support/harness";

/** A data subject's access request (PRD CMP-004), over this file's own applicants. */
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

const AML_WORDS = /sanction|watchlist|AML|escalat|screening|money laundering|compliance review/i;

const accessCount = () =>
  count(h.ds, "SELECT count(*) AS n FROM audit_event WHERE action = 'DATA_ACCESS_EXPORTED'");

/** Diane takes the applicant's file; the attachment's body as text, and its headers. */
async function download(applicantId: string) {
  const res = await h
    .as("diane")
    .get(`/compliance/applicants/${applicantId}/data-access`)
    .buffer(true)
    .parse((r, done) => {
      let body = "";
      r.on("data", (chunk: Buffer) => {
        body += chunk.toString("utf8");
      });
      r.on("end", () => done(null, body));
    })
    .expect(200);
  return { text: res.body as string, headers: res.headers };
}

describe("data subject access requests (PRD CMP-004)", () => {
  it("DSR-1 Compliance takes one applicant's file: record, consents, cases, decisions, messages and history, as an audited JSON download", async () => {
    const c = await submitCase(h, {
      applicantId: "APL-JOEL",
      amount: "200000.00",
      tenorMonths: 36,
    });
    const applicantId = c.applicant.id;
    await h
      .as("paolo")
      .post(`/cases/${c.id}/recommendation`, {
        type: "APPROVE",
        rationale: "STAFF-NOTE: income checked against payslips, approve.",
      })
      .expect(200);
    const before = await accessCount();
    const { text, headers } = await download(applicantId);
    expect(headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(headers["cache-control"]).toBe("no-store");
    // The Manila business date (UTC+8), as everything else Compliance sees.
    const day = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
    expect(headers["content-disposition"]).toBe(
      `attachment; filename="data-access-${applicantId}-${day}.json"`,
    );
    const file = JSON.parse(text) as DataAccessExport;
    expect(file.applicant).toMatchObject({ id: applicantId, fullName: "Joel Reyes" });
    expect(file.consents).toEqual([
      expect.objectContaining({
        caseReference: c.reference,
        creditBureauCheck: true,
        dataProcessing: true,
      }),
    ]);
    expect(file.cases).toHaveLength(1);
    const [kase] = file.cases;
    expect(kase).toMatchObject({
      reference: c.reference,
      stage: "Being reviewed",
      channel: "At a WhiteBank branch",
    });
    // Borrower-safe: the outcome and the borrower's wording; no score, grade or staff wording.
    expect(kase?.decisions).toEqual([
      expect.objectContaining({
        outcome: "Sent for review",
        reasons: expect.arrayContaining(["We could not confirm enough credit history."]),
      }),
    ]);
    expect(text).not.toMatch(/"score"|"grade"|Thin bureau file|STAFF-NOTE|bureauScore/);
    // The bureau's report as lending holds it, without its score.
    expect(file.bureauReports).toEqual([
      expect.objectContaining({ fileDepth: expect.any(String), tradeLines: expect.any(Number) }),
    ]);
    expect(kase?.messages).toEqual([
      expect.objectContaining({
        channel: "Email",
        subject: "Your WhiteBank loan application is being reviewed",
      }),
    ]);
    expect(kase?.history.map((e) => e.what)).toEqual(
      expect.arrayContaining([
        "Application submitted",
        "Application assessed",
        "Reviewed by a loan officer",
      ]),
    );

    expect(await accessCount()).toBe(before + 1);
    const [entry] = (await h.ds.query(
      `SELECT actor_id, summary, details FROM audit_event
        WHERE action = 'DATA_ACCESS_EXPORTED' ORDER BY seq DESC LIMIT 1`,
    )) as { actor_id: string; summary: string; details: Record<string, unknown> }[];
    expect(entry).toEqual({
      actor_id: "STF-DIANE",
      summary: `Prepared the data access file for applicant ${applicantId} (1 application(s)).`,
      details: { applicantId, cases: 1, fileName: `data-access-${applicantId}-${day}.json` },
    });
  });

  it("DSR-2 nothing about an AML review reaches the file: a sanctions knockout and a hold before disbursement (no tipping-off)", async () => {
    const ramon = await submitCase(h, { applicantId: "APL-RAMON", amount: "50000.00" });
    expect(ramon.status).toBe("DECLINED");
    // The case history in the database does hold the escalation; the file must not.
    expect(
      await count(
        h.ds,
        "SELECT count(*) AS n FROM activity_event WHERE case_id = $1 AND action LIKE 'AML_%'",
        [ramon.id],
      ),
    ).toBeGreaterThan(0);
    const { text } = await download(ramon.applicant.id);
    expect(text).not.toMatch(AML_WORDS);
    expect((JSON.parse(text) as DataAccessExport).cases[0]?.decisions).toEqual([
      {
        decidedAt: expect.any(String),
        outcome: "Declined",
        reasons: ["Your application does not meet our lending requirements."],
      },
    ]);

    const dario = await submitCase(h, {
      applicantId: "APL-DARIO",
      amount: "60000.00",
      tenorMonths: 12,
    });
    await readyForChecker(h, dario.id);
    await h.as("ella").post(`/cases/${dario.id}/booking/approve`).expect(409);
    expect(
      await count(
        h.ds,
        "SELECT count(*) AS n FROM activity_event WHERE case_id = $1 AND action LIKE 'AML_%'",
        [dario.id],
      ),
    ).toBeGreaterThan(0);
    // A held booking reads exactly like any booking not yet completed: no status code, no
    // "failed", no reason.
    const held = await download(dario.applicant.id);
    expect(held.text).not.toMatch(AML_WORDS);
    expect(held.text).not.toMatch(/BOOKING_FAILED|Booking failed/i);
    const heldCase = (JSON.parse(held.text) as DataAccessExport).cases[0];
    expect(heldCase?.stage).toBe("Loan being finalised");
    expect(heldCase?.history.map((e) => e.what)).toContain("Loan booking not completed yet");
  });

  it("DSR-2 a booking that failed for a technical reason and was then retried reads the same way: no failure code or wording", async () => {
    const maria = await submitCase(h, {
      applicantId: "APL-MARIA",
      amount: "60000.00",
      tenorMonths: 12,
    });
    await readyForChecker(h, maria.id);
    await setMode(h, "CORE_BANKING", "TIMEOUT");
    await h.as("ella").post(`/cases/${maria.id}/booking/approve`).expect(503);
    await setMode(h, "CORE_BANKING", "OK");
    await h.as("lito").post(`/cases/${maria.id}/booking/approve`).expect(200);
    const { text } = await download(maria.applicant.id);
    expect(text).not.toMatch(
      /BOOKING_FAILED|Booking failed|PENDING_CHECKER|timed out|did not answer/i,
    );
    const [booked] = (JSON.parse(text) as DataAccessExport).cases;
    expect(booked?.stage).toBe("Loan released");
    expect(booked?.history.map((e) => e.what)).toEqual(
      expect.arrayContaining([
        "Loan booking not completed yet",
        "Loan booked and the money released",
      ]),
    );
    expect(booked?.loanAccount?.schedule).toHaveLength(12);
  });

  it("DSR-3 Compliance only: every other role 403, signed out 401, an unknown applicant 404, a malformed id 400; none is audited", async () => {
    const c = await submitCase(h, { applicantId: "APL-MARIA", amount: "60000.00" });
    const path = `/compliance/applicants/${c.applicant.id}/data-access`;
    const before = await accessCount();
    for (const persona of ["paolo", "rina", "marco", "ella", "leo"] as const) {
      await h.as(persona).get(path).expect(403);
    }
    await h.anonymous().get(path).expect(401);
    const unknown = await h
      .as("diane")
      .get("/compliance/applicants/APL-NOBODY/data-access")
      .expect(404);
    expect(unknown.body.detail).toBe("No such applicant, or it is not visible to your role.");
    const bad = await h
      .as("diane")
      .get("/compliance/applicants/apl%20maria/data-access")
      .expect(400);
    expect(bad.body.code).toBe("VALIDATION_FAILED");
    expect(await accessCount()).toBe(before);
  });

  it("DSR-3 a request the audit log cannot record is refused (500): no file is handed out", async () => {
    const c = await submitCase(h, { applicantId: "APL-MARIA", amount: "60000.00" });
    const path = `/compliance/applicants/${c.applicant.id}/data-access`;
    const before = await accessCount();
    const audit = h.app.get(AuditService);
    const spy = jest
      .spyOn(audit, "record")
      .mockRejectedValueOnce(new Error("simulated audit store failure"));
    try {
      const res = await h.as("diane").get(path).expect(500);
      expect(res.headers["content-disposition"]).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain("Maria Santos");
    } finally {
      spy.mockRestore();
    }
    expect(await accessCount()).toBe(before);
    await download(c.applicant.id);
    expect(await accessCount()).toBe(before + 1);
  });

  it("DSR-4 the file covers every table holding applicant or case data, or names why one is left out (from the catalogue)", async () => {
    const rows = (await h.ds.query(
      `SELECT DISTINCT table_name AS t FROM information_schema.columns
        WHERE table_schema = 'public'
          AND column_name IN ('applicant_id', 'case_id', 'matched_applicant_id')
        ORDER BY table_name`,
    )) as { t: string }[];
    const classified = new Set<string>([
      ...Object.keys(READ_TABLES),
      ...Object.keys(EXCLUDED_TABLES),
    ]);
    expect(rows.map((r) => r.t).filter((t) => !classified.has(t))).toEqual([]);
    // Every exclusion names a real table, with a reason.
    const tables = new Set(rows.map((r) => r.t));
    for (const [t, why] of Object.entries(EXCLUDED_TABLES)) {
      expect({ t, present: tables.has(t), why: why.length > 0 }).toEqual({
        t,
        present: true,
        why: true,
      });
    }
  });
});
