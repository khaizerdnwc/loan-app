import { randomUUID } from "node:crypto";
import {
  type CoreCustomer,
  type CounterScanReading,
  CUSTOMER_LOOKUP,
  type CustomerLookup,
  DOCUMENT_EXTRACTION,
  type DocumentExtraction,
  isProviderUnavailable,
} from "@loan/contracts";
import {
  type ApplicantView,
  COUNTER_SCAN_KIND_LABEL,
  COUNTER_SCAN_SAMPLES,
  type CoreCustomerView,
  type CounterScanKind,
  type CounterScanView,
  type FieldError,
  type IncomeChoice,
  type Money,
  type NewApplicantRequest,
  ProblemCode,
  Role,
} from "@loan/core";
import { Inject, Injectable } from "@nestjs/common";
import type { EntityManager } from "typeorm";
import { AuditService } from "../audit/audit.service";
import type { SessionUser } from "../auth/session";
import { TransactionRunner } from "../database/transaction-runner";
import { ratioAsPercent } from "../decisioning/engine/ratio";
import { ActivityService } from "./activity.service";
import { normaliseName } from "./applicant-identity";
import { WALK_IN_ID_PREFIX } from "./applicant-source";
import { CasesRepository } from "./cases.repository";
import { ageOn } from "./decision.service";
import {
  DomainError,
  forbiddenRole,
  invalidState,
  isUniqueViolation,
  notFound,
  validation,
} from "./domain-error";
import { ApplicantEntity } from "./entities/applicant.entity";
import type { CounterScanEntity } from "./entities/counter-scan.entity";
import { incomeMismatch, mismatchTolerance } from "./income";
import { businessDate, parseRequestAmount } from "./product";

/** The partial unique index that keeps one applicant per core customer. */
export const CUSTOMER_NUMBER_INDEX = "UQ_applicant_customer_number";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Staff-assisted capture of a new applicant (PRD INT-005): a walk-in new to the bank, typed in
 * by the loan officer, or an existing WhiteBank customer found in simulated core banking
 * (PRD INT-002), whose identity, deposit account and relationship are taken from core — not
 * from the request. Core being down never blocks the manual capture of a new customer.
 * One applicant per core customer is kept by a partial unique index; its violation is mapped
 * to 409 after the transaction fails (no pre-check, so the index is the one path).
 */
@Injectable()
export class ApplicantsService {
  constructor(
    private readonly tx: TransactionRunner,
    private readonly repo: CasesRepository,
    private readonly audit: AuditService,
    @Inject(CUSTOMER_LOOKUP) private readonly core: CustomerLookup,
    private readonly activity: ActivityService,
    @Inject(DOCUMENT_EXTRACTION) private readonly ocr: DocumentExtraction,
  ) {}

  /** Pre-fill: the customer as core knows them, and the applicant already on file, if any. */
  async lookup(user: SessionUser, customerNumber: string): Promise<CoreCustomerView> {
    this.officerOnly(user);
    const customer = await this.findInCore(customerNumber);
    if (!customer) throw notFound("customer in core banking");
    const onFile = await this.repo.findApplicantByCustomerNumber(customer.customerNumber);
    return {
      customerNumber: customer.customerNumber,
      fullName: customer.fullName,
      birthDate: customer.birthDate,
      governmentIdLast4: customer.governmentIdLast4,
      employer: customer.employer,
      employmentMonths: customer.employmentMonths,
      monthlyIncome: customer.monthlyIncome.toString(),
      monthlyObligations: customer.monthlyObligations.toString(),
      relationshipMonths: customer.relationshipMonths,
      depositAccount: customer.depositAccount,
      providerMode: customer.mode,
      applicantId: onFile?.id ?? null,
    };
  }

  async create(user: SessionUser, body: NewApplicantRequest): Promise<ApplicantView> {
    this.officerOnly(user);
    // Counter scans (PRD F3): read and checked first; identity comes from an ID scan and the
    // verified income from a payslip scan, never from the request.
    const scans = await this.scansFor(user, body);
    const built = await this.buildApplicant(withIdScan(body, scans.id));
    const choiceNeeded = scans.payslip
      ? applyPayslip(built, scans.payslip, body.incomeChoice)
      : false;
    let a: ApplicantEntity;
    try {
      a = await this.tx.run(async (m) => {
        // Checked again under each scan's row lock: one capture per scan.
        for (const scan of [scans.id, scans.payslip]) {
          if (!scan) continue;
          const locked = await this.repo.lockCounterScan(m, scan.id);
          if (!locked || locked.applicantId !== null) {
            throw invalidState(
              `The ${COUNTER_SCAN_KIND_LABEL[scan.kind].toLowerCase()} scan was used for another applicant meanwhile. Scan it again.`,
            );
          }
        }
        const stored = await this.insertApplicant(m, user, built, {
          idScanReference: scans.id?.reference ?? null,
          payslipScanReference: scans.payslip?.reference ?? null,
          incomeChoice: choiceNeeded ? (body.incomeChoice ?? null) : null,
        });
        for (const scan of [scans.id, scans.payslip]) {
          if (scan) await this.repo.markCounterScanUsed(m, scan.id, stored.id);
        }
        return stored;
      });
    } catch (err) {
      if (!isUniqueViolation(err, CUSTOMER_NUMBER_INDEX)) throw err;
      throw await this.alreadyOnFile(built);
    }
    return {
      id: a.id,
      fullName: a.fullName,
      birthDate: a.birthDate,
      ageYears: ageOn(a.birthDate, businessDate()),
      employer: a.employer,
      employmentMonths: a.employmentMonths,
      relationshipMonths: a.relationshipMonths,
      monthlyIncome: a.monthlyIncome.toString(),
      monthlyObligations: a.monthlyObligations.toString(),
      depositAccount: a.depositAccount,
      governmentIdMasked: `•••• •••• ${a.governmentIdLast4}`,
    };
  }

  /**
   * The applicant a capture would insert: the fields checked, and an existing customer read from
   * core (identity, account, relationship and verified income from core, never from the
   * request). Calls core, so callers run it before their transaction. Writes nothing. Also used
   * by email and file intake to capture the person on a confirmed draft.
   */
  async buildApplicant(body: NewApplicantRequest): Promise<ApplicantEntity> {
    const income = parseRequestAmount(body.monthlyIncome);
    const obligations = parseRequestAmount(body.monthlyObligations);
    const errors = fieldErrors(body, income, obligations);
    if (errors.length || !income || !obligations) {
      throw validation("Check the highlighted fields.", errors);
    }

    const a = new ApplicantEntity();
    a.id = `${WALK_IN_ID_PREFIX}${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`;
    a.employer = body.employer.trim();
    // Checked above (fieldErrors refuses a missing or negative one).
    a.employmentMonths = body.employmentMonths as number;
    a.monthlyObligations = obligations;
    a.relatedParty = false;
    if (body.customerNumber?.trim()) {
      const customer = await this.findInCore(body.customerNumber);
      if (!customer) {
        throw validation("Check the customer number.", [
          { field: "customerNumber", message: "Core banking has no customer with this number." },
        ]);
      }
      // Identity, account and relationship come from core; the officer's figure is what the
      // applicant declared, compared with the salary credits core sees (RS-PL-2 income check).
      a.customerNumber = customer.customerNumber;
      a.fullName = customer.fullName;
      a.birthDate = customer.birthDate;
      a.governmentIdLast4 = customer.governmentIdLast4;
      a.relationshipMonths = customer.relationshipMonths;
      a.depositAccount = customer.depositAccount;
      a.monthlyIncome = customer.monthlyIncome;
      a.declaredMonthlyIncome = income;
    } else {
      // New to the bank: nothing to verify against, so the declared income stands alone.
      a.customerNumber = null;
      a.fullName = body.fullName.trim();
      a.birthDate = body.birthDate;
      a.governmentIdLast4 = body.governmentIdLast4;
      a.relationshipMonths = 0;
      // New to the bank: no WhiteBank account yet, and none is taken from staff input — an
      // account is only ever core's (the pre-booking checklist relies on it).
      a.depositAccount = "";
      a.monthlyIncome = income;
      a.declaredMonthlyIncome = null;
    }

    return a;
  }

  /**
   * Store a built applicant, in the caller's transaction, and return the applicant on record.
   * One person is on record once: the identity (name as compared, birth date, ID ending) is
   * locked for the transaction and matched first.
   * - No match: inserted, with its APPLICANT_CAPTURED audit entry.
   * - One match captured by hand (no customer number) and this capture comes from core: that
   *   walk-in is upgraded in place (customer number, payout account, relationship and verified
   *   income from core; the declared income kept), with an APPLICANT_UPGRADED audit entry. Its
   *   cases stay linked, and it can now be booked (the account is core's).
   * - Any other match (one already from core, a hand capture of someone on file, or several):
   *   refused (409, naming them, so the officer uses them instead).
   * A second applicant for the same core customer also fails on the partial unique index; the
   * caller maps it with `alreadyOnFile` after its transaction has rolled back.
   */
  async insertApplicant(
    m: EntityManager,
    user: SessionUser,
    a: ApplicantEntity,
    /** References only (counter scan references, the income choice) for the audit entry. */
    references: Record<string, string | null> = {},
  ): Promise<ApplicantEntity> {
    const identity = {
      fullName: a.fullName,
      birthDate: a.birthDate,
      governmentIdLast4: a.governmentIdLast4,
    };
    await this.repo.lockApplicantIdentity(m, identity);
    const match = await this.repo.matchApplicantIdentity(identity, m);
    if (match.kind === "one" && match.applicant.customerNumber === null && a.customerNumber) {
      return this.upgradeWalkIn(m, user, match.applicant, a);
    }
    if (match.kind !== "none") {
      throw identityOnFile(match.kind === "one" ? [match.applicant] : match.applicants);
    }
    await this.repo.insertApplicant(m, a);
    await this.audit.append(m, {
      actor: user,
      action: "APPLICANT_CAPTURED",
      summary: a.customerNumber
        ? `Captured applicant ${a.id} from core customer ${a.customerNumber} (simulated lookup).`
        : `Captured applicant ${a.id}, new to the bank (walk-in).`,
      details: { applicantId: a.id, customerNumber: a.customerNumber, ...references },
    });
    return a;
  }

  /**
   * Scan a document at the counter (PRD F3, DOC-002): simulated OCR of a synthetic government
   * ID or payslip. The provider is called first; the reading is then stored with an audit entry
   * carrying its reference only. OCR unavailable: 503, nothing written, and the officer types
   * the details by hand (a capture never needs a scan).
   */
  async scan(
    user: SessionUser,
    kind: CounterScanKind,
    sampleScan: string,
  ): Promise<CounterScanView> {
    this.officerOnly(user);
    if (!COUNTER_SCAN_SAMPLES.some((x) => x.key === sampleScan && x.kind === kind)) {
      throw validation("Choose one of the synthetic documents of this kind.", [
        { field: "sampleScan", message: "Choose one of the synthetic documents of this kind." },
      ]);
    }
    let reading: CounterScanReading;
    try {
      reading = await this.ocr.readCounterScan({ idempotencyKey: randomUUID(), kind, sampleScan });
    } catch (err) {
      if (!isProviderUnavailable(err)) throw err;
      throw new DomainError(
        503,
        ProblemCode.ProviderUnavailable,
        "OCR is not answering. Nothing was recorded: type the details by hand, or scan again.",
      );
    }
    // The audit entry names the reading by its reference only (never what was read).
    const reference = reading.reference;
    const row = {
      reference: reading.reference,
      kind: reading.kind,
      fullName: reading.fullName,
      birthDate: reading.birthDate,
      governmentIdLast4: reading.governmentIdLast4,
      employer: reading.employer,
      monthlyIncome: reading.monthlyIncome,
      providerMode: reading.mode,
      scannedBy: user.id,
      applicantId: null,
    };
    const scan = await this.tx.run(async (m) => {
      const stored = await this.repo.insertCounterScan(m, row);
      await this.audit.append(m, {
        actor: user,
        action: "COUNTER_SCAN_READ",
        summary: `Read a ${COUNTER_SCAN_KIND_LABEL[kind].toLowerCase()} scanned at the counter (simulated OCR, ${reference}).`,
        details: { scanId: stored.id, reference, kind },
      });
      return stored;
    });
    return {
      id: scan.id,
      reference: scan.reference,
      kind: scan.kind,
      fullName: scan.fullName,
      birthDate: scan.birthDate,
      governmentIdLast4: scan.governmentIdLast4,
      employer: scan.employer,
      monthlyIncome: scan.monthlyIncome?.toString() ?? null,
      providerMode: scan.providerMode,
    };
  }

  /**
   * The counter scans a capture names, checked before anything else: each scanned by this
   * officer, of the right kind, not yet used, and only for a customer new to the bank (a core
   * customer's identity and income come from core).
   */
  private async scansFor(
    user: SessionUser,
    body: NewApplicantRequest,
  ): Promise<{ id: CounterScanEntity | null; payslip: CounterScanEntity | null }> {
    if (!body.idScanId && !body.payslipScanId) return { id: null, payslip: null };
    if (body.customerNumber?.trim()) {
      throw validation("A core customer's details come from core banking.", [
        {
          field: body.idScanId ? "idScanId" : "payslipScanId",
          message:
            "Scans are for a customer new to the bank: an existing customer's identity and income come from core banking.",
        },
      ]);
    }
    const get = async (
      scanId: string | undefined,
      kind: CounterScanKind,
      field: "idScanId" | "payslipScanId",
    ): Promise<CounterScanEntity | null> => {
      if (!scanId) return null;
      const scan = await this.repo.findCounterScan(scanId);
      if (!scan || scan.kind !== kind || scan.scannedBy !== user.id || scan.applicantId !== null) {
        throw validation(
          `The ${COUNTER_SCAN_KIND_LABEL[kind].toLowerCase()} scan cannot be used.`,
          [
            {
              field,
              message: `This ${COUNTER_SCAN_KIND_LABEL[kind].toLowerCase()} scan is not available (another officer's, already used, or not a ${COUNTER_SCAN_KIND_LABEL[kind].toLowerCase()}). Scan it again.`,
            },
          ],
        );
      }
      return scan;
    };
    const id = await get(body.idScanId, "GOVERNMENT_ID", "idScanId");
    const payslip = await get(body.payslipScanId, "PAYSLIP", "payslipScanId");
    if (payslip && !payslip.monthlyIncome) {
      throw validation("The payslip scan has no income.", [
        {
          field: "payslipScanId",
          message: "OCR found no income on the payslip: type the income by hand.",
        },
      ]);
    }
    // A verified figure only from the applicant's own document: the payslip's employee must be
    // the applicant (the ID scan's name, else the typed one), compared as names are everywhere.
    const applicantName = id?.fullName ?? body.fullName ?? "";
    if (
      payslip &&
      (!payslip.fullName || normaliseName(payslip.fullName) !== normaliseName(applicantName))
    ) {
      throw validation("The payslip is not the applicant's.", [
        {
          field: "payslipScanId",
          message:
            "The payslip's employee name does not match the applicant's name: scan the applicant's own payslip, or type the income by hand.",
        },
      ]);
    }
    return { id, payslip };
  }

  /**
   * A hand-captured walk-in now found in core: the same row takes core's customer number, payout
   * account, relationship and verified income, and the declared income is what the applicant
   * declares now (the current declaration, which RS-PL-2 compares with core's). Under the
   * identity lock, in the caller's transaction. Each open case of the applicant gets an
   * APPLICANT_LINKED_TO_CORE event (case history and audit chain); the entries carry ids and
   * references only, no account number or income.
   */
  private async upgradeWalkIn(
    m: EntityManager,
    user: SessionUser,
    walkIn: ApplicantEntity,
    fromCore: ApplicantEntity,
  ): Promise<ApplicantEntity> {
    const before = {
      customerNumber: walkIn.customerNumber,
      hadPayoutAccount: walkIn.depositAccount !== "",
    };
    walkIn.declaredMonthlyIncome = fromCore.declaredMonthlyIncome;
    walkIn.customerNumber = fromCore.customerNumber;
    walkIn.depositAccount = fromCore.depositAccount;
    walkIn.relationshipMonths = fromCore.relationshipMonths;
    walkIn.monthlyIncome = fromCore.monthlyIncome;
    await this.repo.updateApplicant(m, walkIn);
    await this.audit.append(m, {
      actor: user,
      action: "APPLICANT_UPGRADED",
      summary: `Linked walk-in applicant ${walkIn.id} to core customer ${walkIn.customerNumber} (simulated lookup).`,
      details: {
        applicantId: walkIn.id,
        before,
        after: { customerNumber: walkIn.customerNumber, hadPayoutAccount: true },
      },
    });
    for (const c of await this.repo.openCasesOfApplicant(walkIn.id, m)) {
      await this.activity.record(m, {
        caseId: c.id,
        actor: user,
        action: "APPLICANT_LINKED_TO_CORE",
        summary: `The applicant was linked to core customer ${walkIn.customerNumber}: customer number, payout account and verified income now come from core (simulated).`,
        details: {
          applicantId: walkIn.id,
          customerNumber: walkIn.customerNumber,
          before: { hadPayoutAccount: before.hadPayoutAccount },
          after: { hadPayoutAccount: true },
        },
      });
    }
    return walkIn;
  }

  /** The 409 for a core customer already on file (read outside the failed transaction). */
  async alreadyOnFile(a: ApplicantEntity): Promise<DomainError> {
    const existing = a.customerNumber
      ? await this.repo.findApplicantByCustomerNumber(a.customerNumber)
      : null;
    return new DomainError(
      409,
      ProblemCode.DuplicateApplication,
      `This customer is already on file as applicant ${existing?.id ?? "(another applicant)"}. Choose them from the list instead.`,
    );
  }

  private async findInCore(customerNumber: string): Promise<CoreCustomer | null> {
    try {
      return await this.core.find(customerNumber.trim().toUpperCase());
    } catch (err) {
      if (!isProviderUnavailable(err)) throw err;
      throw new DomainError(
        503,
        ProblemCode.ProviderUnavailable,
        "Core banking's customer file is not answering. Capture the applicant by hand as a new customer, or try again.",
      );
    }
  }

  private officerOnly(user: SessionUser): void {
    if (user.role !== Role.LoanOfficer) {
      throw forbiddenRole("Only a loan officer captures applicants.");
    }
  }
}

/** The request with its identity taken from the ID scan (what it read, not the typed fields). */
function withIdScan(
  body: NewApplicantRequest,
  scan: CounterScanEntity | null,
): NewApplicantRequest {
  if (!scan) return body;
  // What OCR read wins; a part it could not read is the officer's typed value.
  return {
    ...body,
    fullName: scan.fullName ?? body.fullName,
    birthDate: scan.birthDate ?? body.birthDate,
    governmentIdLast4: scan.governmentIdLast4 ?? body.governmentIdLast4,
  };
}

/**
 * The verified income from a scanned payslip, decided on the server (PRD F3, DOC-002). The
 * typed income is what the applicant declares. Within the rule set's tolerance both are kept
 * (RS-PL-2 passes). Beyond it the officer must choose, as on the prototype: use the payslip's
 * figure (the declaration is corrected; nothing kept apart), or keep the declared one beside it,
 * so RS-PL-2 refers the application for review (R15). The payslip's employer replaces the typed
 * one. Returns whether the choice was needed (it is audited only then).
 */
function applyPayslip(
  a: ApplicantEntity,
  payslip: CounterScanEntity,
  choice: IncomeChoice | undefined,
): boolean {
  const read = payslip.monthlyIncome as Money;
  const declared = a.monthlyIncome;
  const tolerance = mismatchTolerance();
  a.monthlyIncome = read;
  // The employer on the payslip is the one the verified income comes from.
  if (payslip.employer) a.employer = payslip.employer;
  if (!incomeMismatch(declared, read, tolerance)) {
    a.declaredMonthlyIncome = declared;
    return false;
  }
  if (!choice) {
    const gap = declared.greaterThan(read) ? declared.minus(read) : read.minus(declared);
    const direction = declared.greaterThan(read) ? "above" : "below";
    const percent = read.isZero() ? "" : ` (${ratioAsPercent(gap.ratioTo(read))} ${direction})`;
    throw validation("The declared income differs from the payslip.", [
      {
        field: "incomeChoice",
        message: `The declared ₱${declared.toString()} differs from the payslip's ₱${read.toString()}${percent}, more than ${ratioAsPercent(tolerance)}: use the payslip figure, or keep the declared one and flag it for review.`,
      },
    ]);
  }
  a.declaredMonthlyIncome = choice === "KEEP_DECLARED" ? declared : null;
  return true;
}

/** The 409 for a person already on record, naming them so the officer uses them instead. */
function identityOnFile(onFile: ApplicantEntity[]): DomainError {
  const named = onFile.map((x) => `${x.id} (${x.fullName})`).join(", ");
  return new DomainError(
    409,
    ProblemCode.DuplicateApplication,
    onFile.length === 1
      ? `This customer is already on file as applicant ${named}. Choose them from the list instead.`
      : `Several customers on record already have this name, birth date and ID: ${named}. Choose the right one from the list instead.`,
  );
}

function fieldErrors(
  body: NewApplicantRequest,
  income: Money | null,
  obligations: Money | null,
): FieldError[] {
  const errors: FieldError[] = [];
  const fromCore = Boolean(body.customerNumber?.trim());
  if (!fromCore) {
    const name = body.fullName?.trim() ?? "";
    if (name.length < 2 || name.length > 120) {
      errors.push({ field: "fullName", message: "Enter the applicant's full name." });
    }
    if (!ISO_DATE.test(body.birthDate ?? "") || Number.isNaN(Date.parse(body.birthDate))) {
      errors.push({ field: "birthDate", message: "Enter the birth date as YYYY-MM-DD." });
    } else if (body.birthDate >= businessDate()) {
      errors.push({ field: "birthDate", message: "The birth date must be in the past." });
    }
    if (!/^\d{4}$/.test(body.governmentIdLast4 ?? "")) {
      errors.push({
        field: "governmentIdLast4",
        message: "Enter the last 4 digits of the government ID.",
      });
    }
  }
  if (!body.employer?.trim()) errors.push({ field: "employer", message: "Enter the employer." });
  if (!Number.isInteger(body.employmentMonths) || (body.employmentMonths as number) < 0) {
    errors.push({
      field: "employmentMonths",
      message: "Enter the months with the employer as a whole number, 0 to 600.",
    });
  }
  if (!income || income.isNegative()) {
    errors.push({ field: "monthlyIncome", message: "Enter the monthly income in pesos." });
  }
  if (!obligations || obligations.isNegative()) {
    errors.push({
      field: "monthlyObligations",
      message: "Enter the monthly obligations in pesos.",
    });
  }
  return errors;
}
