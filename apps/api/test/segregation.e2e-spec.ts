import type { SegregationPairView, SegregationReport } from "@loan/core";
import {
  count,
  type Harness,
  resetCalendar,
  resetData,
  startHarness,
  submitCase,
} from "./support/harness";

/**
 * Segregation of duties (PRD CMP-011, SD-1..SD-4): every maker-checker pair completed in a
 * period, read from the record of each step, and any self-approval that got through.
 */
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});
beforeEach(async () => {
  // Empty case tables and change requests, flags on, PL live: each test counts its own pairs.
  await resetData(h.ds);
});
afterEach(async () => {
  await resetCalendar(h.ds);
});

const report = async (query = "") =>
  (await h.as("diane").get(`/reports/segregation${query}`).expect(200)).body as SegregationReport;
const typeOf = (r: SegregationReport, type: string) => r.types.find((t) => t.type === type);
const manilaDay = (days = 0) =>
  new Date(Date.now() + 8 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);

/** A weekday after today that is not a holiday now. */
async function freeWorkday(): Promise<string> {
  const rows = (await h.ds.query(
    "SELECT to_char(date, 'YYYY-MM-DD') AS d FROM business_holiday",
  )) as { d: string }[];
  const taken = new Set(rows.map((r) => r.d));
  for (let d = 30; ; d++) {
    const date = manilaDay(d);
    const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6 && !taken.has(date)) return date;
  }
}

/**
 * Insert activity events directly, around the services (the table's guard refuses only
 * UPDATE, DELETE and TRUNCATE, so a plain INSERT needs nothing switched off).
 */
async function plantEvents(
  rows: { caseId: string; actor: string; role: string; action: string; at: Date }[],
): Promise<void> {
  for (const r of rows) {
    await h.ds.query(
      `INSERT INTO activity_event (case_id, actor_id, actor_name, actor_role, action, summary, details, created_at)
       VALUES ($1, $2, $2, $3, $4, 'Planted', '{}'::jsonb, $5)`,
      [r.caseId, r.actor, r.role, r.action, r.at.toISOString()],
    );
  }
}

/** One completed pair of each kind, through the API. Returns the case references. */
async function onePairEach(): Promise<{ approved: string; booked: string }> {
  // Recommendation (Paolo) then approval (Rina).
  const referred = await submitCase(h, {
    applicantId: "APL-JOEL",
    amount: "200000.00",
    tenorMonths: 36,
  });
  await h
    .as("paolo")
    .post(`/cases/${referred.id}/recommendation`, {
      type: "APPROVE",
      rationale: "Income verified; approve as requested.",
    })
    .expect(200);
  await h.as("rina").post(`/cases/${referred.id}/approve`).expect(200);
  // Booking submitted (Marco) then approved (Lito).
  const offer = await submitCase(h, { applicantId: "APL-MARIA" });
  await h.as("marco").post(`/cases/${offer.id}/sign`).expect(200);
  await h.as("marco").post(`/cases/${offer.id}/booking`).expect(200);
  await h.as("lito").post(`/cases/${offer.id}/booking/approve`).expect(200);
  // Automation, feature flag and calendar changes: Leo drafts, Celia approves.
  await h
    .as("leo")
    .post("/automation/PL/changes", { kind: "SET_MODE", mode: "SHADOW", reason: "SD test" })
    .expect(201);
  const [auto] = await h.ds.query("SELECT id FROM automation_change WHERE status = 'PENDING'");
  await h.as("celia").post(`/automation/PL/changes/${auto.id}/approve`, {}).expect(200);
  await h
    .as("leo")
    .post("/features/flags/EMAIL_INTAKE/changes", { enabled: false, reason: "SD test" })
    .expect(201);
  const [flag] = await h.ds.query("SELECT id FROM feature_flag_change WHERE status = 'PENDING'");
  await h
    .as("celia")
    .post(`/features/flags/EMAIL_INTAKE/changes/${flag.id}/approve`, {})
    .expect(200);
  await h
    .as("leo")
    .post("/calendar/changes", {
      action: "ADD",
      date: await freeWorkday(),
      name: "SD test",
      reason: "SD test",
    })
    .expect(201);
  const [day] = await h.ds.query("SELECT id FROM business_holiday_change WHERE status = 'PENDING'");
  await h.as("celia").post(`/calendar/changes/${day.id}/approve`, {}).expect(200);
  return { approved: referred.reference, booked: offer.reference };
}

describe("SD-1 one pair of each kind, from the record of each step", () => {
  it("lists each completed pair with maker, checker, what was checked and when; no self-approvals", async () => {
    const refs = await onePairEach();
    const r = await report();
    expect(r.period.to).toBe(manilaDay());
    expect(r.types.map((t) => [t.type, t.checked, t.selfApproved, t.makerMissing])).toEqual([
      ["CASE_APPROVAL", 1, 0, 0],
      ["BOOKING", 1, 0, 0],
      ["AUTOMATION_CHANGE", 1, 0, 0],
      ["FEATURE_FLAG_CHANGE", 1, 0, 0],
      ["CALENDAR_CHANGE", 1, 0, 0],
    ]);
    expect(r.types.every((t) => t.source.length > 0)).toBe(true);
    expect(r.selfApprovals).toEqual([]);
    expect(r.cap).toBe(200);
    expect(r.truncated).toBe(false);
    const pick = (type: string) => r.pairs.find((p) => p.type === type) as SegregationPairView;
    expect(pick("CASE_APPROVAL")).toMatchObject({
      makerId: "STF-PAOLO",
      makerName: "Paolo Tan",
      checkerId: "STF-RINA",
      action: "Approved the case",
      target: refs.approved,
      selfApproved: false,
    });
    expect(pick("BOOKING")).toMatchObject({
      makerId: "STF-MARCO",
      checkerId: "STF-LITO",
      action: "Approved the booking (booked and disbursed)",
      target: refs.booked,
    });
    expect(pick("AUTOMATION_CHANGE")).toMatchObject({
      makerId: "STF-LEO",
      checkerId: "STF-CELIA",
      action: "Approved an automation mode change",
      target: "PL",
    });
    expect(pick("FEATURE_FLAG_CHANGE")).toMatchObject({
      makerId: "STF-LEO",
      checkerId: "STF-CELIA",
      action: "Approved switching a module off",
      target: "EMAIL_INTAKE",
    });
    expect(pick("CALENDAR_CHANGE")).toMatchObject({
      makerId: "STF-LEO",
      checkerId: "STF-CELIA",
      action: "Approved adding a holiday",
    });
    // Newest first.
    const times = r.pairs.map((p) => p.at);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it("an approval is paired with the recommendation it acted on, not the case's current pointer", async () => {
    const c = await submitCase(h, {
      applicantId: "APL-JOEL",
      amount: "200000.00",
      tenorMonths: 36,
    });
    await h
      .as("paolo")
      .post(`/cases/${c.id}/recommendation`, { type: "APPROVE", rationale: "Approve." })
      .expect(200);
    await h.as("rina").post(`/cases/${c.id}/approve`).expect(200);
    // The case row's pointer changed afterwards (as a later step could): the pair must not move.
    await h.ds.query("UPDATE loan_case SET recommended_by = 'STF-RINA' WHERE id = $1", [c.id]);
    const r = await report();
    expect(r.pairs.find((p) => p.type === "CASE_APPROVAL")).toMatchObject({
      makerId: "STF-PAOLO",
      checkerId: "STF-RINA",
      selfApproved: false,
    });
    expect(r.selfApprovals).toEqual([]);
  });
});

describe("SD-1b a booking's every approval attempt pairs with its submission", () => {
  it("a failed attempt and a retry both pair with the one submission; a SYSTEM failure is not a checker step", async () => {
    const offer = await submitCase(h, { applicantId: "APL-MARIA" });
    const t = Date.now() - 10 * 60_000;
    const ops = "LOAN_OPERATIONS";
    const sup = "LOAN_OPERATIONS_SUPERVISOR";
    await plantEvents([
      {
        caseId: offer.id,
        actor: "STF-MARCO",
        role: ops,
        action: "BOOKING_SUBMITTED",
        at: new Date(t),
      },
      {
        caseId: offer.id,
        actor: "STF-LITO",
        role: sup,
        action: "BOOKING_FAILED",
        at: new Date(t + 60_000),
      },
      {
        caseId: offer.id,
        actor: "SYSTEM",
        role: "SYSTEM",
        action: "BOOKING_FAILED",
        at: new Date(t + 90_000),
      },
      {
        caseId: offer.id,
        actor: "STF-ELLA",
        role: sup,
        action: "BOOKING_RETRIED",
        at: new Date(t + 120_000),
      },
    ]);
    const r = await report();
    expect(typeOf(r, "BOOKING")).toMatchObject({ checked: 2, selfApproved: 0, makerMissing: 0 });
    expect(
      r.pairs
        .filter((p) => p.type === "BOOKING")
        .map((p) => [p.makerId, p.checkerId, p.action, p.target]),
    ).toEqual([
      ["STF-MARCO", "STF-ELLA", "Retried the booking (booked and disbursed)", offer.reference],
      ["STF-MARCO", "STF-LITO", "Approved the booking (core banking failed)", offer.reference],
    ]);
  });
});

describe("SD-2 a self-approval that bypassed the services is found", () => {
  it("planted pairs with maker = checker are listed in full and counted, for every kind (no CHECK forbids them)", async () => {
    const c = await submitCase(h, {
      applicantId: "APL-JOEL",
      amount: "200000.00",
      tenorMonths: 36,
    });
    const now = Date.now();
    await plantEvents([
      {
        caseId: c.id,
        actor: "STF-RINA",
        role: "APPROVER",
        action: "RECOMMENDED",
        at: new Date(now - 60_000),
      },
      { caseId: c.id, actor: "STF-RINA", role: "APPROVER", action: "APPROVED", at: new Date(now) },
    ]);
    await h.ds.query(
      `INSERT INTO feature_flag_change (flag_key, requested_enabled, reason, status, requested_by, decided_by, decided_at)
       VALUES ('EMAIL_INTAKE', false, 'Planted', 'APPROVED', 'STF-LEO', 'STF-LEO', now())`,
    );
    await h.ds.query(
      `INSERT INTO automation_change (product_code, kind, requested_mode, from_mode, from_external_engine, reason, status, requested_by, decided_by, decided_at)
       VALUES ('PL', 'SET_MODE', 'SHADOW', 'LIVE', 'NONE', 'Planted', 'APPROVED', 'STF-CELIA', 'STF-CELIA', now())`,
    );
    await h.ds.query(
      `INSERT INTO business_holiday_change (action, holiday_date, name, reason, status, requested_by, decided_by, decided_at)
       VALUES ('ADD', $1, 'Planted', 'Planted', 'APPROVED', 'STF-LEO', 'STF-LEO', now())`,
      [await freeWorkday()],
    );
    const r = await report();
    expect(
      r.selfApprovals.map((p) => [p.type, p.makerId, p.checkerId, p.selfApproved]).sort(),
    ).toEqual(
      [
        ["AUTOMATION_CHANGE", "STF-CELIA", "STF-CELIA", true],
        ["CALENDAR_CHANGE", "STF-LEO", "STF-LEO", true],
        ["CASE_APPROVAL", "STF-RINA", "STF-RINA", true],
        ["FEATURE_FLAG_CHANGE", "STF-LEO", "STF-LEO", true],
      ].sort(),
    );
    expect(r.selfApprovals.find((p) => p.type === "CASE_APPROVAL")?.target).toBe(c.reference);
    for (const type of [
      "CASE_APPROVAL",
      "FEATURE_FLAG_CHANGE",
      "AUTOMATION_CHANGE",
      "CALENDAR_CHANGE",
    ]) {
      expect({ type, self: typeOf(r, type)?.selfApproved }).toEqual({ type, self: 1 });
    }
  });

  it("a planted booking self-approval, and an approval with no recommendation before it", async () => {
    const offer = await submitCase(h, { applicantId: "APL-MARIA" });
    const now = Date.now();
    const sup = "LOAN_OPERATIONS_SUPERVISOR";
    await plantEvents([
      {
        caseId: offer.id,
        actor: "STF-LITO",
        role: sup,
        action: "BOOKING_SUBMITTED",
        at: new Date(now - 60_000),
      },
      {
        caseId: offer.id,
        actor: "STF-LITO",
        role: sup,
        action: "BOOKING_APPROVED",
        at: new Date(now),
      },
      {
        caseId: offer.id,
        actor: "STF-RINA",
        role: "APPROVER",
        action: "APPROVED",
        at: new Date(now),
      },
    ]);
    const r = await report();
    expect(typeOf(r, "BOOKING")).toMatchObject({ checked: 1, selfApproved: 1 });
    expect(r.selfApprovals).toEqual([
      expect.objectContaining({ type: "BOOKING", makerId: "STF-LITO", checkerId: "STF-LITO" }),
    ]);
    // An approval with no recommendation before it: shown with no maker, never hidden.
    expect(typeOf(r, "CASE_APPROVAL")).toMatchObject({ checked: 1, makerMissing: 1 });
    expect(r.pairs.find((p) => p.type === "CASE_APPROVAL")).toMatchObject({
      makerId: null,
      makerName: null,
      selfApproved: false,
    });
  });
});

describe("SD-3 the lists are capped after filtering, and the period is the checker's step", () => {
  it("over the cap: counts cover every pair, the pairs list stops at the cap, an older self-approval is still listed", async () => {
    const { cap } = await report();
    // An older self-approval, then cap + 1 newer clean pairs.
    await h.ds.query(
      `INSERT INTO feature_flag_change (flag_key, requested_enabled, reason, status, requested_by, decided_by, decided_at)
       VALUES ('EMAIL_INTAKE', false, 'Planted self', 'APPROVED', 'STF-LEO', 'STF-LEO', now() - interval '2 hours')`,
    );
    await h.ds.query(
      `INSERT INTO feature_flag_change (flag_key, requested_enabled, reason, status, requested_by, decided_by, decided_at)
       SELECT 'EMAIL_INTAKE', true, 'Planted', 'APPROVED', 'STF-LEO', 'STF-CELIA', now() - (g || ' seconds')::interval
         FROM generate_series(1, $1::int) g`,
      [cap + 1],
    );
    const r = await report();
    expect(typeOf(r, "FEATURE_FLAG_CHANGE")).toMatchObject({
      checked: r.cap + 2,
      selfApproved: 1,
    });
    expect(r.pairs).toHaveLength(r.cap);
    expect(r.truncated).toBe(true);
    expect(r.pairs.some((p) => p.selfApproved)).toBe(false);
    expect(r.selfApprovals).toHaveLength(1);
    expect(r.selfApprovalsTruncated).toBe(false);
  });

  it("over the cap of self-approvals: the list stops at the cap and says it was cut; the count covers them all", async () => {
    const { cap } = await report();
    await h.ds.query(
      `INSERT INTO feature_flag_change (flag_key, requested_enabled, reason, status, requested_by, decided_by, decided_at)
       SELECT 'EMAIL_INTAKE', true, 'Planted self', 'APPROVED', 'STF-LEO', 'STF-LEO', now() - (g || ' seconds')::interval
         FROM generate_series(1, $1::int) g`,
      [cap + 1],
    );
    const r = await report();
    expect(typeOf(r, "FEATURE_FLAG_CHANGE")).toMatchObject({
      checked: cap + 1,
      selfApproved: cap + 1,
    });
    expect(r.selfApprovals).toHaveLength(r.cap);
    expect(r.selfApprovalsTruncated).toBe(true);
    expect(r.selfApprovals.every((p) => p.selfApproved)).toBe(true);
  });

  it("a pair checked before the period is left out; the period rules of the other reports apply", async () => {
    await h.ds.query(
      `INSERT INTO feature_flag_change (flag_key, requested_enabled, reason, status, requested_by, decided_by, decided_at)
       VALUES ('EMAIL_INTAKE', false, 'Old', 'APPROVED', 'STF-LEO', 'STF-LEO', now() - interval '40 days')`,
    );
    expect(typeOf(await report(), "FEATURE_FLAG_CHANGE")?.checked).toBe(0);
    const wide = await report(`?from=${manilaDay(-45)}&to=${manilaDay()}`);
    expect(typeOf(wide, "FEATURE_FLAG_CHANGE")).toMatchObject({ checked: 1, selfApproved: 1 });
    await h
      .as("diane")
      .get(`/reports/segregation?from=${manilaDay()}&to=${manilaDay(-1)}`)
      .expect(400);
    await h
      .as("diane")
      .get(`/reports/segregation?from=${manilaDay(-400)}`)
      .expect(400);
    await h.as("diane").get("/reports/segregation?from=2026-02-31").expect(400);
  });
});

describe("SD-4 who may read it", () => {
  it("Compliance and the administrator read it; every other role is refused; nothing is written", async () => {
    const audits = await count(h.ds, "SELECT count(*) AS n FROM audit_event");
    await h.as("diane").get("/reports/segregation").expect(200);
    await h.as("leo").get("/reports/segregation").expect(200);
    for (const persona of ["paolo", "rina", "marco", "lito"] as const) {
      expect((await h.as(persona).get("/reports/segregation").expect(403)).body.code).toBe(
        "FORBIDDEN_ROLE",
      );
    }
    await h.anonymous().get("/reports/segregation").expect(401);
    expect(await count(h.ds, "SELECT count(*) AS n FROM audit_event")).toBe(audits);
  });
});
