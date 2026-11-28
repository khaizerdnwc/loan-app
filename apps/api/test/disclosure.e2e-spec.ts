import { CORE_BANKING, type CoreBanking, E_SIGNATURE, type ESignature } from "@loan/contracts";
import {
  type ActivityView,
  type DataAccessExport,
  type DisclosureStatementView,
  effectiveAnnualRate,
  Money,
} from "@loan/core";
import {
  count,
  type Harness,
  setMode,
  signBody,
  startHarness,
  submitCase,
} from "./support/harness";

/** The disclosure statement before signing (PRD CMP-002, Truth in Lending). */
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

const offer = async () => {
  const c = await submitCase(h, { applicantId: "APL-MARIA", amount: "60000.00", tenorMonths: 12 });
  expect(c.status).toBe("OFFER");
  return c;
};
const shown = async (id: string, persona: "marco" | "paolo" | "rina" | "diane" = "marco") =>
  (await h.as(persona).get(`/cases/${id}/disclosure`).expect(200)).body as DisclosureStatementView;
const statements = (id: string) =>
  count(h.ds, "SELECT count(*) AS n FROM disclosure_statement WHERE case_id = $1", [id]);
const signedEvents = (id: string) =>
  count(h.ds, "SELECT count(*) AS n FROM activity_event WHERE case_id = $1 AND action = 'SIGNED'", [
    id,
  ]);
const statusOf = async (id: string) =>
  (
    (await h.ds.query("SELECT status FROM loan_case WHERE id = $1", [id])) as { status: string }[]
  )[0]?.status;

describe("the disclosure statement (PRD CMP-002)", () => {
  it("DS-1 an offer's statement is generated from the approved terms and core's quote: cost, rates, instalments, no fees", async () => {
    const c = await offer();
    const d = await shown(c.id);
    const s = d.content;
    expect(s).toMatchObject({
      caseReference: c.reference,
      borrowerName: "Maria Santos",
      product: "Personal loan",
      amountFinanced: "60000.00",
      instalments: 12,
      fees: "No fees are charged on this loan.",
      quoteMode: "SIMULATED",
      firstPayment:
        "The first instalment falls due one month after the loan is booked, then monthly on the same day.",
      schedule: "Core banking issues the dated repayment schedule when the loan is booked.",
    });
    // The basis in the borrower's words; the legal caveat stays out of their statement.
    expect(s.effectiveRateBasis).toBe(
      "The yearly rate that makes your monthly instalments repay the amount financed, worked out monthly and multiplied by 12.",
    );
    expect(JSON.stringify(s)).not.toMatch(/legal review|BSP/);
    // The monthly add-on rate is the offer's approved rate.
    expect(s.monthlyRate).toBe(c.approved?.monthlyRate);
    expect(s.monthlyRate).toMatch(/^0\.\d{4}$/);
    // The figures add up, and the effective rate is the one the instalments imply.
    expect(Money.of(s.amountFinanced).plus(Money.of(s.financeCharge)).toString()).toBe(
      s.totalPayable,
    );
    expect(
      Money.of(s.regularInstalment)
        .times(s.instalments - 1)
        .plus(Money.of(s.finalInstalment))
        .toString(),
    ).toBe(s.totalPayable);
    expect(s.effectiveAnnualRate).toMatch(/^\d+\.\d{2}$/);
    expect(s.effectiveAnnualRate).toBe(
      effectiveAnnualRate(
        Money.of(s.amountFinanced),
        Money.of(s.regularInstalment),
        Money.of(s.finalInstalment),
        s.instalments,
      ),
    );
    expect(d.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(d.acknowledged).toBeNull();
    // The same statement, the same hash, for every role that reads the case.
    expect((await shown(c.id, "paolo")).hash).toBe(d.hash);
    expect((await shown(c.id, "diane")).hash).toBe(d.hash);
    await h.as("leo").get(`/cases/${c.id}/disclosure`).expect(403);
    // An approver who did not approve this (auto-approved) offer does not see it, nor its statement.
    await h.as("ben").get(`/cases/${c.id}`).expect(404);
    await h.as("ben").get(`/cases/${c.id}/disclosure`).expect(404);
    await h.anonymous().get(`/cases/${c.id}/disclosure`).expect(401);
  });

  it("DS-1 there is no statement before the offer is approved", async () => {
    const referred = await submitCase(h, {
      applicantId: "APL-JOEL",
      amount: "200000.00",
      tenorMonths: 36,
    });
    const res = await h.as("paolo").get(`/cases/${referred.id}/disclosure`).expect(409);
    expect(res.body.detail).toBe("There is no disclosure statement before the offer is approved.");
  });

  it("DS-3 signing without the acknowledgement is 400, a stale statement is 409, and neither writes anything", async () => {
    const c = await offer();
    const before = await count(h.ds, "SELECT count(*) AS n FROM sim.signature");
    const missing = await h.as("marco").post(`/cases/${c.id}/sign`, {}).expect(400);
    expect(missing.body.code).toBe("VALIDATION_FAILED");
    const notAcknowledged = await h
      .as("marco")
      .post(`/cases/${c.id}/sign`, {
        disclosureAcknowledged: false,
        disclosureHash: (await shown(c.id)).hash,
      })
      .expect(400);
    expect(JSON.stringify(notAcknowledged.body)).toMatch(/acknowledged the disclosure statement/);
    const stale = await h
      .as("marco")
      .post(`/cases/${c.id}/sign`, { disclosureAcknowledged: true, disclosureHash: "a".repeat(64) })
      .expect(409);
    expect(stale.body.detail).toMatch(/^The disclosure statement changed since it was shown/);
    expect(await statusOf(c.id)).toBe("OFFER");
    expect(await statements(c.id)).toBe(0);
    expect(await signedEvents(c.id)).toBe(0);
    expect(await count(h.ds, "SELECT count(*) AS n FROM sim.signature")).toBe(before);
  });

  it("DS-4 with core banking down there is no statement: a readable 503, nothing signed, the case stays in Offer", async () => {
    const c = await offer();
    const body = await signBody(h, c.id);
    await setMode(h, "CORE_BANKING", "OUTAGE");
    const read = await h.as("marco").get(`/cases/${c.id}/disclosure`).expect(503);
    expect(read.body.detail).toMatch(/^Core banking could not prepare the disclosure statement/);
    const signaturesBefore = await count(h.ds, "SELECT count(*) AS n FROM sim.signature");
    const sign = await h.as("marco").post(`/cases/${c.id}/sign`, body).expect(503);
    expect(sign.body.code).toBe("PROVIDER_UNAVAILABLE");
    expect(await statusOf(c.id)).toBe("OFFER");
    expect(await statements(c.id)).toBe(0);
    expect(await signedEvents(c.id)).toBe(0);
    expect(await count(h.ds, "SELECT count(*) AS n FROM sim.signature")).toBe(signaturesBefore);
  });

  it("DS-5 signing stores the statement as acknowledged, with one SIGNED event; the signed case shows that row, never a regeneration", async () => {
    const c = await offer();
    const before = await shown(c.id);
    const res = await h
      .as("marco")
      .post(`/cases/${c.id}/sign`, { disclosureAcknowledged: true, disclosureHash: before.hash })
      .expect(200);
    expect(res.body.status).toBe("BOOKING");
    expect(await statements(c.id)).toBe(1);
    const history = (await h.as("diane").get(`/cases/${c.id}/activity`).expect(200))
      .body as ActivityView[];
    expect(history.filter((e) => e.action === "SIGNED")).toEqual([
      expect.objectContaining({
        summary: expect.stringMatching(
          /^Borrower acknowledged the disclosure statement and signed/,
        ),
      }),
    ]);
    const [row] = (await h.ds.query(
      "SELECT content_hash, acknowledged_by FROM disclosure_statement WHERE case_id = $1",
      [c.id],
    )) as { content_hash: string; acknowledged_by: string }[];
    expect(row).toEqual({ content_hash: before.hash, acknowledged_by: "STF-MARCO" });

    // Core banking down no longer matters: the statement is read, not regenerated.
    await setMode(h, "CORE_BANKING", "OUTAGE");
    // (Compliance reads it; an approver no longer sees a case in booking.)
    const after = await shown(c.id, "diane");
    expect(after.content).toEqual(before.content);
    expect(after.hash).toBe(before.hash);
    expect(after.acknowledged).toEqual({ byName: "Marco Bautista", at: expect.any(String) });

    // The data subject's access file carries the statement they acknowledged.
    await h.ds.query("TRUNCATE sim.service_mode");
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
    const kase = (JSON.parse(file) as DataAccessExport).cases[0];
    expect(kase?.disclosureStatement).toEqual({
      acknowledgedAt: expect.any(String),
      statement: before.content,
    });
  });

  it("DS-5 the stored statement is insert-only: no update, delete, truncate or second statement for the case", async () => {
    const c = await offer();
    await h
      .as("marco")
      .post(`/cases/${c.id}/sign`, await signBody(h, c.id))
      .expect(200);
    const failure = async (sql: string, params: unknown[] = []) =>
      h.ds.query(sql, params).then(
        () => "ok",
        (e: { code?: string }) => e.code ?? "error",
      );
    expect(
      await failure("UPDATE disclosure_statement SET acknowledged_by = 'X' WHERE case_id = $1", [
        c.id,
      ]),
    ).toBe("P0001");
    expect(await failure("DELETE FROM disclosure_statement WHERE case_id = $1", [c.id])).toBe(
      "P0001",
    );
    expect(await failure("TRUNCATE disclosure_statement CASCADE")).toBe("P0001");
    expect(
      await failure(
        `INSERT INTO disclosure_statement (case_id, content, content_hash, acknowledged_by, acknowledged_by_name)
         SELECT case_id, content, content_hash, acknowledged_by, acknowledged_by_name
           FROM disclosure_statement WHERE case_id = $1`,
        [c.id],
      ),
    ).toBe("23505");
    expect(await statements(c.id)).toBe(1);
  });

  /** Change the offer's approved terms behind the signing request's back, as a race would. */
  const changeTerms = (id: string) =>
    h.ds.query("UPDATE loan_case SET approved_amount = '50000.00' WHERE id = $1", [id]);

  /** A gate that holds a call until released. */
  const gate = () => {
    let open: () => void = () => {};
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    let entered: () => void = () => {};
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    return { opened, open: () => open(), inside, enter: () => entered() };
  };

  it("DS-3 terms changed while core quotes the statement: 409 before anything is signed (no signature, statement or event)", async () => {
    const c = await offer();
    const body = await signBody(h, c.id);
    const core = h.app.get<CoreBanking>(CORE_BANKING);
    const real = core.quote.bind(core);
    const g = gate();
    const spy = jest.spyOn(core, "quote").mockImplementation(async (terms) => {
      g.enter();
      await g.opened;
      return real(terms);
    });
    const signaturesBefore = await count(h.ds, "SELECT count(*) AS n FROM sim.signature");
    try {
      const pending = h.as("marco").post(`/cases/${c.id}/sign`, body);
      const done = pending.then((r) => r);
      await g.inside;
      await changeTerms(c.id);
      g.open();
      const res = await done;
      expect(res.status).toBe(409);
      expect(res.body.detail).toMatch(/^The disclosure statement changed since it was shown/);
    } finally {
      g.open();
      spy.mockRestore();
    }
    expect(await statusOf(c.id)).toBe("OFFER");
    expect(await statements(c.id)).toBe(0);
    expect(await signedEvents(c.id)).toBe(0);
    expect(await count(h.ds, "SELECT count(*) AS n FROM sim.signature")).toBe(signaturesBefore);
  });

  it("DS-3 terms changed while e-signature answers: refused under the case lock (409), no statement or event, still in Offer", async () => {
    const c = await offer();
    const body = await signBody(h, c.id);
    const esign = h.app.get<ESignature>(E_SIGNATURE);
    const real = esign.sign.bind(esign);
    const g = gate();
    const spy = jest.spyOn(esign, "sign").mockImplementation(async (req) => {
      g.enter();
      await g.opened;
      return real(req);
    });
    try {
      const done = h
        .as("marco")
        .post(`/cases/${c.id}/sign`, body)
        .then((r) => r);
      await g.inside;
      await changeTerms(c.id);
      g.open();
      const res = await done;
      expect(res.status).toBe(409);
      expect(res.body.detail).toMatch(/^The disclosure statement changed since it was shown/);
    } finally {
      g.open();
      spy.mockRestore();
    }
    expect(await statusOf(c.id)).toBe("OFFER");
    expect(await statements(c.id)).toBe(0);
    expect(await signedEvents(c.id)).toBe(0);

    // The borrower is shown the current statement and signs it: a new envelope, keyed to the
    // new statement, never the one signed for the refused statement.
    const current = await signBody(h, c.id);
    expect(current.disclosureHash).not.toBe(body.disclosureHash);
    const signed = await h.as("marco").post(`/cases/${c.id}/sign`, current).expect(200);
    expect(signed.body.status).toBe("BOOKING");
    const envelopes = (await h.ds.query(
      `SELECT idempotency_key, envelope_id FROM sim.signature
        WHERE idempotency_key LIKE $1 ORDER BY created_at`,
      [`sig-${c.id}-%`],
    )) as { idempotency_key: string; envelope_id: string }[];
    expect(envelopes.map((e) => e.idempotency_key)).toEqual([
      `sig-${c.id}-${body.disclosureHash.slice(0, 16)}`,
      `sig-${c.id}-${current.disclosureHash.slice(0, 16)}`,
    ]);
    expect(new Set(envelopes.map((e) => e.envelope_id)).size).toBe(2);
    expect(signed.body.signatureEnvelopeId).toBe(envelopes[1]?.envelope_id);
  });
});
