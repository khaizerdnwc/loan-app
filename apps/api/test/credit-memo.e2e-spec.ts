import { MIGRATIONS } from "@loan/base";
import type { CaseDetail, CreditMemoSections, CreditMemoView, DataAccessExport } from "@loan/core";
import type { MigrationInterface } from "typeorm";
import { count, type Harness, setMode, startHarness, submitCase } from "./support/harness";

/** The credit memo (PRD WF-008): pre-filled draft, insert-only versions, read-only after recommending. */
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

const referred = async (): Promise<CaseDetail> => {
  const c = await submitCase(h, { applicantId: "APL-JOEL", amount: "200000.00", tenorMonths: 36 });
  expect(c.status).toBe("REVIEW");
  return c;
};
const memo = (summary: string): CreditMemoSections => ({
  summary,
  strengths: "Long tenure at work.",
  risks: "Thin bureau file.",
  mitigants: "Stable income verified from payslips.",
  recommendation: "Counter-offer at a lower amount.",
});
const read = async (id: string, persona: "paolo" | "rina" | "diane" = "paolo") =>
  (await h.as(persona).get(`/cases/${id}/credit-memo`).expect(200)).body as CreditMemoView;
const versions = (id: string) =>
  count(h.ds, "SELECT count(*) AS n FROM credit_memo_version WHERE case_id = $1", [id]);
const savedEvents = (id: string) =>
  count(
    h.ds,
    "SELECT count(*) AS n FROM activity_event WHERE case_id = $1 AND action = 'CREDIT_MEMO_SAVED'",
    [id],
  );
const caseRow = async (id: string) =>
  (
    (await h.ds.query("SELECT status, updated_at, version FROM loan_case WHERE id = $1", [id])) as {
      status: string;
      updated_at: Date;
      version: number;
    }[]
  )[0];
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

describe("the credit memo (PRD WF-008)", () => {
  it("CM-1 before the first save, a loan officer gets a draft pre-filled from the case, with no screening content, and may save", async () => {
    const c = await referred();
    const view = await read(c.id);
    expect(view).toMatchObject({
      latest: null,
      versions: [],
      editable: true,
      readOnlyReason: null,
    });
    expect(view.draft?.summary).toContain(
      `${c.reference} · Personal loan: PHP 200000.00 over 36 months`,
    );
    expect(view.draft?.summary).toContain("Automated decision: REFER");
    expect(view.draft?.summary).not.toMatch(/sanction|watchlist|AML|KYC|screening/i);
    expect(view.draft).toMatchObject({
      strengths: "",
      risks: "",
      mitigants: "",
      recommendation: "",
    });
    // Reading writes nothing.
    expect(await versions(c.id)).toBe(0);
  });

  it("CM-2 each save adds the next version under the case lock, with its activity event, and leaves the case row alone", async () => {
    const c = await referred();
    const before = await caseRow(c.id);
    const first = (
      await h
        .as("paolo")
        .post(`/cases/${c.id}/credit-memo`, { baseVersion: 0, sections: memo("First pass.") })
        .expect(200)
    ).body as CreditMemoView;
    expect(first.latest).toMatchObject({ version: 1, authorName: "Paolo Tan" });
    expect(first.latest?.sections).toEqual(memo("First pass."));
    expect(first.draft).toBeNull();
    const second = (
      await h
        .as("paolo")
        .post(`/cases/${c.id}/credit-memo`, { baseVersion: 1, sections: memo("Second pass.") })
        .expect(200)
    ).body as CreditMemoView;
    expect(second.latest?.version).toBe(2);
    expect(second.versions.map((v) => v.version)).toEqual([2, 1]);
    expect(await versions(c.id)).toBe(2);
    expect(await savedEvents(c.id)).toBe(2);
    const events = (await h.ds.query(
      `SELECT summary, from_status, to_status FROM activity_event
       WHERE case_id = $1 AND action = 'CREDIT_MEMO_SAVED' ORDER BY created_at, summary`,
      [c.id],
    )) as { summary: string; from_status: string | null; to_status: string | null }[];
    expect(events).toEqual([
      { summary: "Saved credit memo version 1.", from_status: null, to_status: null },
      { summary: "Saved credit memo version 2.", from_status: null, to_status: null },
    ]);
    // The case's status, clock and version are untouched: a memo is not a case change.
    expect(await caseRow(c.id)).toEqual(before);
  });

  it("CM-3 a save on a stale version is 409 and writes nothing", async () => {
    const c = await referred();
    await h
      .as("paolo")
      .post(`/cases/${c.id}/credit-memo`, { baseVersion: 0, sections: memo("Paolo's.") })
      .expect(200);
    // Joy opened the memo before Paolo saved: her base is still 0.
    const res = await h
      .as("joy")
      .post(`/cases/${c.id}/credit-memo`, { baseVersion: 0, sections: memo("Joy's.") })
      .expect(409);
    expect(res.body).toMatchObject({ status: 409, code: "CONFLICT" });
    expect(res.body.detail).toMatch(/now version 1/);
    // A base ahead of the latest is just as stale.
    await h
      .as("paolo")
      .post(`/cases/${c.id}/credit-memo`, { baseVersion: 5, sections: memo("Ahead.") })
      .expect(409);
    expect(await versions(c.id)).toBe(1);
    expect(await savedEvents(c.id)).toBe(1);
    expect((await read(c.id)).latest?.sections.summary).toBe("Paolo's.");
  });

  it("CM-3 two saves on the same version at once: one is saved, the other is 409 naming version 1, with one row and one event", async () => {
    const c = await referred();
    const [a, b] = await Promise.all([
      h
        .as("paolo")
        .post(`/cases/${c.id}/credit-memo`, { baseVersion: 0, sections: memo("Paolo's.") }),
      h.as("joy").post(`/cases/${c.id}/credit-memo`, { baseVersion: 0, sections: memo("Joy's.") }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const refused = a.status === 409 ? a : b;
    expect(refused.body).toMatchObject({ status: 409, code: "CONFLICT" });
    expect(refused.body.detail).toMatch(/now version 1/);
    expect(await versions(c.id)).toBe(1);
    expect(await savedEvents(c.id)).toBe(1);
  });

  it("CM-1 a case referred because KYC/AML screening was down: the draft carries no screening code or wording", async () => {
    await setMode(h, "KYC_AML", "OUTAGE");
    let c: CaseDetail;
    try {
      c = await submitCase(h, { applicantId: "APL-MARIA", amount: "60000.00", tenorMonths: 12 });
    } finally {
      await setMode(h, "KYC_AML", "OK");
    }
    expect(c.status).toBe("REVIEW");
    expect(c.decision?.reasonCodes.map((r) => r.code)).toContain("R13");
    const view = await read(c.id);
    expect(view.editable).toBe(true);
    const text = JSON.stringify(view.draft);
    expect(text).not.toMatch(/\bR1[13]\b/);
    expect(text).not.toMatch(/AML|KYC|sanction|watchlist|screening|money laundering/i);
    expect(view.draft?.summary).toContain("Automated decision: REFER");
  });

  it("CM-4 a reader of a case left without a memo is told there is none: no draft for anyone who cannot save", async () => {
    const c = await referred();
    expect((await read(c.id, "diane")).draft).toBeNull();
    await recommend(c.id);
    for (const persona of ["paolo", "rina", "diane"] as const) {
      const view = await read(c.id, persona);
      expect(view).toMatchObject({ latest: null, versions: [], draft: null, editable: false });
      expect(view.readOnlyReason).toEqual(expect.any(String));
    }
  });

  it("CM-6 the migration's down() refuses while a version exists", async () => {
    const c = await referred();
    await h
      .as("paolo")
      .post(`/cases/${c.id}/credit-memo`, { baseVersion: 0, sections: memo("Kept.") })
      .expect(200);
    const migration = MIGRATIONS.map((M) => new M() as MigrationInterface).find(
      (m) => m.name === "CreditMemos1764300002005",
    ) as MigrationInterface;
    const qr = h.ds.createQueryRunner();
    await qr.connect();
    try {
      await qr.startTransaction();
      await expect(migration.down(qr)).rejects.toThrow(
        /^Cannot revert CreditMemos: \d+ saved credit memo version\(s\) would be lost/,
      );
    } finally {
      await qr.rollbackTransaction();
      await qr.release();
    }
    expect(await versions(c.id)).toBe(1);
  });

  it("CM-4 after the recommendation the memo is read-only: the approver and Compliance read it, nobody saves", async () => {
    const c = await referred();
    await h
      .as("paolo")
      .post(`/cases/${c.id}/credit-memo`, { baseVersion: 0, sections: memo("For the approver.") })
      .expect(200);
    // In review, the approver cannot see the case at all.
    await h.as("rina").get(`/cases/${c.id}/credit-memo`).expect(404);
    await recommend(c.id);
    const officer = await read(c.id);
    expect(officer.editable).toBe(false);
    expect(officer.readOnlyReason).toMatch(/read-only once the case has left review/);
    const res = await h
      .as("paolo")
      .post(`/cases/${c.id}/credit-memo`, { baseVersion: 1, sections: memo("Too late.") })
      .expect(409);
    expect(res.body.code).toBe("INVALID_STATE_TRANSITION");
    const approver = await read(c.id, "rina");
    expect(approver).toMatchObject({ editable: false, draft: null });
    expect(approver.readOnlyReason).toMatch(/Only a loan officer/);
    expect(approver.latest?.sections.summary).toBe("For the approver.");
    expect((await read(c.id, "diane")).latest?.version).toBe(1);
    expect(await versions(c.id)).toBe(1);
  });

  it("CM-5 roles: loan operations and admin cannot read it; only a loan officer saves; bodies are validated", async () => {
    const c = await referred();
    for (const persona of ["marco", "ella", "leo"] as const) {
      await h.as(persona).get(`/cases/${c.id}/credit-memo`).expect(403);
    }
    for (const persona of ["rina", "diane", "marco", "leo"] as const) {
      await h
        .as(persona)
        .post(`/cases/${c.id}/credit-memo`, { baseVersion: 0, sections: memo("No.") })
        .expect(403);
    }
    const bad = async (body: object) =>
      (await h.as("paolo").post(`/cases/${c.id}/credit-memo`, body).expect(400)).body as {
        code: string;
        errors: { field: string; message: string }[];
      };
    const tooLong = await bad({
      baseVersion: 0,
      sections: { ...memo("x"), risks: "r".repeat(4001) },
    });
    expect(tooLong.code).toBe("VALIDATION_FAILED");
    // Named by its section, in words, so the card shows it under that box.
    expect(tooLong.errors).toEqual([
      {
        field: "sections.risks",
        message: "sections.risks Keep this section to 4,000 characters.",
      },
    ]);
    await bad({ baseVersion: -1, sections: memo("x") });
    await bad({ baseVersion: 0, sections: { summary: "only one" } });
    await bad({ baseVersion: 0, sections: memo("x"), extra: true });
    await bad({ baseVersion: 0, sections: { ...memo("x"), approved: true } });
    await h.as("paolo").get("/cases/not-a-uuid/credit-memo").expect(400);
    await h.as("paolo").get("/cases/00000000-0000-4000-8000-000000000000/credit-memo").expect(404);
    expect(await versions(c.id)).toBe(0);
  });

  it("CM-6 versions are insert-only: no update, delete or truncate, and one row per case and version", async () => {
    const c = await referred();
    await h
      .as("paolo")
      .post(`/cases/${c.id}/credit-memo`, { baseVersion: 0, sections: memo("Kept.") })
      .expect(200);
    const failure = async (sql: string, params: unknown[] = []) =>
      h.ds.query(sql, params).then(
        () => "ok",
        (e: { code?: string }) => e.code ?? "error",
      );
    expect(
      await failure("UPDATE credit_memo_version SET author_name = 'X' WHERE case_id = $1", [c.id]),
    ).toBe("P0001");
    expect(await failure("DELETE FROM credit_memo_version WHERE case_id = $1", [c.id])).toBe(
      "P0001",
    );
    expect(await failure("TRUNCATE credit_memo_version CASCADE")).toBe("P0001");
    expect(
      await failure(
        `INSERT INTO credit_memo_version (case_id, version, sections, author_id, author_name)
         SELECT case_id, version, sections, author_id, author_name
           FROM credit_memo_version WHERE case_id = $1`,
        [c.id],
      ),
    ).toBe("23505");
    expect(await versions(c.id)).toBe(1);
  });

  it("CM-7 the data subject's access file withholds the memo and its event (internal assessment, pending DPO review)", async () => {
    const c = await referred();
    await h
      .as("paolo")
      .post(`/cases/${c.id}/credit-memo`, {
        baseVersion: 0,
        sections: memo("Private assessment text."),
      })
      .expect(200);
    const file = (
      await h
        .as("diane")
        .get(`/compliance/applicants/${c.applicant.id}/data-access`)
        .buffer(true)
        .parse((r, done) => {
          let text = "";
          r.on("data", (chunk: Buffer) => {
            text += chunk.toString("utf8");
          });
          r.on("end", () => done(null, text));
        })
        .expect(200)
    ).body as string;
    expect(file).not.toContain("Private assessment text.");
    expect(file).not.toContain("Long tenure at work.");
    expect(file).not.toContain("Credit memo saved");
    expect(file).not.toContain("Saved credit memo version");
    expect((JSON.parse(file) as DataAccessExport).cases).toHaveLength(1);
  });
});
