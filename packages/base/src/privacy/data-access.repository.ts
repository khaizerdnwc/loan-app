import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, type EntityManager, In } from "typeorm";
import { ActivityEventEntity } from "../cases/entities/activity-event.entity";
import { ApplicantEntity } from "../cases/entities/applicant.entity";
import {
  DisbursementEntity,
  LoanAccountEntity,
  ScheduleLineEntity,
} from "../cases/entities/booking.entities";
import { CaseDocumentEntity } from "../cases/entities/case-document.entity";
import { CaseDocumentVersionEntity } from "../cases/entities/case-document-version.entity";
import { ConsentRecordEntity } from "../cases/entities/consent-record.entity";
import { CounterScanEntity } from "../cases/entities/counter-scan.entity";
import { DecisionRecordEntity } from "../cases/entities/decision-record.entity";
import { DisclosureStatementEntity } from "../cases/entities/disclosure-statement.entity";
import { LoanCaseEntity } from "../cases/entities/loan-case.entity";
import {
  DocumentExtractionEntity,
  IntakeBatchEntity,
  IntakeDraftEntity,
} from "../intake/intake.entities";
import { NotificationDeliveryEntity } from "../notifications/entities/notification.entities";
import { BureauReportCacheEntity } from "../providers/providers.entities";
import type { Holdings } from "./data-access-file";

/**
 * The tables an access file reads, each with the Holdings field it fills (a unit test runs the
 * repository and checks each table lands in its field). With EXCLUDED_TABLES this covers every table that
 * holds an applicant_id or case_id column (a catalogue test checks it), so a new table that
 * holds applicant data cannot be forgotten.
 */
export const READ_TABLES: Readonly<Record<string, keyof Holdings | "applicant">> = {
  applicant: "applicant",
  consent_record: "consents",
  loan_case: "cases",
  decision_record: "decisions",
  case_document: "documents",
  case_document_version: "uploads",
  notification_delivery: "messages",
  activity_event: "activity",
  loan_account: "loanAccounts",
  schedule_line: "schedule",
  disbursement: "disbursements",
  document_extraction: "readings",
  intake_draft: "intake",
  bureau_report_cache: "bureau",
  counter_scan: "scans",
  disclosure_statement: "disclosures",
};

/** Tables with applicant or case data that the access file leaves out, each with why. */
export const EXCLUDED_TABLES: Readonly<Record<string, string>> = {
  aml_escalation: "AML review: withheld to avoid tipping-off",
  audit_event: "The staff audit log: its case events appear in the file's history, in words",
  staff_notification: "Alerts to staff about their work, not records about the applicant",
  provider_call: "Call timing and cost for each provider, operational metadata",
  booking_request:
    "The internal maker-checker step; its result is the loan account and disbursement",
  credit_memo_version: "Internal credit assessment by staff, pending DPO review",
};

/**
 * Everything lending holds on one applicant, read for an access request (PRD CMP-004), in one
 * read-only REPEATABLE READ transaction, so every part of the file is from the same moment.
 * No cap: one applicant's records are few.
 */
@Injectable()
export class DataAccessRepository {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  read(applicantId: string): Promise<{ applicant: ApplicantEntity; holdings: Holdings } | null> {
    return this.ds.transaction("REPEATABLE READ", async (m) => {
      await m.query("SET TRANSACTION READ ONLY");
      const applicant = await m.getRepository(ApplicantEntity).findOneBy({ id: applicantId });
      if (!applicant) return null;
      return { applicant, holdings: await this.holdings(m, applicantId) };
    });
  }

  private async holdings(m: EntityManager, applicantId: string): Promise<Holdings> {
    const cases = await m.getRepository(LoanCaseEntity).find({
      where: { applicantId },
      order: { createdAt: "ASC", id: "ASC" },
    });
    const caseIds = cases.map((c) => c.id);
    const byCase = { caseId: In(caseIds) };
    const none = caseIds.length === 0;
    const consents = await m.getRepository(ConsentRecordEntity).find({
      where: { applicantId },
      order: { capturedAt: "ASC", id: "ASC" },
    });
    const decisions = none
      ? []
      : await m.getRepository(DecisionRecordEntity).find({
          select: { id: true, caseId: true, outcome: true, reasonCodes: true, createdAt: true },
          where: byCase,
          order: { createdAt: "ASC", id: "ASC" },
        });
    const documents = none
      ? []
      : await m.getRepository(CaseDocumentEntity).find({
          where: byCase,
          order: { requestedAt: "ASC", id: "ASC" },
        });
    const uploads = none
      ? []
      : await m.getRepository(CaseDocumentVersionEntity).find({
          where: byCase,
          order: { receivedAt: "ASC", id: "ASC" },
        });
    const messages = none
      ? []
      : await m.getRepository(NotificationDeliveryEntity).find({
          where: byCase,
          order: { createdAt: "ASC", id: "ASC" },
        });
    const activity = none
      ? []
      : await m.getRepository(ActivityEventEntity).find({
          select: {
            id: true,
            caseId: true,
            action: true,
            createdAt: true,
          },
          where: byCase,
          order: { createdAt: "ASC", id: "ASC" },
        });
    const loanAccounts = none
      ? []
      : await m
          .getRepository(LoanAccountEntity)
          .find({ where: byCase, order: { openedAt: "ASC" } });
    const accountIds = loanAccounts.map((l) => l.id);
    const schedule =
      accountIds.length === 0
        ? []
        : await m.getRepository(ScheduleLineEntity).find({
            where: { loanAccountId: In(accountIds) },
            order: { number: "ASC" },
          });
    const disbursements =
      accountIds.length === 0
        ? []
        : await m.getRepository(DisbursementEntity).find({
            where: { loanAccountId: In(accountIds) },
            order: { disbursedAt: "ASC" },
          });
    const readings = none
      ? []
      : await m.getRepository(DocumentExtractionEntity).find({
          where: byCase,
          order: { extractedAt: "ASC", id: "ASC" },
        });
    // In upload order: by the file (batch) they came in, then their row in it.
    const intakeQuery = m
      .getRepository(IntakeDraftEntity)
      .createQueryBuilder("d")
      .innerJoin(IntakeBatchEntity, "b", "b.id = d.batch_id")
      .where("d.matched_applicant_id = :applicantId", { applicantId });
    if (!none) intakeQuery.orWhere("d.case_id IN (:...caseIds)", { caseIds });
    const intake = await intakeQuery
      .orderBy("b.uploaded_at", "ASC")
      .addOrderBy("d.row_number", "ASC")
      .addOrderBy("d.id", "ASC")
      .getMany();
    const bureau = await m.getRepository(BureauReportCacheEntity).find({
      where: { applicantId },
      order: { retrievedAt: "ASC" },
    });
    const scans = await m.getRepository(CounterScanEntity).find({
      where: { applicantId },
      order: { scannedAt: "ASC", id: "ASC" },
    });
    const disclosures = none
      ? []
      : await m.getRepository(DisclosureStatementEntity).find({ where: byCase });
    return {
      cases,
      consents,
      decisions,
      documents,
      uploads,
      messages,
      activity,
      loanAccounts,
      schedule,
      disbursements,
      readings,
      intake,
      bureau,
      scans,
      disclosures,
    };
  }
}
