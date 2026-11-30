import { NotificationReadsService } from "@loan/base";
import type {
  CaseDetail,
  CaseList,
  CaseSlaView,
  CreditMemoView,
  RelatedPartyReport,
  StaffNotificationList,
} from "@loan/core";
import { FULL_CONSENT, type Harness, startHarness, submitCase } from "./support/harness";

/**
 * DEMO-1: the lane B steps of the demo-day runbook (docs/DEPLOY.md, "Demo-day runbook"), replayed
 * through the API on the seeded personas exactly as the presenter does them, so a change that
 * breaks a demo step fails the gate. Time-based steps (escalation, overdue) take an explicit
 * instant or due date, as the runbook says they are shown. Reads of the shared audit log are
 * limited to entries after this file's watermark; activity and alerts are read by this file's
 * own cases.
 */
let h: Harness;
let auditWatermark = "0";
beforeAll(async () => {
  h = await startHarness();
  auditWatermark =
    (
      (await h.ds.query("SELECT COALESCE(max(seq), 0)::text AS seq FROM audit_event")) as {
        seq: string;
      }[]
    )[0]?.seq ?? "0";
});
afterAll(async () => {
  await h.close();
});

const detail = async (id: string, persona: "paolo" | "rina" | "teo" = "paolo") =>
  (await h.as(persona).get(`/cases/${id}`).expect(200)).body as CaseDetail;

describe("DEMO-1 the lane B demo path on the seeded personas", () => {
  let imelda: CaseDetail;

  it("1. Imelda Quiambao (thin file) is referred; the decision summary shows the bureau facts from the decision's snapshot", async () => {
    imelda = await submitCase(
      h,
      { applicantId: "APL-IMELDA", amount: "200000.00", tenorMonths: 36 },
      { sameApplicant: true },
    );
    expect(imelda.status).toBe("REVIEW");
    const bureau = imelda.decision?.bureau;
    expect(bureau).toMatchObject({ status: "OK", fileDepth: "THIN" });
  });

  it("2. Paolo writes the credit memo from the pre-filled draft and saves a version; the history shows it", async () => {
    const memo = (await h.as("paolo").get(`/cases/${imelda.id}/credit-memo`).expect(200))
      .body as CreditMemoView;
    expect(memo.editable).toBe(true);
    expect(memo.draft?.summary).toContain(imelda.reference);
    const saved = (
      await h
        .as("paolo")
        .post(`/cases/${imelda.id}/credit-memo`, {
          baseVersion: 0,
          sections: {
            ...memo.draft,
            strengths: "Forty months with the same employer.",
            risks: "Thin bureau file: one credit line.",
            recommendation: "Counter-offer at a lower amount.",
          },
        })
        .expect(200)
    ).body as CreditMemoView;
    expect(saved.latest?.version).toBe(1);
    const history = (await h.as("paolo").get(`/cases/${imelda.id}/activity`).expect(200)).body as {
      action: string;
      summary: string;
    }[];
    expect(history).toContainEqual(
      expect.objectContaining({
        action: "CREDIT_MEMO_SAVED",
        summary: "Saved credit memo version 1.",
      }),
    );
  });

  it("3. The case clock says when it escalates; at that time the sweep alerts the whole loan officer team", async () => {
    const sla = (
      (await h.as("paolo").get(`/sla/cases/${imelda.id}`).expect(200)).body as CaseSlaView
    ).sla;
    // The 8-business-hour review SLA; it escalates after twice that, so after it falls due.
    expect(sla).toMatchObject({ status: "REVIEW", targetMinutes: 480, escalated: false });
    expect(Date.parse(sla?.escalateAt ?? "")).toBeGreaterThan(Date.parse(sla?.dueAt ?? ""));
    // Live, the presenter points at "Escalates at <time> if still here"; the alert itself is
    // shown on a case prepared two business days ahead (the runbook says so).
    await h.app.get(NotificationReadsService).alertEscalations(new Date(sla?.escalateAt ?? 0));
    // To the whole team: every loan officer sees it, as a role alert.
    for (const persona of ["paolo", "joy"] as const) {
      const alerts = (
        (await h.as(persona).get("/notifications").expect(200)).body as StaffNotificationList
      ).items.filter((n) => n.caseId === imelda.id && n.kind === "SLA_ESCALATED");
      expect(alerts).toEqual([
        expect.objectContaining({
          title: `${imelda.reference} is escalated: twice its SLA (In review)`,
          forRole: "LOAN_OFFICER",
        }),
      ]);
    }
  });

  it("4. Paolo asks Imelda for documents; the queue shows when she must answer, and Borrower overdue from the day after", async () => {
    await h
      .as("paolo")
      .post(`/cases/${imelda.id}/info-request`, {
        documents: ["BANK_STATEMENTS_3M"],
        message: "Please upload your last three months of bank statements.",
        dueInDays: 3,
      })
      .expect(200);
    const row = async () =>
      ((await h.as("paolo").get("/cases?view=queue").expect(200)).body as CaseList).items.find(
        (c) => c.id === imelda.id,
      );
    expect(await row()).toMatchObject({ status: "INFO_REQUESTED", infoRequestOverdue: false });
    // "Due in 3 days": the Manila date three days from now (either side of a midnight crossing).
    const manilaIn3 = (ms: number) =>
      new Date(ms + 8 * 3_600_000 + 3 * 86_400_000).toISOString().slice(0, 10);
    expect([manilaIn3(Date.now() - 60_000), manilaIn3(Date.now())]).toContain(
      (await row())?.infoRequestDueOn,
    );
    // The day after the due date (set here; live, the runbook explains it with the due line).
    const yesterday = new Date(Date.now() + 8 * 3_600_000 - 86_400_000).toISOString().slice(0, 10);
    await h.ds.query("UPDATE loan_case SET info_request_due = $2 WHERE id = $1", [
      imelda.id,
      yesterday,
    ]);
    expect(await row()).toMatchObject({ infoRequestOverdue: true, infoRequestDueOn: yesterday });
  });

  it("5. Teresa Navarro (related party) is referred, Paolo recommends, only the head of credit approves; the related-party report counts it", async () => {
    const teresa = await submitCase(
      h,
      { applicantId: "APL-NAVARRO", amount: "60000.00", tenorMonths: 12 },
      { sameApplicant: true },
    );
    expect(teresa.status).toBe("REVIEW");
    expect(teresa.decision?.reasonCodes.map((r) => r.code)).toContain("R18");
    await h
      .as("paolo")
      .post(`/cases/${teresa.id}/recommendation`, { type: "APPROVE", rationale: "Staff loan." })
      .expect(200);
    // Rina (L2) is refused: related-party loans are delegated to L3 only.
    await h.as("rina").post(`/cases/${teresa.id}/approve`).expect(403);
    await h.as("teo").post(`/cases/${teresa.id}/approve`).expect(200);
    expect((await detail(teresa.id, "teo")).status).toBe("OFFER");
    const report = (await h.as("diane").get("/reports/related-party").expect(200))
      .body as RelatedPartyReport;
    expect(report).toMatchObject({ applications: 1, approvedOutsideDelegation: 0 });
    expect(report.approvals).toEqual([expect.objectContaining({ key: "L3", count: 1 })]);
  });

  it("6. A saved draft shows when it expires, from the configured draft period", async () => {
    const draft = (
      await h
        .as("paolo")
        .post("/cases", {
          applicantId: "APL-LIZA",
          amount: "150000.00",
          tenorMonths: 24,
          purpose: "Home improvement",
          submit: false,
          consent: FULL_CONSENT,
        })
        .expect(201)
    ).body as CaseDetail;
    expect(draft.status).toBe("DRAFT");
    const days = draft.expiryPeriods.draftDays;
    const left = (Date.parse(draft.expiresAt ?? "") - Date.now()) / 86_400_000;
    expect(left).toBeGreaterThan(days - 0.1);
    expect(left).toBeLessThan(days + 0.1);
  });

  it("the steps wrote exactly their own audit entries: one memo version and one approval after the watermark", async () => {
    const counts = (await h.ds.query(
      `SELECT action, count(*)::int AS n FROM audit_event
        WHERE seq > $1::bigint AND action IN ('CREDIT_MEMO_SAVED', 'APPROVED')
        GROUP BY action ORDER BY action`,
      [auditWatermark],
    )) as { action: string; n: number }[];
    expect(counts).toEqual([
      { action: "APPROVED", n: 1 },
      { action: "CREDIT_MEMO_SAVED", n: 1 },
    ]);
  });
});
