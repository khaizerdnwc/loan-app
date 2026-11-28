import { AUDIT_ACTION_LABEL, CaseStatus, Money } from "@loan/core";
import type { ApplicantEntity } from "../../src/cases/entities/applicant.entity";
import {
  BORROWER_STAGE,
  BORROWER_VISIBLE_ACTIONS,
  buildDataAccessExport,
  type Holdings,
  WITHHELD_ACTIONS,
} from "../../src/privacy/data-access-file";

const at = (iso: string) => new Date(iso);

const applicant = {
  id: "APL-RAMON-1",
  fullName: "Ramon Cruz",
  birthDate: "1988-02-14",
  governmentIdLast4: "7731",
  employer: "Pasig Trading",
  employmentMonths: 48,
  relationshipMonths: 12,
  monthlyIncome: Money.of("60000.00"),
  declaredMonthlyIncome: null,
  relatedParty: false,
  monthlyObligations: Money.of("5000.00"),
  depositAccount: "WB-SAV-0001",
  customerNumber: null,
} as unknown as ApplicantEntity;

const holdings = {
  cases: [
    {
      id: "case-1",
      reference: "APP-1001",
      productCode: "PL",
      requestedAmount: Money.of("50000.00"),
      requestedTenorMonths: 12,
      purpose: "Home improvement",
      channel: "BRANCH",
      status: "DISBURSED",
      createdAt: at("2026-11-01T01:00:00Z"),
      approvedAmount: Money.of("50000.00"),
      approvedTenorMonths: 12,
      // Staff notes the file must never carry.
      recommendationRationale: "STAFF-NOTE: officer thinks the employer looks shaky",
      declineNote: "STAFF-NOTE: decline note",
    },
  ],
  consents: [
    {
      caseId: "case-1",
      creditBureauCheck: true,
      dataProcessing: true,
      termsVersion: "2026-11",
      channel: "BRANCH",
      capturedAt: at("2026-11-01T01:00:00Z"),
    },
  ],
  decisions: [
    {
      caseId: "case-1",
      outcome: "REFER",
      reasonCodes: [
        {
          code: "R04",
          staff: "Thin bureau file, needs review",
          borrower: "We could not confirm enough credit history.",
        },
      ],
      createdAt: at("2026-11-01T01:01:00Z"),
    },
  ],
  documents: [
    {
      caseId: "case-1",
      documentType: "BANK_STATEMENTS_3M",
      status: "VERIFIED",
      requestedAt: at("2026-11-01T02:00:00Z"),
      receivedAt: at("2026-11-02T03:00:00Z"),
      fileName: "bank-statements-3-months.pdf",
      rejectionReason: null,
    },
    {
      caseId: "case-1",
      documentType: "CERTIFICATE_OF_EMPLOYMENT",
      status: "REQUESTED",
      requestedAt: at("2026-11-01T02:00:00Z"),
      receivedAt: null,
      fileName: null,
      rejectionReason: null,
    },
  ],
  uploads: [
    {
      caseId: "case-1",
      documentType: "BANK_STATEMENTS_3M",
      fileName: "bank-statements-3-months.pdf",
      pages: 6,
      receivedAt: at("2026-11-02T03:00:00Z"),
      receivedBy: "STF-PAOLO",
    },
  ],
  messages: [
    {
      caseId: "case-1",
      channel: "EMAIL",
      subject: "Your WhiteBank loan application is being reviewed",
      body: "Your application APP-1001 needs a review by our credit team.",
      status: "SENT",
      createdAt: at("2026-11-01T01:01:00Z"),
      sentAt: at("2026-11-01T01:02:00Z"),
    },
  ],
  activity: [
    {
      caseId: "case-1",
      action: "CASE_SUBMITTED",
      fromStatus: "DRAFT",
      toStatus: null,
      createdAt: at("2026-11-01T01:00:30Z"),
    },
    {
      caseId: "case-1",
      action: "DECISION_MADE",
      fromStatus: "DRAFT",
      toStatus: "REVIEW",
      createdAt: at("2026-11-01T01:01:00Z"),
    },
    {
      caseId: "case-1",
      action: "AML_ESCALATION_OPENED",
      fromStatus: null,
      toStatus: null,
      createdAt: at("2026-11-01T01:01:00Z"),
    },
    {
      caseId: "case-1",
      action: "CASE_PICKED",
      fromStatus: null,
      toStatus: null,
      createdAt: at("2026-11-01T01:05:00Z"),
    },
    {
      caseId: "case-1",
      action: "SOMETHING_NEW_AND_UNCLASSIFIED",
      fromStatus: null,
      toStatus: null,
      createdAt: at("2026-11-01T01:06:00Z"),
    },
    {
      caseId: "case-1",
      action: "BOOKING_FAILED",
      fromStatus: "PENDING_CHECKER",
      toStatus: "BOOKING_FAILED",
      createdAt: at("2026-11-02T05:00:00Z"),
    },
  ],
  loanAccounts: [
    {
      id: "acc-1",
      caseId: "case-1",
      coreAccountNumber: "LN-00000001",
      openedAt: at("2026-11-03T01:00:00Z"),
      principal: Money.of("50000.00"),
      interest: Money.of("3600.00"),
      totalRepayable: Money.of("53600.00"),
      monthlyRate: "0.0120",
      tenorMonths: 12,
    },
  ],
  schedule: [
    {
      loanAccountId: "acc-1",
      number: 2,
      dueDate: "2027-01-03",
      principal: Money.of("4166.67"),
      interest: Money.of("300.00"),
      amount: Money.of("4466.67"),
    },
    {
      loanAccountId: "acc-1",
      number: 1,
      dueDate: "2026-12-03",
      principal: Money.of("4166.67"),
      interest: Money.of("300.00"),
      amount: Money.of("4466.67"),
    },
  ],
  disbursements: [
    {
      loanAccountId: "acc-1",
      reference: "PAY-00000001",
      amount: Money.of("50000.00"),
      destinationAccount: "WB-SAV-0001",
      disbursedAt: at("2026-11-03T01:00:01Z"),
    },
  ],
  readings: [
    {
      caseId: "case-1",
      documentType: "BANK_STATEMENTS_3M",
      extractedAt: at("2026-11-02T04:00:00Z"),
      monthlyIncome: Money.of("58000.00"),
      employer: "Pasig Trading",
      salaryCredit: Money.of("58000.00"),
      monthsWithSalary: 3,
      monthsCovered: 3,
      recurringObligations: Money.of("5000.00"),
      averageDailyBalance: Money.of("21000.00"),
      returnedItems: 0,
      riskyMerchants: false,
      flags: ["STAFF_FLAG_X"],
      comparedEmployer: "STAFF-COMPARISON",
    },
  ],
  intake: [],
  scans: [
    {
      kind: "GOVERNMENT_ID",
      scannedAt: at("2026-10-31T01:00:00Z"),
      fullName: "Ramon Cruz",
      birthDate: "1988-02-14",
      governmentIdLast4: "7731",
      employer: null,
      monthlyIncome: null,
      scannedBy: "STF-PAOLO",
    },
  ],
  disclosures: [
    {
      caseId: "case-1",
      acknowledgedAt: at("2026-11-02T06:00:00Z"),
      acknowledgedBy: "STF-MARCO",
      acknowledgedByName: "Marco Bautista",
      content: {
        caseReference: "APP-1001",
        effectiveAnnualRate: "25.60",
        fees: "No fees are charged on this loan.",
      },
    },
  ],
  bureau: [
    {
      applicantId: "APL-RAMON-1",
      retrievedAt: at("2026-11-01T01:00:40Z"),
      report: {
        provider: "Credit bureau (simulated)",
        fileDepth: "THIN",
        bureauScore: 612,
        tradeLines: 1,
        utilisationPct: 20,
        delinquencies12m: 0,
        existingDefault: false,
        monthsOnFile: 6,
      },
    },
  ],
} as unknown as Holdings;

describe("a data subject's access file (CMP-004)", () => {
  const file = buildDataAccessExport(applicant, holdings, at("2026-11-28T08:00:00Z"));
  const all = JSON.stringify(file);

  it("holds the applicant's record, consents and cases, amounts as decimal strings", () => {
    expect(file.applicant).toMatchObject({
      id: "APL-RAMON-1",
      governmentIdLast4: "7731",
      monthlyIncome: "60000.00",
      declaredMonthlyIncome: null,
    });
    expect(file.consents).toEqual([
      expect.objectContaining({ caseReference: "APP-1001", termsVersion: "2026-11" }),
    ]);
    expect(file.cases[0]).toMatchObject({
      reference: "APP-1001",
      product: "Personal loan",
      requestedAmount: "50000.00",
      approvedAmount: "50000.00",
      channel: "At a WhiteBank branch",
      stage: "Loan released",
    });
    // Written for the applicant: no internal status code.
    expect(file.cases[0]).not.toHaveProperty("status");
    expect(all).not.toMatch(/"DISBURSED"|"BRANCH"|"EMAIL"|"SENT"|"VERIFIED"|"REQUESTED"/);
  });

  it("lists each document requested and received, dates as ISO text, an open one with no received date", () => {
    expect(file.cases[0]?.documents).toEqual([
      {
        document: "Bank statements, last 3 months",
        status: "Received and accepted",
        requestedAt: "2026-11-01T02:00:00.000Z",
        receivedAt: "2026-11-02T03:00:00.000Z",
        fileName: "bank-statements-3-months.pdf",
      },
      {
        document: "Certificate of employment",
        status: "Requested from you",
        requestedAt: "2026-11-01T02:00:00.000Z",
        receivedAt: null,
        fileName: null,
      },
    ]);
  });

  it("lists every upload received for a requested document, without who recorded it", () => {
    expect(file.cases[0]?.documentUploads).toEqual([
      {
        document: "Bank statements, last 3 months",
        fileName: "bank-statements-3-months.pdf",
        pages: 6,
        receivedAt: "2026-11-02T03:00:00.000Z",
      },
    ]);
  });

  it("includes what was read from the documents, without staff flags or comparisons", () => {
    expect(file.cases[0]?.documentReadings).toEqual([
      {
        document: "Bank statements, last 3 months",
        readAt: "2026-11-02T04:00:00.000Z",
        monthlyIncome: "58000.00",
        employer: "Pasig Trading",
        salaryCredit: "58000.00",
        monthsWithSalary: 3,
        monthsCovered: 3,
        recurringObligations: "5000.00",
        averageDailyBalance: "21000.00",
        returnedItems: 0,
        paymentsToGamblingOrLending: false,
      },
    ]);
    expect(all).not.toMatch(/STAFF_FLAG_X|STAFF-COMPARISON/);
  });

  it("includes the booked loan with its schedule in order and the disbursement to the account as stored", () => {
    expect(file.cases[0]?.loanAccount).toEqual({
      accountNumber: "LN-00000001",
      openedAt: "2026-11-03T01:00:00.000Z",
      principal: "50000.00",
      interest: "3600.00",
      totalRepayable: "53600.00",
      monthlyRate: "0.0120",
      tenorMonths: 12,
      schedule: [
        {
          number: 1,
          dueDate: "2026-12-03",
          principal: "4166.67",
          interest: "300.00",
          amount: "4466.67",
        },
        {
          number: 2,
          dueDate: "2027-01-03",
          principal: "4166.67",
          interest: "300.00",
          amount: "4466.67",
        },
      ],
      disbursements: [
        {
          reference: "PAY-00000001",
          amount: "50000.00",
          destinationAccount: "WB-SAV-0001",
          disbursedAt: "2026-11-03T01:00:01.000Z",
        },
      ],
    });
  });

  it("includes the disclosure statement acknowledged at signing, as shown, without who recorded it", () => {
    expect(file.cases[0]?.disclosureStatement).toEqual({
      acknowledgedAt: "2026-11-02T06:00:00.000Z",
      statement: {
        caseReference: "APP-1001",
        effectiveAnnualRate: "25.60",
        fees: "No fees are charged on this loan.",
      },
    });
    expect(all).not.toMatch(/Marco Bautista|STF-MARCO/);
  });

  it("includes the counter scans that fed the applicant's details", () => {
    expect(file.counterScans).toEqual([
      {
        document: "Government ID",
        scannedAt: "2026-10-31T01:00:00.000Z",
        fullName: "Ramon Cruz",
        birthDate: "1988-02-14",
        governmentIdLast4: "7731",
        employer: null,
        monthlyIncome: null,
      },
    ]);
  });

  it("includes the bureau's report as lending holds it, without the bureau score", () => {
    expect(file.bureauReports).toEqual([
      {
        retrievedAt: "2026-11-01T01:00:40.000Z",
        provider: "Credit bureau (simulated)",
        fileDepth: "THIN",
        tradeLines: 1,
        utilisationPct: 20,
        delinquencies12m: 0,
        existingDefault: false,
        monthsOnFile: 6,
      },
    ]);
    expect(all).not.toMatch(/bureauScore|612/);
  });

  it("gives a decision's outcome and the borrower's wording only; never a staff note, staff wording or score", () => {
    expect(file.cases[0]?.decisions).toEqual([
      {
        decidedAt: "2026-11-01T01:01:00.000Z",
        outcome: "Sent for review",
        reasons: ["We could not confirm enough credit history."],
      },
    ]);
    expect(all).not.toMatch(/STAFF-NOTE|Thin bureau file|"score"|"grade"/);
  });

  it("history holds only allow-listed events in their words: AML, internal and unknown actions are left out", () => {
    expect(file.cases[0]?.history).toEqual([
      { at: "2026-11-01T01:00:30.000Z", what: "Application submitted" },
      { at: "2026-11-01T01:01:00.000Z", what: "Application assessed" },
      { at: "2026-11-02T05:00:00.000Z", what: "Loan booking not completed yet" },
    ]);
    // A failed booking (perhaps a hold by screening) reads neutrally: no code, no "failed".
    expect(all).not.toMatch(/BOOKING_FAILED|Booking failed|fromStatus|toStatus/i);
    expect(all).not.toMatch(/AML|SOMETHING_NEW_AND_UNCLASSIFIED|CASE_PICKED/);
  });

  it("an applicant with no applications still gets their record", () => {
    const empty = buildDataAccessExport(
      applicant,
      {
        cases: [],
        consents: [],
        decisions: [],
        documents: [],
        uploads: [],
        messages: [],
        activity: [],
        loanAccounts: [],
        schedule: [],
        disbursements: [],
        readings: [],
        intake: [],
        bureau: [],
        scans: [],
        disclosures: [],
      },
      at("2026-11-28T08:00:00Z"),
    );
    expect(empty.cases).toEqual([]);
    expect(empty.applicant.id).toBe("APL-RAMON-1");
  });
});

describe("every action is classified on purpose (allow-list)", () => {
  it("every action the audit log knows is either visible to the borrower or withheld with a reason, never both", () => {
    for (const action of Object.keys(AUDIT_ACTION_LABEL)) {
      const visible = action in BORROWER_VISIBLE_ACTIONS;
      const withheld = action in WITHHELD_ACTIONS;
      expect({ action, classified: visible !== withheld }).toEqual({ action, classified: true });
    }
    for (const action of Object.keys(BORROWER_VISIBLE_ACTIONS)) {
      expect({ action, alsoWithheld: action in WITHHELD_ACTIONS }).toEqual({
        action,
        alsoWithheld: false,
      });
    }
  });

  it("no AML action is visible, and no visible wording mentions an AML review or a failure", () => {
    for (const [action, words] of Object.entries(BORROWER_VISIBLE_ACTIONS)) {
      expect(action).not.toMatch(/^AML_|^PRE_DISBURSEMENT_/);
      expect(words).not.toMatch(
        /AML|sanction|screening|watchlist|escalat|money laundering|fail|held/i,
      );
    }
  });

  it("every case status has a stage in the applicant's words, and the booking steps read as one", () => {
    for (const status of Object.values(CaseStatus)) {
      expect({ status, stage: typeof BORROWER_STAGE[status] }).toEqual({ status, stage: "string" });
      expect(BORROWER_STAGE[status]).not.toMatch(/fail|held|checker|AML|screening/i);
    }
    expect(
      new Set([
        BORROWER_STAGE.BOOKING,
        BORROWER_STAGE.PENDING_CHECKER,
        BORROWER_STAGE.BOOKING_FAILED,
      ]).size,
    ).toBe(1);
  });
});
