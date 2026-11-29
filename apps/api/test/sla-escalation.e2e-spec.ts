import { NotificationReadsService } from "@loan/base";
import type { CaseDetail, CaseSlaView, StaffNotificationList } from "@loan/core";
import {
  count,
  type Harness,
  type Persona,
  readyForChecker,
  signOffer,
  startHarness,
  submitCase,
} from "./support/harness";

/**
 * ESC-2 (PRD WF-003): a case twice past its stage's SLA, in business time, escalates one level
 * up, once per stage visit, written by the sweep with the same dedup index as breach alerts; no
 * reassignment and no change to the case. "Now" is passed explicitly, at the clock's own
 * escalateAt and a minute before it.
 */
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

const reads = () => h.app.get(NotificationReadsService);

/** Move a case's whole history back in time, as the table's owner would have to. */
async function backdate(caseId: string, days: number): Promise<void> {
  await h.ds.query("ALTER TABLE activity_event DISABLE TRIGGER activity_event_insert_only");
  try {
    await h.ds.query(
      `UPDATE activity_event SET created_at = created_at - ($2 || ' days')::interval
        WHERE case_id = $1`,
      [caseId, String(days)],
    );
  } finally {
    await h.ds.query("ALTER TABLE activity_event ENABLE TRIGGER activity_event_insert_only");
  }
}

const recommend = (id: string) =>
  h
    .as("paolo")
    .post(`/cases/${id}/recommendation`, {
      type: "COUNTER_OFFER",
      amount: "120000.00",
      tenorMonths: 36,
      overrideReason: "OV04",
      rationale: "Thin file.",
    })
    .expect(200);
const clock = async (id: string, persona: Persona) => {
  const view = (await h.as(persona).get(`/sla/cases/${id}`).expect(200)).body as CaseSlaView;
  if (!view.sla) throw new Error("the case has a clock in this stage");
  return view.sla;
};
const escalations = (caseId: string) =>
  count(
    h.ds,
    "SELECT count(*) AS n FROM staff_notification WHERE case_id = $1 AND kind = 'SLA_ESCALATED'",
    [caseId],
  );
const alertsFor = async (persona: Persona, caseId: string) =>
  (
    (await h.as(persona).get("/notifications").expect(200)).body as StaffNotificationList
  ).items.filter((n) => n.caseId === caseId && n.kind === "SLA_ESCALATED");
const caseRow = async (id: string) =>
  (
    (await h.ds.query("SELECT status, owner_id, updated_at, version FROM loan_case WHERE id = $1", [
      id,
    ])) as unknown[]
  )[0];

/** Run the escalation step a minute before the clock's escalateAt, then at it, then again. */
async function aroundThreshold(caseId: string, escalateAt: string): Promise<number[]> {
  const at = new Date(escalateAt);
  await reads().alertEscalations(new Date(at.getTime() - 60_000));
  const before = await escalations(caseId);
  await reads().alertEscalations(at);
  const after = await escalations(caseId);
  await reads().alertEscalations(new Date(at.getTime() + 3_600_000));
  return [before, after, await escalations(caseId)];
}

describe("ESC-2 escalation at twice the stage SLA (PRD WF-003)", () => {
  it("review: the whole loan officer team is alerted once, at the threshold and not a minute before; the case does not change", async () => {
    const c = await submitCase(h, {
      applicantId: "APL-JOEL",
      amount: "200000.00",
      tenorMonths: 36,
    });
    await h.as("paolo").post(`/cases/${c.id}/pick`).expect(200);
    const sla = await clock(c.id, "paolo");
    expect(sla.escalated).toBe(false);
    const before = await caseRow(c.id);
    expect(await aroundThreshold(c.id, sla.escalateAt)).toEqual([0, 1, 1]);
    // To the team: another loan officer sees it too, as a role alert.
    const [forJoy] = await alertsFor("joy", c.id);
    expect(forJoy).toMatchObject({
      title: `${c.reference} is escalated: twice its SLA (In review)`,
      forRole: "LOAN_OFFICER",
    });
    expect(await alertsFor("paolo", c.id)).toHaveLength(1);
    // Nothing reassigned, nothing changed on the case.
    expect(await caseRow(c.id)).toEqual(before);
  });

  it("approval: the head of credit (the top approval level) is alerted, by name; other approvers are not", async () => {
    const c = await submitCase(h, {
      applicantId: "APL-JOEL",
      amount: "200000.00",
      tenorMonths: 36,
    });
    const recommended = (
      await h
        .as("paolo")
        .post(`/cases/${c.id}/recommendation`, {
          type: "COUNTER_OFFER",
          amount: "120000.00",
          tenorMonths: 36,
          overrideReason: "OV04",
          rationale: "Thin file.",
        })
        .expect(200)
    ).body as CaseDetail;
    expect(recommended.status).toBe("APPROVAL");
    const sla = await clock(c.id, "rina");
    expect(await aroundThreshold(c.id, sla.escalateAt)).toEqual([0, 1, 1]);
    const [forTeo] = await alertsFor("teo", c.id);
    expect(forTeo).toMatchObject({
      forRole: null,
      title: `${c.reference} is escalated: twice its SLA (Awaiting approval)`,
    });
    expect(await alertsFor("rina", c.id)).toEqual([]);
    expect(await alertsFor("ben", c.id)).toEqual([]);
  });

  it("booking: loan operations supervisors are alerted", async () => {
    const offer = await submitCase(h, {
      applicantId: "APL-MARIA",
      amount: "60000.00",
      tenorMonths: 12,
    });
    await signOffer(h, offer.id);
    const sla = await clock(offer.id, "marco");
    expect(sla.status).toBe("BOOKING");
    expect(await aroundThreshold(offer.id, sla.escalateAt)).toEqual([0, 1, 1]);
    expect(await alertsFor("ella", offer.id)).toEqual([
      expect.objectContaining({
        forRole: "LOAN_OPERATIONS_SUPERVISOR",
        title: `${offer.reference} is escalated: twice its SLA (Ready to book)`,
      }),
    ]);
    // Not the maker's role: the breach alert went there already.
    expect(await alertsFor("marco", offer.id)).toEqual([]);
  });

  it("waiting for the checker: loan operations supervisors are alerted for that stage too", async () => {
    const offer = await submitCase(h, {
      applicantId: "APL-MARIA",
      amount: "60000.00",
      tenorMonths: 12,
    });
    await readyForChecker(h, offer.id);
    const sla = await clock(offer.id, "ella");
    expect(sla.status).toBe("PENDING_CHECKER");
    expect(await aroundThreshold(offer.id, sla.escalateAt)).toEqual([0, 1, 1]);
    const [alert] = await alertsFor("lito", offer.id);
    expect(alert).toMatchObject({ forRole: "LOAN_OPERATIONS_SUPERVISOR" });
    expect(alert?.title).toBe(`${offer.reference} is escalated: twice its SLA (Awaiting checker)`);
  });

  it("once per stage visit: a case sent back to review escalates again in its new visit", async () => {
    const c = await submitCase(h, {
      applicantId: "APL-JOEL",
      amount: "200000.00",
      tenorMonths: 36,
    });
    const first = await clock(c.id, "paolo");
    await reads().alertEscalations(new Date(first.escalateAt));
    expect(await escalations(c.id)).toBe(1);
    await recommend(c.id);
    await h.as("rina").post(`/cases/${c.id}/return`).expect(200);
    const second = await clock(c.id, "paolo");
    expect(second.status).toBe("REVIEW");
    expect(second.enteredAt).not.toBe(first.enteredAt);
    await reads().alertEscalations(new Date(second.escalateAt));
    await reads().alertEscalations(new Date(second.escalateAt));
    // The approval visit had not escalated: one for each review visit.
    expect(await escalations(c.id)).toBe(2);
  });

  it("the clock over HTTP: not escalated at first; escalated once twice the SLA has run (history moved back ten days)", async () => {
    const c = await submitCase(h, {
      applicantId: "APL-JOEL",
      amount: "200000.00",
      tenorMonths: 36,
    });
    const fresh = await clock(c.id, "paolo");
    expect(new Date(fresh.escalateAt).getTime()).toBeGreaterThan(new Date(fresh.dueAt).getTime());
    expect(fresh.escalated).toBe(false);
    await backdate(c.id, 10);
    const late = await clock(c.id, "paolo");
    expect(late).toMatchObject({ state: "BREACHED", escalated: true });
    // The same in the queue's clocks.
    const queue = (await h.as("paolo").get("/sla/cases?view=all").expect(200)).body as {
      caseId: string;
      escalated: boolean;
    }[];
    expect(queue.find((x) => x.caseId === c.id)?.escalated).toBe(true);
  });
});
