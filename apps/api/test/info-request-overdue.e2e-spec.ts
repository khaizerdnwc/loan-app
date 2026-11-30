import type { CaseDetail, CaseList } from "@loan/core";
import { type Harness, startHarness, submitCase } from "./support/harness";

/**
 * OD-1: the case lists and the case carry the info request's due date and whether it is
 * overdue (PRD WF-007), from the case row, by `isOverdue` (the day after the due date,
 * Philippine time). The due date is set explicitly in each test.
 */
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

/** A Manila calendar date `days` from now (YYYY-MM-DD). */
const manilaDay = (days: number) =>
  new Date(Date.now() + 8 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);

const waiting = async () => {
  const c = await submitCase(h, { applicantId: "APL-JOEL", amount: "200000.00", tenorMonths: 36 });
  await h
    .as("paolo")
    .post(`/cases/${c.id}/info-request`, {
      documents: ["BANK_STATEMENTS_3M"],
      message: "Please upload your statements.",
      dueInDays: 3,
    })
    .expect(200);
  return c;
};
const setDue = (id: string, dueOn: string) =>
  h.ds.query("UPDATE loan_case SET info_request_due = $2 WHERE id = $1", [id, dueOn]);
const row = async (id: string, view: "all" | "queue" = "all") =>
  ((await h.as("paolo").get(`/cases?view=${view}`).expect(200)).body as CaseList).items.find(
    (x) => x.id === id,
  );

/**
 * Run a check against "today" in Manila, and run it again if Manila midnight passed while it
 * ran (the server reads its own clock), so a run that crosses 16:00 UTC cannot flip the result.
 */
async function onOneManilaDay(check: () => Promise<void>): Promise<void> {
  const before = manilaDay(0);
  try {
    await check();
  } catch (err) {
    if (manilaDay(0) === before) throw err;
    await check();
  }
}
const detail = async (id: string) =>
  (await h.as("paolo").get(`/cases/${id}`).expect(200)).body as CaseDetail;

describe("OD-1 an information request's due date and overdue flag", () => {
  it.each([
    ["due tomorrow", 1, false],
    ["due today (the borrower still has today)", 0, false],
    ["due yesterday", -1, true],
  ])("%s: overdue is %s, on the list row and the case alike", async (_label, days, overdue) => {
    const c = await waiting();
    await onOneManilaDay(async () => {
      const dueOn = manilaDay(days);
      await setDue(c.id, dueOn);
      const expected = { infoRequestDueOn: dueOn, infoRequestOverdue: overdue };
      expect(await row(c.id)).toMatchObject({ status: "INFO_REQUESTED", ...expected });
      // The loan officer's queue (the same rows, through the same view).
      expect(await row(c.id, "queue")).toMatchObject(expected);
      expect(await detail(c.id)).toMatchObject(expected);
    });
  });

  it("is never overdue outside INFO_REQUESTED: once every document has arrived, the case is back in review and the flag is gone", async () => {
    const c = await waiting();
    await setDue(c.id, manilaDay(-5));
    expect((await row(c.id))?.infoRequestOverdue).toBe(true);
    await h.as("paolo").post(`/cases/${c.id}/documents/BANK_STATEMENTS_3M/upload`).expect(200);
    const after = await detail(c.id);
    expect(after.status).toBe("REVIEW");
    expect(after).toMatchObject({ infoRequestDueOn: null, infoRequestOverdue: false });
    expect(await row(c.id)).toMatchObject({ infoRequestDueOn: null, infoRequestOverdue: false });
  });

  it("a case with no information request has neither", async () => {
    const c = await submitCase(h, { applicantId: "APL-MARIA" });
    expect(await row(c.id)).toMatchObject({ infoRequestDueOn: null, infoRequestOverdue: false });
  });
});
