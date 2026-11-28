import { CasesRepository } from "@loan/base";
import type { ApplicantView, CounterScanView } from "@loan/core";
import {
  count,
  type Harness,
  resetData,
  setMode,
  startHarness,
  submitCase,
} from "./support/harness";

/**
 * OCR at the counter (WI-3, PRD F3, DOC-002): while capturing a walk-in, the loan officer scans
 * the government ID and the payslip (simulated OCR of synthetic documents). The server takes
 * identity from the ID scan and the verified income from the payslip scan, and decides what to
 * keep when the declared income differs from the payslip by more than the rule set's 15%.
 */
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});
afterEach(async () => {
  jest.restoreAllMocks();
  await h.ds.query("TRUNCATE sim.service_mode");
  await resetData(h.ds);
  await h.ds.query("DELETE FROM applicant WHERE id LIKE 'APL-W%'");
});

const scan = (kind: string, sampleScan: string, persona: "paolo" | "joy" = "paolo") =>
  h.as(persona).post("/applicants/scans", { kind, sampleScan });

async function scans(): Promise<{ id: CounterScanView; payslip: CounterScanView }> {
  const id = (await scan("GOVERNMENT_ID", "LIZA_NAVARRO_ID").expect(201)).body as CounterScanView;
  const payslip = (await scan("PAYSLIP", "LIZA_NAVARRO_PAYSLIP").expect(201))
    .body as CounterScanView;
  return { id, payslip };
}

/** Liza at the counter: she declares ₱85,000; her payslip shows ₱64,000. */
const LIZA = {
  fullName: "Typed By Hand",
  birthDate: "2000-01-01",
  governmentIdLast4: "0000",
  employer: "Meridian Logistics Inc.",
  employmentMonths: 48,
  monthlyIncome: "85000.00",
  monthlyObligations: "9000.00",
};

const state = async () => ({
  applicants: await count(h.ds, "SELECT count(*) AS n FROM applicant"),
  used: await count(h.ds, "SELECT count(*) AS n FROM counter_scan WHERE applicant_id IS NOT NULL"),
  captured: await count(
    h.ds,
    "SELECT count(*) AS n FROM audit_event WHERE action = 'APPLICANT_CAPTURED'",
  ),
});

describe("counter scans (WI-3)", () => {
  it("WI-3 an ID and a payslip are read by simulated OCR, stored for the capture, audited by reference only", async () => {
    const { id, payslip } = await scans();
    expect(id).toMatchObject({
      kind: "GOVERNMENT_ID",
      fullName: "Liza Navarro",
      birthDate: "1992-04-30",
      governmentIdLast4: "3318",
      monthlyIncome: null,
      providerMode: "SIMULATED",
    });
    expect(id.reference).toMatch(/^OCR-S-[0-9A-F]{8}$/);
    expect(payslip).toMatchObject({
      kind: "PAYSLIP",
      employer: "Meridian Logistics Inc.",
      monthlyIncome: "64000.00",
    });
    const [entry] = await h.ds.query(
      "SELECT summary, details FROM audit_event WHERE action = 'COUNTER_SCAN_READ' ORDER BY seq DESC LIMIT 1",
    );
    expect(entry.details).toMatchObject({ reference: payslip.reference, kind: "PAYSLIP" });
    expect(JSON.stringify(entry)).not.toContain("Liza");
    expect(JSON.stringify(entry)).not.toContain("64000");
  });

  it("WI-3 a synthetic document of another kind, or none, is refused (400 on sampleScan) and nothing is stored", async () => {
    const before = await count(h.ds, "SELECT count(*) AS n FROM counter_scan");
    expect((await scan("PAYSLIP", "LIZA_NAVARRO_ID").expect(400)).body.errors[0].field).toBe(
      "sampleScan",
    );
    expect((await scan("PAYSLIP", "NO_SUCH").expect(400)).body.errors[0].field).toBe("sampleScan");
    expect(await count(h.ds, "SELECT count(*) AS n FROM counter_scan")).toBe(before);
  });

  it.each(["OUTAGE", "TIMEOUT", "MALFORMED"])(
    "WI-3 with OCR in %s a scan answers 503 (type by hand), stores nothing, and a capture typed by hand still works",
    async (mode) => {
      await setMode(h, "DOCUMENT_EXTRACTION", mode);
      const before = await count(h.ds, "SELECT count(*) AS n FROM counter_scan");
      const res = await scan("GOVERNMENT_ID", "LIZA_NAVARRO_ID").expect(503);
      expect(res.body.detail).toContain("type the details by hand");
      expect(await count(h.ds, "SELECT count(*) AS n FROM counter_scan")).toBe(before);
      await h
        .as("paolo")
        .post("/applicants", { ...LIZA, fullName: "Liza Navarro", governmentIdLast4: "3318" })
        .expect(201);
    },
  );

  it("WI-3 a declared income more than 15% from the payslip's needs the officer's choice (400 on incomeChoice, naming both figures), and nothing is stored", async () => {
    const { id, payslip } = await scans();
    const before = await state();
    const res = await h
      .as("paolo")
      .post("/applicants", { ...LIZA, idScanId: id.id, payslipScanId: payslip.id })
      .expect(400);
    expect(res.body.errors[0].field).toBe("incomeChoice");
    expect(res.body.errors[0].message).toContain("₱85000.00");
    expect(res.body.errors[0].message).toContain("₱64000.00");
    expect(res.body.errors[0].message).toContain("32.8% above");
    expect(res.body.errors[0].message).toContain("more than 15.0%");
    expect(await state()).toEqual(before);
  });

  it("WI-3 use the payslip figure: identity from the ID scan (not the typed fields), verified income ₱64,000, no separate declaration; both scans used, audited by reference", async () => {
    const { id, payslip } = await scans();
    const before = await state();
    const res = await h
      .as("paolo")
      .post("/applicants", {
        ...LIZA,
        employer: "Typed Employer",
        idScanId: id.id,
        payslipScanId: payslip.id,
        incomeChoice: "USE_VERIFIED",
      })
      .expect(201);
    const a = res.body as ApplicantView;
    // The employer comes from the payslip the verified income comes from, not the typed one.
    expect(a).toMatchObject({
      fullName: "Liza Navarro",
      monthlyIncome: "64000.00",
      employer: "Meridian Logistics Inc.",
    });
    const [row] = await h.ds.query(
      `SELECT full_name, birth_date::text AS birth_date, government_id_last4, monthly_income,
              declared_monthly_income FROM applicant WHERE id = $1`,
      [a.id],
    );
    expect(row).toEqual({
      full_name: "Liza Navarro",
      birth_date: "1992-04-30",
      government_id_last4: "3318",
      monthly_income: "64000.00",
      declared_monthly_income: null,
    });
    const used = await h.ds.query(
      "SELECT kind, applicant_id FROM counter_scan WHERE id = ANY($1) ORDER BY kind",
      [[id.id, payslip.id]],
    );
    expect(used).toEqual([
      { kind: "GOVERNMENT_ID", applicant_id: a.id },
      { kind: "PAYSLIP", applicant_id: a.id },
    ]);
    const [entry] = await h.ds.query(
      "SELECT details FROM audit_event WHERE action = 'APPLICANT_CAPTURED' AND details->>'applicantId' = $1",
      [a.id],
    );
    expect(entry.details).toMatchObject({
      idScanReference: id.reference,
      payslipScanReference: payslip.reference,
      incomeChoice: "USE_VERIFIED",
    });
    expect(JSON.stringify(entry)).not.toContain("Liza");
    expect((await state()).applicants).toBe(before.applicants + 1);
  });

  it("WI-3 keep declared, flag for review: both figures kept, so the decision refers it on the income mismatch (RS-PL-2, R15)", async () => {
    const { id, payslip } = await scans();
    const a = (
      await h
        .as("paolo")
        .post("/applicants", {
          ...LIZA,
          idScanId: id.id,
          payslipScanId: payslip.id,
          incomeChoice: "KEEP_DECLARED",
        })
        .expect(201)
    ).body as ApplicantView;
    const [row] = await h.ds.query(
      "SELECT monthly_income, declared_monthly_income FROM applicant WHERE id = $1",
      [a.id],
    );
    expect(row).toEqual({ monthly_income: "64000.00", declared_monthly_income: "85000.00" });
    const c = await submitCase(
      h,
      { applicantId: a.id, amount: "60000.00", tenorMonths: 12 },
      { sameApplicant: true },
    );
    expect(c.outcome).toBe("REFER");
    expect(c.decision?.ruleResults.find((r) => r.id === "RF-INCOME")).toMatchObject({
      result: "FAIL",
    });
  });

  it("WI-3 within 15% no choice is needed: the payslip's income is verified and the declaration kept beside it", async () => {
    const id = (await scan("GOVERNMENT_ID", "PAULO_ESGUERRA_ID").expect(201)).body;
    const payslip = (await scan("PAYSLIP", "PAULO_ESGUERRA_PAYSLIP").expect(201)).body;
    const a = (
      await h
        .as("paolo")
        .post("/applicants", {
          ...LIZA,
          employer: "Northwind Retail Corp.",
          monthlyIncome: "45000.00",
          idScanId: id.id,
          payslipScanId: payslip.id,
          // Sent but not needed: no mismatch, so the audit records no choice.
          incomeChoice: "KEEP_DECLARED",
        })
        .expect(201)
    ).body as ApplicantView;
    const [entry] = await h.ds.query(
      "SELECT details FROM audit_event WHERE action = 'APPLICANT_CAPTURED' AND details->>'applicantId' = $1",
      [a.id],
    );
    expect(entry.details.incomeChoice).toBeNull();
    const [row] = await h.ds.query(
      "SELECT full_name, monthly_income, declared_monthly_income FROM applicant WHERE id = $1",
      [a.id],
    );
    expect(row).toEqual({
      full_name: "Paulo Esguerra",
      monthly_income: "42000.00",
      declared_monthly_income: "45000.00",
    });
  });

  it("WI-3 a partial ID scan: what OCR read wins (a typed different name is ignored), the part it could not read is the typed value; the scan is used", async () => {
    // A worn ID (synthetic): OCR reads the name and birth date, not the number.
    const worn = (await scan("GOVERNMENT_ID", "TEODORO_VILLAMOR_WORN_ID").expect(201))
      .body as CounterScanView;
    expect(worn).toMatchObject({
      fullName: "Teodoro Villamor",
      birthDate: "1985-06-12",
      governmentIdLast4: null,
    });
    const a = (
      await h
        .as("paolo")
        .post("/applicants", {
          ...LIZA,
          fullName: "Someone Else Typed",
          birthDate: "2000-01-01",
          governmentIdLast4: "4521",
          idScanId: worn.id,
        })
        .expect(201)
    ).body as ApplicantView;
    const [stored] = await h.ds.query(
      "SELECT full_name, birth_date::text AS birth_date, government_id_last4 FROM applicant WHERE id = $1",
      [a.id],
    );
    expect(stored).toEqual({
      full_name: "Teodoro Villamor",
      birth_date: "1985-06-12",
      government_id_last4: "4521",
    });
    const [used] = await h.ds.query("SELECT applicant_id FROM counter_scan WHERE id = $1", [
      worn.id,
    ]);
    expect(used.applicant_id).toBe(a.id);
  });

  it("WI-3 a partial ID scan whose merged identity is already on file is refused (409, naming that applicant): the lock and the match use the merged identity", async () => {
    // Teodoro captured by hand first, with the ID ending the worn scan cannot read.
    const first = (
      await h
        .as("paolo")
        .post("/applicants", {
          ...LIZA,
          fullName: "Teodoro Villamor",
          birthDate: "1985-06-12",
          governmentIdLast4: "4521",
        })
        .expect(201)
    ).body as ApplicantView;
    const worn = (await scan("GOVERNMENT_ID", "TEODORO_VILLAMOR_WORN_ID").expect(201))
      .body as CounterScanView;
    const before = await state();
    const res = await h
      .as("paolo")
      .post("/applicants", {
        ...LIZA,
        fullName: "Someone Else Typed",
        birthDate: "2000-01-01",
        governmentIdLast4: "4521",
        idScanId: worn.id,
      })
      .expect(409);
    expect(res.body.code).toBe("DUPLICATE_APPLICATION");
    expect(res.body.detail).toContain(`${first.id} (Teodoro Villamor)`);
    expect(await state()).toEqual(before);
  });

  it("WI-3 a payslip that is not the applicant's own is refused (400 on payslipScanId): nothing stored, no scan used, no audit entry", async () => {
    const paulo = (await scan("GOVERNMENT_ID", "PAULO_ESGUERRA_ID").expect(201)).body;
    const lizasPayslip = (await scan("PAYSLIP", "LIZA_NAVARRO_PAYSLIP").expect(201)).body;
    const before = await state();
    // Paulo's ID with Liza's payslip: her verified income must not become his.
    const scanned = await h
      .as("paolo")
      .post("/applicants", {
        ...LIZA,
        monthlyIncome: "64000.00",
        idScanId: paulo.id,
        payslipScanId: lizasPayslip.id,
      })
      .expect(400);
    expect(scanned.body.errors[0].field).toBe("payslipScanId");
    expect(scanned.body.errors[0].message).toContain("does not match the applicant's name");
    // Typed identity (no ID scan) with someone else's payslip.
    const typed = await h
      .as("paolo")
      .post("/applicants", {
        ...LIZA,
        fullName: "Paulo Esguerra",
        monthlyIncome: "64000.00",
        payslipScanId: lizasPayslip.id,
      })
      .expect(400);
    expect(typed.body.errors[0].field).toBe("payslipScanId");
    expect(await state()).toEqual(before);
  });

  it("WI-3 a scan feeds one capture, by its own officer, for a customer new to the bank: refused otherwise (400), nothing stored", async () => {
    const { id, payslip } = await scans();
    await h
      .as("paolo")
      .post("/applicants", {
        ...LIZA,
        idScanId: id.id,
        payslipScanId: payslip.id,
        incomeChoice: "USE_VERIFIED",
      })
      .expect(201);
    const before = await state();
    // Used already.
    const again = await h
      .as("paolo")
      .post("/applicants", { ...LIZA, fullName: "Other Person", idScanId: id.id })
      .expect(400);
    expect(again.body.errors[0].field).toBe("idScanId");
    // Another officer's scan.
    const joys = (await scan("PAYSLIP", "PAULO_ESGUERRA_PAYSLIP", "joy").expect(201)).body;
    const foreign = await h
      .as("paolo")
      .post("/applicants", { ...LIZA, fullName: "Paulo Esguerra", payslipScanId: joys.id })
      .expect(400);
    expect(foreign.body.errors[0].field).toBe("payslipScanId");
    // With a core customer number: core's details, not a scan's.
    const fresh = (await scan("PAYSLIP", "PAULO_ESGUERRA_PAYSLIP").expect(201)).body;
    const core = await h
      .as("paolo")
      .post("/applicants", { ...LIZA, customerNumber: "CIF-100245", payslipScanId: fresh.id })
      .expect(400);
    expect(core.body.errors[0].field).toBe("payslipScanId");
    // A scan of the wrong kind in the ID slot.
    const wrongKind = await h
      .as("paolo")
      .post("/applicants", { ...LIZA, idScanId: fresh.id })
      .expect(400);
    expect(wrongKind.body.errors[0].field).toBe("idScanId");
    expect(await state()).toEqual(before);
  });

  it("WI-3 a scan used meanwhile (after the check, before the lock) is refused under the scan's row lock (409) and nothing is stored", async () => {
    const { id } = await scans();
    await h
      .as("paolo")
      .post("/applicants", { ...LIZA, idScanId: id.id })
      .expect(201);
    // The race the pre-check cannot see: it reads the scan as still unused.
    const repo = h.app.get(CasesRepository);
    const real = repo.findCounterScan.bind(repo);
    jest.spyOn(repo, "findCounterScan").mockImplementationOnce(async (scanId) => {
      const s = await real(scanId);
      return s ? Object.assign(s, { applicantId: null }) : s;
    });
    const before = await state();
    const res = await h
      .as("paolo")
      .post("/applicants", { ...LIZA, fullName: "Someone Else", idScanId: id.id })
      .expect(409);
    expect(res.body.detail).toContain("used for another applicant meanwhile");
    expect(await state()).toEqual(before);
  });

  it("WI-3 only the loan officer scans (403), signed out 401, and nothing is stored", async () => {
    for (const persona of ["rina", "marco", "diane", "leo"] as const) {
      await h
        .as(persona)
        .post("/applicants/scans", { kind: "GOVERNMENT_ID", sampleScan: "LIZA_NAVARRO_ID" })
        .expect(403);
    }
    await h
      .anonymous()
      .post("/applicants/scans")
      .send({ kind: "GOVERNMENT_ID", sampleScan: "LIZA_NAVARRO_ID" })
      .expect(401);
    expect(await count(h.ds, "SELECT count(*) AS n FROM counter_scan")).toBe(0);
  });
});
