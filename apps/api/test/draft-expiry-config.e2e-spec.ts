import "./support/draft-expiry-12";
import { ExpiryService } from "@loan/base";
import type { ActivityView, CaseDetail, IntakeDraftView, IntakeUploadView } from "@loan/core";
import { FULL_CONSENT, type Harness, startHarness, twin } from "./support/harness";

/**
 * SR-1 (PRD INT-003): a draft is kept for the configured DRAFT_EXPIRY_DAYS (12 here), and
 * every part of the API uses that number: the case's deadline and periods, the 409 on an
 * expired draft, the sweep and its event. SR-2: a saved draft is resumed by another staff
 * member, and a draft that came in through file intake is resumed in the staff workspace.
 */
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
  delete process.env.DRAFT_EXPIRY_DAYS;
});

const draft = async (persona: "paolo" | "joy" = "paolo") =>
  (
    await h
      .as(persona)
      .post("/cases", {
        applicantId: await twin(h, "APL-MARIA"),
        amount: "60000.00",
        tenorMonths: 12,
        purpose: "Home improvement",
        submit: false,
        consent: FULL_CONSENT,
      })
      .expect(201)
  ).body as CaseDetail;
const ageDraft = (id: string, days: number) =>
  h.ds.query("UPDATE loan_case SET updated_at = now() - make_interval(days => $2) WHERE id = $1", [
    id,
    days,
  ]);
const view = async (id: string) =>
  (await h.as("paolo").get(`/cases/${id}`).expect(200)).body as CaseDetail;
const sweep = () => h.app.get(ExpiryService).expireStale(new Date());

describe("SR-1 the configured draft period (DRAFT_EXPIRY_DAYS=12)", () => {
  it("the case carries the configured periods and a deadline 12 days from its last change", async () => {
    const d = await draft();
    const v = await view(d.id);
    expect(v.expiryPeriods).toEqual({ draftDays: 12, offerDays: 5 });
    const daysLeft = (Date.parse(v.expiresAt ?? "") - Date.now()) / 86_400_000;
    expect(daysLeft).toBeGreaterThan(11.9);
    expect(daysLeft).toBeLessThan(12.1);
  });

  it("a draft unchanged for 11 days is kept; at 13 days it is refused in the configured words, then swept with them", async () => {
    const kept = await draft();
    const stale = await draft();
    await ageDraft(kept.id, 11);
    await ageDraft(stale.id, 13);

    // Not swept yet: a write is refused with the configured period in the words.
    const refused = await h
      .as("paolo")
      .patch(`/cases/${stale.id}`, { purpose: "Still here?" })
      .expect(409);
    expect(refused.body.detail).toMatch(
      /it was unchanged for 12 days\. Capture a new application\./,
    );
    expect((await view(stale.id)).allowedActions).toContainEqual(
      expect.objectContaining({
        action: "EDIT_DRAFT",
        enabled: false,
        detail: expect.stringMatching(/unchanged for 12 days/),
      }),
    );

    // Submitting it is refused the same way (the same period, the same words).
    const submit = await h.as("paolo").post(`/cases/${stale.id}/submit`).expect(409);
    expect(submit.body.detail).toMatch(/it was unchanged for 12 days\./);

    expect(await sweep()).toMatchObject({ drafts: 1 });
    expect((await view(stale.id)).status).toBe("EXPIRED");
    expect((await view(kept.id)).status).toBe("DRAFT");
    const events = (
      (await h.as("diane").get(`/cases/${stale.id}/activity`).expect(200)).body as ActivityView[]
    ).filter((e) => e.action === "EXPIRED");
    expect(events).toEqual([
      expect.objectContaining({ summary: "Draft expired: unchanged for 12 days." }),
    ]);
  });
});

describe("SR-2 resuming a saved draft", () => {
  it("another loan officer resumes a draft someone else saved, edits it and submits it", async () => {
    const d = await draft("paolo");
    const edited = (
      await h.as("joy").patch(`/cases/${d.id}`, { purpose: "Kitchen repair" }).expect(200)
    ).body as CaseDetail;
    expect(edited).toMatchObject({ status: "DRAFT", purpose: "Kitchen repair" });
    const submitted = (await h.as("joy").post(`/cases/${d.id}/submit`).expect(200))
      .body as CaseDetail;
    expect(submitted.status).toBe("OFFER");
    expect(submitted.decision).not.toBeNull();
  });

  it("a draft that came in through file intake is resumed and submitted in the staff workspace", async () => {
    const u = (await h.as("paolo").post("/intake/uploads", { source: "EMAIL_BUNDLE" }).expect(201))
      .body as IntakeUploadView;
    const intake = u.drafts[0] as IntakeDraftView;
    const confirmed = (
      await h
        .as("paolo")
        .post(`/intake/drafts/${intake.id}/confirm`, {
          amount: "100000.00",
          tenorMonths: 24,
          purpose: "Home renovation",
        })
        .expect(200)
    ).body as IntakeDraftView;
    const caseId = confirmed.case?.id as string;
    const before = await view(caseId);
    expect(before).toMatchObject({ status: "DRAFT", channel: "FILE_INTAKE" });
    // Resumed by another officer: consent recorded, then submitted.
    await h.as("joy").patch(`/cases/${caseId}`, { consent: FULL_CONSENT }).expect(200);
    const submitted = (await h.as("joy").post(`/cases/${caseId}/submit`).expect(200))
      .body as CaseDetail;
    // Grace Villamor has Joel's thin file: referred to review, like any other channel.
    expect(submitted.status).toBe("REVIEW");
    expect(submitted.decision?.outcome).toBe("REFER");
    expect(submitted.channel).toBe("FILE_INTAKE");
  });
});
