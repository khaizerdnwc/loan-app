import { DataSource, type DataSourceOptions } from "typeorm";
import { AuditEventEntity } from "../audit/entities/audit-event.entity";
import { ApprovalLevelEntity } from "../auth/approval-level.entity";
import { StaffEntity } from "../auth/staff.entity";
import {
  AutomationChangeEntity,
  AutomationEventEntity,
  ProductAutomationEntity,
} from "../automation/automation.entities";
import { ActivityEventEntity } from "../cases/entities/activity-event.entity";
import { ApplicantEntity } from "../cases/entities/applicant.entity";
import {
  BookingRequestEntity,
  DisbursementEntity,
  LoanAccountEntity,
  ScheduleLineEntity,
} from "../cases/entities/booking.entities";
import { CaseDocumentEntity } from "../cases/entities/case-document.entity";
import { CaseDocumentVersionEntity } from "../cases/entities/case-document-version.entity";
import { ConsentRecordEntity } from "../cases/entities/consent-record.entity";
import { CounterScanEntity } from "../cases/entities/counter-scan.entity";
import { CreditMemoVersionEntity } from "../cases/entities/credit-memo-version.entity";
import { DecisionRecordEntity } from "../cases/entities/decision-record.entity";
import { DisclosureStatementEntity } from "../cases/entities/disclosure-statement.entity";
import { LoanCaseEntity } from "../cases/entities/loan-case.entity";
import { AmlEscalationEntity } from "../compliance/entities/aml-escalation.entity";
import { FeatureFlagChangeEntity, FeatureFlagEntity } from "../features/features.entities";
import {
  DocumentExtractionEntity,
  IntakeBatchEntity,
  IntakeDraftEntity,
} from "../intake/intake.entities";
import {
  NotificationDeliveryEntity,
  StaffNotificationEntity,
} from "../notifications/entities/notification.entities";
import { ReconciliationRunEntity } from "../operations/entities/reconciliation-run.entity";
import { BureauReportCacheEntity, ProviderCallEntity } from "../providers/providers.entities";
import { BusinessHolidayEntity } from "../sla/entities/business-holiday.entity";
import { BusinessHolidayChangeEntity } from "../sla/entities/business-holiday-change.entity";
import { MIGRATIONS } from "./migrations";

/** Every lending entity, listed explicitly (no glob: the same list works from src and dist). */
export const ENTITIES = [
  ApprovalLevelEntity,
  StaffEntity,
  ApplicantEntity,
  LoanCaseEntity,
  DecisionRecordEntity,
  BookingRequestEntity,
  LoanAccountEntity,
  ScheduleLineEntity,
  DisbursementEntity,
  ActivityEventEntity,
  ConsentRecordEntity,
  DisclosureStatementEntity,
  CreditMemoVersionEntity,
  AuditEventEntity,
  AmlEscalationEntity,
  ProductAutomationEntity,
  AutomationChangeEntity,
  AutomationEventEntity,
  FeatureFlagEntity,
  FeatureFlagChangeEntity,
  CaseDocumentEntity,
  CaseDocumentVersionEntity,
  ReconciliationRunEntity,
  BusinessHolidayEntity,
  BusinessHolidayChangeEntity,
  StaffNotificationEntity,
  NotificationDeliveryEntity,
  ProviderCallEntity,
  BureauReportCacheEntity,
  IntakeBatchEntity,
  IntakeDraftEntity,
  DocumentExtractionEntity,
  CounterScanEntity,
];

/**
 * Per-connection Postgres timeouts for the API's pool (milliseconds; 0 leaves the server's
 * default, which is off). Sent as startup parameters, so every pooled connection carries them.
 * Scripts (migrate, seed, the TypeORM CLI) pass none, and so does MIGRATE_ON_BOOT, which
 * migrates on its own short-lived DataSource before the API's pool opens (openDataSource): a
 * long migration or backfill must not be cancelled.
 */
export interface SessionTimeouts {
  /** Cancel a single statement running longer than this. */
  statementMs: number;
  /** Give up waiting for a row or table lock after this (55P03 instead of waiting on). */
  lockMs: number;
  /** End a session left idle inside an open transaction for longer than this (25P03). */
  idleInTransactionMs: number;
}

/**
 * The one way to configure the database. The schema changes only through migrations
 * (house/no-typeorm-synchronize). TypeORM's `migrationsRun` is always off: it takes no lock.
 * Migrations run only through `runMigrationsLocked` (migration-lock.ts): `openDataSource` for
 * MIGRATE_ON_BOOT, and `db.js migrate`.
 */
export function dataSourceOptions(url: string, timeouts?: SessionTimeouts): DataSourceOptions {
  return {
    type: "postgres",
    url,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    migrationsRun: false,
    migrationsTransactionMode: "each",
    synchronize: false,
    // Off: TypeORM prints failed queries with their parameters (applicant data). The API's
    // problem filter logs one redacted line per unexpected database error instead
    // (house/no-typeorm-query-logging).
    logging: false,
    // A booking holds one connection (the locked case) while a simulator takes a second.
    // Bound the wait for a connection so a burst fails fast instead of hanging (ADR 0020).
    extra: {
      max: 20,
      connectionTimeoutMillis: 5_000,
      // node-postgres sends these only when non-zero.
      ...(timeouts
        ? {
            statement_timeout: timeouts.statementMs,
            lock_timeout: timeouts.lockMs,
            idle_in_transaction_session_timeout: timeouts.idleInTransactionMs,
          }
        : {}),
    },
  };
}

/** A DataSource for scripts (migrate, seed, the TypeORM CLI); the API uses TypeOrmModule. */
export function createDataSource(url: string): DataSource {
  return new DataSource(dataSourceOptions(url));
}

/**
 * Empty the database completely — tables, sequences, functions, triggers, extensions — in
 * the lending schema and the simulators' schema. Development, test and demo resets only.
 */
export async function dropEverything(ds: DataSource): Promise<void> {
  await ds.query("DROP SCHEMA IF EXISTS sim CASCADE");
  await ds.query("DROP SCHEMA public CASCADE");
  await ds.query("CREATE SCHEMA public");
}
