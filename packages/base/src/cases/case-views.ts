import {
  CORE_BANKING,
  type CoreBanking,
  isProviderUnavailable,
  type LoanTerms,
  type Quote,
} from "@loan/contracts";
import type {
  ActivityView,
  ApplicantView,
  BookingView,
  CaseDetail,
  CaseDocumentView,
  CaseSummary,
  DecisionRecordView,
  DeclineReason,
  DocumentVersionView,
  Grade,
  IndicativeRepaymentView,
  LoanAccountView,
  ProblemCode,
} from "@loan/core";
import { CaseStatus, isOverdue, Money } from "@loan/core";
import { Inject, Injectable, Logger } from "@nestjs/common";
import type { SessionUser } from "../auth/session";
import { StaffRepository } from "../auth/staff.repository";
import { ComplianceService } from "../compliance/compliance.service";
import {
  CURRENT_RULE_SET,
  EXTERNAL_OUTCOME,
  isRuleSetVersion,
  RULE_SETS,
  ruleSet,
} from "../decisioning/engine";
import { caseExceptions, coveringLevel } from "./approval-matrix";
import { bookingChecklist, checklistRefusal } from "./booking-checklist";
import { allowedActions, recommendationRefusal, recommendationTypes } from "./case-access";
import { CasesRepository } from "./cases.repository";
import { consentComplete } from "./consent";
import { ageOn, DecisionService } from "./decision.service";
import { documentActions, requestableTypes, requestRefusal, unreviewedRefusal } from "./documents";
import type { ActivityEventEntity } from "./entities/activity-event.entity";
import type { ApplicantEntity } from "./entities/applicant.entity";
import type { BookingRequestEntity } from "./entities/booking.entities";
import type { CaseDocumentEntity } from "./entities/case-document.entity";
import type { CaseDocumentVersionEntity } from "./entities/case-document-version.entity";
import type { DecisionRecordEntity } from "./entities/decision-record.entity";
import type { LoanCaseEntity } from "./entities/loan-case.entity";
import { ExpiryPolicy } from "./expiry-policy";
import { expiryOf, INDICATIVE_GRADE } from "./product";

/** Entities → the HTTP contract (packages/core/src/api.ts). Money always leaves as strings. */
@Injectable()
export class CaseViews {
  constructor(
    private readonly repo: CasesRepository,
    private readonly staff: StaffRepository,
    @Inject(CORE_BANKING) private readonly core: CoreBanking,
    private readonly compliance: ComplianceService,
    private readonly expiry: ExpiryPolicy,
  ) {}

  /** `now` is read once at this boundary (tests pass it); every row uses the same instant. */
  async summaries(cases: LoanCaseEntity[], now = new Date()): Promise<CaseSummary[]> {
    const outcomes = new Map<string, DecisionRecordEntity | null>();
    for (const c of cases) {
      if (c.decisionId) outcomes.set(c.id, await this.repo.findDecision(c.decisionId));
    }
    const names = await this.staff.namesById(
      cases.map((c) => c.ownerId).filter((x): x is string => Boolean(x)),
    );
    return cases.map((c) => summary(c, outcomes.get(c.id) ?? null, names, now));
  }

  async detail(user: SessionUser, c: LoanCaseEntity, now = new Date()): Promise<CaseDetail> {
    const decision = c.decisionId ? await this.repo.findDecision(c.decisionId) : null;
    const booking = await this.repo.findBooking(c.id);
    const account = await this.repo.findLoanAccount(c.id);
    const me = await this.staff.findById(user.id);
    const consent = await this.repo.latestConsent(c.id);
    const documents = await this.repo.documents(c.id);
    const [versions, reviewEvents] = documents.length
      ? await Promise.all([this.repo.documentVersions(c.id), this.repo.documentReviewEvents(c.id)])
      : [[], []];
    // Who withdrew or expired the case, when, and from which status, is its closing event
    // (written in the same transaction as the move).
    const closing =
      c.status === CaseStatus.Withdrawn || c.status === CaseStatus.Expired
        ? await this.repo.lastEvent(c.id, c.status)
        : null;
    const withdrawn = c.status === CaseStatus.Withdrawn ? closing : null;
    const names = await this.staff.namesById(
      [
        c.recommendedBy,
        c.approvedBy,
        booking?.makerId,
        consent?.capturedBy,
        c.infoRequestedBy,
        c.ownerId,
        ...documents.map((d) => d.reviewedBy),
        ...versions.map((v) => v.receivedBy),
      ].filter((x): x is string => Boolean(x)),
    );

    let regularInstalment: string | null = null;
    if (c.approvedAmount && c.approvedTenorMonths && c.approvedMonthlyRate) {
      // Core banking quotes the instalment; when it cannot answer the case still shows (null).
      const q = await this.quoteOrNull({
        principal: c.approvedAmount,
        monthlyRate: c.approvedMonthlyRate,
        tenorMonths: c.approvedTenorMonths,
      });
      regularInstalment = q?.regularInstalment.toString() ?? null;
    }
    const checklist = bookingChecklist(c, decision, new Date());
    const outage = DecisionService.decidedDuringOutage(decision);
    const exceptions = caseExceptions(c, decision);
    const levels = c.status === CaseStatus.Approval ? await this.staff.approvalLevels() : [];
    const route = c.status === CaseStatus.Approval ? coveringLevel(levels, c, exceptions) : null;
    const actions = allowedActions(
      user,
      c,
      me,
      booking,
      outage,
      consentComplete(consent),
      checklistRefusal(checklist),
      booking ? await this.compliance.bookingHold(c.id) : null,
      {
        request: requestRefusal(documents),
        recommend: unreviewedRefusal(documents),
        requestable: requestableTypes(documents),
      },
      { exceptions, levels },
      this.expiry.periods,
    );

    return {
      ...summary(c, decision, names, now),
      applicant: applicantView(c.applicant, today()),
      purpose: c.purpose,
      createdBy: c.createdBy,
      decision: decision ? decisionView(decision) : null,
      recommendation:
        c.recommendation && c.recommendedBy
          ? {
              by: c.recommendedBy,
              byName: names.get(c.recommendedBy) ?? c.recommendedBy,
              type: c.recommendation,
              amount: c.recommendedAmount?.toString() ?? null,
              tenorMonths: c.recommendedTenorMonths,
              isOverride: c.isOverride,
              overrideReason: c.overrideReason,
              rationale: c.recommendationRationale,
            }
          : null,
      approved:
        c.approvedAmount && c.approvedTenorMonths && c.approvedMonthlyRate
          ? {
              by: c.approvedBy,
              amount: c.approvedAmount.toString(),
              tenorMonths: c.approvedTenorMonths,
              monthlyRate: c.approvedMonthlyRate,
              regularInstalment,
            }
          : null,
      decline:
        c.declineReason && c.approvedBy
          ? {
              by: c.approvedBy,
              byName: names.get(c.approvedBy) ?? c.approvedBy,
              reasonCode: c.declineReason as DeclineReason,
              note: c.declineNote,
            }
          : null,
      withdrawal:
        c.withdrawReason && withdrawn
          ? {
              reasonCode: c.withdrawReason,
              note: c.withdrawNote,
              by: withdrawn.actorId,
              byName: withdrawn.actorName,
              at: withdrawn.createdAt.toISOString(),
            }
          : null,
      closedFrom: closing?.fromStatus ?? null,
      expiresAt: expiryOf(c, this.expiry.periods)?.toISOString() ?? null,
      expiryPeriods: this.expiry.periods,
      signatureEnvelopeId: c.signatureEnvelopeId,
      consent: consent
        ? {
            creditBureauCheck: consent.creditBureauCheck,
            dataProcessing: consent.dataProcessing,
            termsVersion: consent.termsVersion,
            channel: consent.channel,
            capturedBy: consent.capturedBy,
            capturedByName: names.get(consent.capturedBy) ?? consent.capturedBy,
            capturedAt: consent.capturedAt.toISOString(),
            complete: consentComplete(consent),
          }
        : null,
      booking: booking ? bookingView(booking, names.get(booking.makerId) ?? booking.makerId) : null,
      loanAccountId: account?.id ?? null,
      bookingChecklist: checklist,
      indicativeRepayment: decision
        ? null
        : await this.indicativeRepayment(c.requestedAmount, c.requestedTenorMonths),
      infoRequest:
        c.infoRequestDocuments && c.infoRequestMessage && c.infoRequestDue && c.infoRequestedBy
          ? {
              documents: c.infoRequestDocuments,
              message: c.infoRequestMessage,
              dueOn: c.infoRequestDue,
              requestedBy: c.infoRequestedBy,
              requestedByName: names.get(c.infoRequestedBy) ?? c.infoRequestedBy,
              requestedAt: (c.infoRequestedAt ?? c.updatedAt).toISOString(),
            }
          : null,
      documents: documents.map((d) =>
        documentView(d, user, c.status, names, earlierUploads(d, versions, reviewEvents, names)),
      ),
      proposedRepayment:
        c.status === CaseStatus.Approval &&
        c.recommendedAmount &&
        c.recommendedTenorMonths &&
        c.grade &&
        decision?.monthlyRate
          ? await this.indicativeRepayment(
              c.recommendedAmount,
              c.recommendedTenorMonths,
              c.grade,
              decision.monthlyRate,
            )
          : null,
      approvalRoute:
        c.status === CaseStatus.Approval
          ? { exceptions, level: route ? { code: route.code, name: route.name } : null }
          : null,
      allowedActions: actions,
      decidedDuringOutage: outage,
      recommendationTypes: actions.some((a) => a.action === "RECOMMEND" && a.enabled)
        ? recommendationTypes(recommendationRefusal(outage, DecisionService.knockedOut(decision)))
        : [],
    };
  }

  /**
   * The indicative monthly repayment for terms before any decision (PRD INT-004): core
   * banking's quote at INDICATIVE_GRADE pricing (prototype: "at grade C pricing · calculated by
   * core"). When core cannot answer, UNAVAILABLE with no amounts: a page never breaks on it.
   * With a grade and rate, the same quote for terms awaiting approval (`proposedRepayment`).
   */
  async indicativeRepayment(
    amount: Money,
    tenorMonths: number,
    grade: Grade = INDICATIVE_GRADE,
    monthlyRate: string = ruleSet(CURRENT_RULE_SET).monthlyRate[INDICATIVE_GRADE],
  ): Promise<IndicativeRepaymentView> {
    const q = await this.quoteOrNull({ principal: amount, monthlyRate, tenorMonths });
    return {
      status: q ? "QUOTED" : "UNAVAILABLE",
      amount: amount.toString(),
      tenorMonths,
      grade,
      monthlyRate,
      regularInstalment: q?.regularInstalment.toString() ?? null,
      finalInstalment: q?.finalInstalment.toString() ?? null,
      totalRepayable: q?.totalRepayable.toString() ?? null,
      providerMode: q?.mode ?? null,
    };
  }

  /** Core banking's quote, or null when it is unavailable (outage, timeout, malformed reply). */
  private async quoteOrNull(terms: LoanTerms): Promise<Quote | null> {
    try {
      return await this.core.quote(terms);
    } catch (err) {
      if (isProviderUnavailable(err)) return null;
      throw err;
    }
  }

  decision(record: DecisionRecordEntity): DecisionRecordView {
    return decisionView(record);
  }

  activity(events: ActivityEventEntity[]): ActivityView[] {
    return events.map((e) => ({
      id: e.id,
      actorName: e.actorName,
      actorRole: e.actorRole,
      action: e.action,
      summary: e.summary,
      fromStatus: e.fromStatus,
      toStatus: e.toStatus,
      details: e.details,
      createdAt: e.createdAt.toISOString(),
    }));
  }

  async loanAccount(caseId: string): Promise<LoanAccountView | null> {
    const account = await this.repo.findLoanAccount(caseId);
    if (!account) return null;
    const lines = await this.repo.schedule(account.id);
    const disbursement = await this.repo.findDisbursement(account.id);
    const reconciled =
      Money.sum(lines.map((l) => l.amount)).equals(account.principal.plus(account.interest)) &&
      account.totalRepayable.equals(account.principal.plus(account.interest));
    return {
      id: account.id,
      coreAccountNumber: account.coreAccountNumber,
      principal: account.principal.toString(),
      interest: account.interest.toString(),
      totalRepayable: account.totalRepayable.toString(),
      monthlyRate: account.monthlyRate,
      tenorMonths: account.tenorMonths,
      openedAt: account.openedAt.toISOString(),
      providerMode: account.providerMode,
      reconciled,
      schedule: lines.map((l) => ({
        number: l.number,
        dueDate: l.dueDate,
        principal: l.principal.toString(),
        interest: l.interest.toString(),
        amount: l.amount.toString(),
      })),
      disbursement: disbursement
        ? {
            reference: disbursement.reference,
            amount: disbursement.amount.toString(),
            destinationAccount: disbursement.destinationAccount,
            disbursedAt: disbursement.disbursedAt.toISOString(),
          }
        : null,
    };
  }
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * The one line a queue shows for why a case is where it is (the prototype's Reason column):
 * the referral triggers of a referred case, or the reasons of an automatic decline. The
 * summary carries the first and how many there are, so a table can say "+N more".
 */
function decisionReasons(decision: DecisionRecordEntity | null): string[] {
  if (!decision) return [];
  return decision.referralTriggers.length > 0
    ? decision.referralTriggers
    : decision.reasonCodes.map((r) => r.staff);
}

function summary(
  c: LoanCaseEntity,
  decision: DecisionRecordEntity | null,
  names: Map<string, string>,
  now: Date,
): CaseSummary {
  // Read from the case row already loaded for the list: no extra query per row.
  const waiting = c.status === CaseStatus.InfoRequested && c.infoRequestDue !== null;
  return {
    id: c.id,
    reference: c.reference,
    applicantName: c.applicant.fullName,
    productCode: c.productCode,
    requestedAmount: c.requestedAmount.toString(),
    requestedTenorMonths: c.requestedTenorMonths,
    status: c.status,
    outcome: decision?.outcome ?? null,
    reason: decisionReasons(decision)[0] ?? null,
    reasonCount: decisionReasons(decision).length,
    grade: c.grade,
    escalated: c.escalated,
    ownerId: c.ownerId,
    ownerName: c.ownerId ? (names.get(c.ownerId) ?? c.ownerId) : null,
    channel: c.channel,
    priority: c.priority,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
    infoRequestDueOn: waiting ? c.infoRequestDue : null,
    infoRequestOverdue: waiting && c.infoRequestDue !== null && isOverdue(c.infoRequestDue, now),
  };
}

function applicantView(a: ApplicantEntity, asOf: string): ApplicantView {
  return {
    id: a.id,
    fullName: a.fullName,
    birthDate: a.birthDate,
    ageYears: ageOn(a.birthDate, asOf),
    employer: a.employer,
    employmentMonths: a.employmentMonths,
    relationshipMonths: a.relationshipMonths,
    monthlyIncome: a.monthlyIncome.toString(),
    monthlyObligations: a.monthlyObligations.toString(),
    depositAccount: a.depositAccount,
    governmentIdMasked: `•••• •••• ${a.governmentIdLast4}`,
  };
}

const bandLogger = new Logger("CaseViews");

/** The band edges of a stored record's own rule set (every stored version is kept, ADR 0022 R4). */
function scoreBandOf(version: string): DecisionRecordView["scoreBand"] {
  const rs = isRuleSetVersion(version) ? RULE_SETS[version] : undefined;
  if (!rs) {
    // Every stored version is kept in code (ADR 0022 R4), so this means a record from a newer
    // deployment or a damaged row: show the case without a band rather than fail the view.
    bandLogger.warn(
      `Decision record names unknown rule set ${version}; shown without a score band`,
    );
    return null;
  }
  return { declineBelow: rs.declineBelow, approveFrom: rs.approveFrom };
}

function decisionView(r: DecisionRecordEntity): DecisionRecordView {
  return {
    id: r.id,
    caseId: r.caseId,
    outcome: r.outcome,
    score: r.score,
    grade: r.grade,
    ruleSetVersion: r.ruleSetVersion,
    scorecardVersion: r.scorecardVersion,
    ruleResults: r.ruleResults,
    scoreContributions: r.scoreContributions,
    reasonCodes: r.reasonCodes,
    referralTriggers: r.referralTriggers,
    debtToIncome: r.debtToIncome,
    monthlyRate: r.monthlyRate,
    providerMode: r.providerMode,
    inputs: r.inputs,
    inputsHash: r.inputsHash,
    createdAt: r.createdAt.toISOString(),
    automationMode: r.automationMode,
    killSwitch: r.killSwitch,
    // Records from before automation modes ran live: the engine's outcome is the outcome.
    engineOutcome: r.engineOutcome ?? r.outcome,
    pd: r.pd,
    recommendedAmount: r.recommendedAmount?.toString() ?? null,
    latencyMs: r.latencyMs,
    scoreBand: scoreBandOf(r.ruleSetVersion),
    externalEngine: externalEngineOf(r),
    bureau: bureauOf(r),
  };
}

/**
 * The bureau report the decision used (PRD WF-006), copied from the stored snapshot field for
 * field: nothing is re-pulled or recomputed, so the case shows exactly what was decided on.
 */
function bureauOf(r: DecisionRecordEntity): DecisionRecordView["bureau"] {
  const b = r.inputs.bureau;
  if (!b) return null;
  if (b.status !== "OK") {
    // The stored reason is "<failure>: <provider message>" (decision.service `unavailable`).
    const kind = b.reason.split(":", 1)[0]?.toUpperCase();
    const failure = kind === "OUTAGE" || kind === "TIMEOUT" || kind === "MALFORMED" ? kind : null;
    return { status: "UNAVAILABLE", reason: b.reason, failure };
  }
  return {
    status: "OK",
    fileDepth: b.fileDepth,
    bureauScore: b.bureauScore,
    tradeLines: b.tradeLines,
    utilisationPct: b.utilisationPct,
    delinquencies12m: b.delinquencies12m,
    existingDefault: b.existingDefault,
    monthsOnFile: b.monthsOnFile,
    retrievedAt: b.retrievedAt ?? null,
    fromCache: b.fromCache ?? false,
  };
}

/**
 * Who else decided (PRD DEC-008), from the stored snapshot: the role, the client engine's
 * answer and reference, and for ALONGSIDE whether it agreed (its EX-ENGINE rule passed).
 */
function externalEngineOf(r: DecisionRecordEntity): DecisionRecordView["externalEngine"] {
  const ext = r.inputs.external;
  if (!ext || ext.role === "NONE") return null;
  const rule = r.ruleResults.find((x) => x.id === "EX-ENGINE");
  const answered = ext.status === "OK";
  return {
    role: ext.role,
    outcome: answered ? EXTERNAL_OUTCOME[ext.decision] : null,
    reference: answered ? ext.reference : null,
    agreed:
      ext.role === "ALONGSIDE" && answered && rule && rule.result !== "NOT_EVALUATED"
        ? rule.result === "PASS"
        : null,
  };
}

/**
 * Whether a review event judged this upload: same document and reference, and the same attempt
 * when the event records one (review events from before DOC-006 do not).
 */
function judged(e: ActivityEventEntity, v: CaseDocumentVersionEntity): boolean {
  const d = e.details ?? {};
  return (
    d.documentType === v.documentType &&
    d.reference === v.uploadReference &&
    (d.attempt === undefined || d.attempt === null || d.attempt === v.attempt)
  );
}

/**
 * A document's uploads from earlier attempts (DOC-006), oldest first, each with the officer's
 * decision on it: the DOCUMENT_VERIFIED / DOCUMENT_REJECTED event naming its reference.
 */
function earlierUploads(
  d: CaseDocumentEntity,
  versions: CaseDocumentVersionEntity[],
  reviewEvents: ActivityEventEntity[],
  names: Map<string, string>,
): DocumentVersionView[] {
  return versions
    .filter((v) => v.caseDocumentId === d.id && v.attempt < d.attempt)
    .map((v) => {
      const event = reviewEvents.findLast((e) => judged(e, v));
      const reason = event?.details?.reason;
      return {
        attempt: v.attempt,
        reference: v.uploadReference,
        fileName: v.fileName,
        contentType: v.contentType,
        sizeBytes: v.sizeBytes,
        pages: v.pages,
        receivedAt: v.receivedAt.toISOString(),
        providerMode: v.providerMode,
        receivedByName: v.receivedBy ? (names.get(v.receivedBy) ?? v.receivedBy) : null,
        review: event
          ? {
              decision: event.action === "DOCUMENT_VERIFIED" ? "VERIFIED" : "REJECTED",
              byName: event.actorName,
              at: event.createdAt.toISOString(),
              reason: typeof reason === "string" ? reason : null,
            }
          : null,
      };
    });
}

function documentView(
  d: CaseDocumentEntity,
  user: SessionUser,
  status: CaseStatus,
  names: Map<string, string>,
  earlier: DocumentVersionView[],
): CaseDocumentView {
  return {
    type: d.documentType,
    status: d.status,
    attempt: d.attempt,
    requestedAt: d.requestedAt.toISOString(),
    upload:
      d.uploadReference && d.fileName && d.receivedAt && d.providerMode
        ? {
            reference: d.uploadReference,
            fileName: d.fileName,
            contentType: d.contentType ?? "application/pdf",
            sizeBytes: d.sizeBytes ?? 0,
            pages: d.pages ?? 0,
            virusScan: "CLEAN",
            receivedAt: d.receivedAt.toISOString(),
            providerMode: d.providerMode,
          }
        : null,
    review:
      d.reviewedBy && d.reviewedAt
        ? {
            by: d.reviewedBy,
            byName: names.get(d.reviewedBy) ?? d.reviewedBy,
            at: d.reviewedAt.toISOString(),
            rejectionReason: d.rejectionReason,
          }
        : null,
    earlierUploads: earlier,
    actions: documentActions(user.role, status, d),
  };
}

function bookingView(b: BookingRequestEntity, makerName: string): BookingView {
  const [code, ...rest] = (b.lastError ?? "").split(": ");
  return {
    status: b.status,
    makerId: b.makerId,
    makerName,
    checkerId: b.checkerId,
    idempotencyKey: b.idempotencyKey,
    attempts: b.attempts,
    lastErrorCode: b.lastError ? (code as ProblemCode) : null,
    lastErrorDetail: b.lastError ? rest.join(": ") : null,
  };
}
