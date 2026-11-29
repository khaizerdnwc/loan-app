import type { CaseDetail } from "@loan/core";
import {
  count,
  FULL_CONSENT,
  type Harness,
  setMode,
  startHarness,
  submitCase,
  twin,
} from "./support/harness";

/**
 * C-2 (PRD AIS-002, "subject to consent"): without the applicant's complete consent nothing is
 * pulled from the bureau, on any path that gathers decision features. The only bureau call
 * site is the decision's input gathering (`ProviderGateway.pullBureau`, called only from
 * `DecisionService.gatherInputs`), reached by submit and by re-decide; both refuse first. This
 * pins that by counting what a pull would leave behind: provider calls and the report cache.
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

const bureauCalls = (caseId: string) =>
  count(
    h.ds,
    "SELECT count(*) AS n FROM provider_call WHERE case_id = $1 AND service = 'CREDIT_BUREAU'",
    [caseId],
  );
const cachedReports = (applicantId: string) =>
  count(h.ds, "SELECT count(*) AS n FROM bureau_report_cache WHERE applicant_id = $1", [
    applicantId,
  ]);
const decisions = (caseId: string) =>
  count(h.ds, "SELECT count(*) AS n FROM decision_record WHERE case_id = $1", [caseId]);

const draft = async (applicantId: string, consent?: object) =>
  (
    await h
      .as("paolo")
      .post("/cases", {
        applicantId,
        amount: "60000.00",
        tenorMonths: 12,
        purpose: "Home improvement",
        submit: false,
        ...(consent ? { consent } : {}),
      })
      .expect(201)
  ).body as CaseDetail;

describe("C-2 no bureau pull without consent (PRD AIS-002)", () => {
  it.each([
    ["no consent at all", undefined],
    ["consent without the bureau check", { ...FULL_CONSENT, creditBureauCheck: false }],
    ["consent without data processing", { ...FULL_CONSENT, dataProcessing: false }],
  ])("a submit refused for %s calls no bureau and caches no report", async (_label, consent) => {
    const applicantId = await twin(h, "APL-MARIA");
    const d = await draft(applicantId, consent);
    const res = await h.as("paolo").post(`/cases/${d.id}/submit`).expect(400);
    expect(res.body.errors.map((e: { field: string }) => e.field)).toContain("consent");
    expect(await bureauCalls(d.id)).toBe(0);
    expect(await cachedReports(applicantId)).toBe(0);
    expect(await decisions(d.id)).toBe(0);
    // The control: the same draft, once consent is complete, pulls the bureau.
    await h.as("paolo").patch(`/cases/${d.id}`, { consent: FULL_CONSENT }).expect(200);
    await h.as("paolo").post(`/cases/${d.id}/submit`).expect(200);
    expect(await bureauCalls(d.id)).toBe(1);
    expect(await cachedReports(applicantId)).toBe(1);
  });

  it("a re-decide refused for missing consent pulls nothing from the bureau again", async () => {
    const applicantId = await twin(h, "APL-MARIA");
    await setMode(h, "CREDIT_BUREAU", "OUTAGE");
    const referred = await submitCase(h, { applicantId }, { sameApplicant: true });
    expect(referred.status).toBe("REVIEW");
    const callsBefore = await bureauCalls(referred.id);
    expect(await cachedReports(applicantId)).toBe(0);
    // A case without consent on record (as before consent was captured): remove only this
    // case's consent record, with the insert-only trigger off for the one statement.
    await h.ds.query("ALTER TABLE consent_record DISABLE TRIGGER consent_record_insert_only");
    try {
      await h.ds.query("DELETE FROM consent_record WHERE case_id = $1", [referred.id]);
    } finally {
      await h.ds.query("ALTER TABLE consent_record ENABLE TRIGGER consent_record_insert_only");
    }
    await setMode(h, "CREDIT_BUREAU", "OK");
    const res = await h.as("paolo").post(`/cases/${referred.id}/redecide`).expect(400);
    expect(res.body.errors.map((e: { field: string }) => e.field)).toContain("consent");
    expect(await bureauCalls(referred.id)).toBe(callsBefore);
    expect(await cachedReports(applicantId)).toBe(0);
    expect(await decisions(referred.id)).toBe(1);
  });
});
