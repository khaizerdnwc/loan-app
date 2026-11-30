import { LendingSchema1764300000000 } from "./1764300000000-LendingSchema";
import { SimulatorsSchema1764300000001 } from "./1764300000001-SimulatorsSchema";
import { InsertOnlyRecords1764300000002 } from "./1764300000002-InsertOnlyRecords";
import { StaffSignIn1764300000003 } from "./1764300000003-StaffSignIn";
import { ConsentRecords1764300000004 } from "./1764300000004-ConsentRecords";
import { OneOpenApplication1764300000005 } from "./1764300000005-OneOpenApplication";
import { WithdrawAndExpiry1764300000006 } from "./1764300000006-WithdrawAndExpiry";
import { InfoRequestAndDocuments1764300001000 } from "./1764300001000-InfoRequestAndDocuments";
import { RoutingAndWalkIns1764300001001 } from "./1764300001001-RoutingAndWalkIns";
import { ApprovalMatrix1764300001002 } from "./1764300001002-ApprovalMatrix";
import { AuditLogAndAmlEscalations1764300002000 } from "./1764300002000-AuditLogAndAmlEscalations";
import { ReconciliationRuns1764300002001 } from "./1764300002001-ReconciliationRuns";
import { BusinessHolidays1764300002002 } from "./1764300002002-BusinessHolidays";
import { Notifications1764300002003 } from "./1764300002003-Notifications";
import { DisclosureStatements1764300002004 } from "./1764300002004-DisclosureStatements";
import { CreditMemos1764300002005 } from "./1764300002005-CreditMemos";
import { AutomationAndTriggers1764300003000 } from "./1764300003000-AutomationAndTriggers";
import { ProviderResilienceAndEstimates1764300003001 } from "./1764300003001-ProviderResilienceAndEstimates";
import { ExternalDecisionEngine1764300003002 } from "./1764300003002-ExternalDecisionEngine";
import { IntakeAndExtraction1764300004000 } from "./1764300004000-IntakeAndExtraction";
import { IntakeCapturedApplicant1764300004001 } from "./1764300004001-IntakeCapturedApplicant";
import { CounterScans1764300004002 } from "./1764300004002-CounterScans";
import { ForeignKeysAndTruncateGuards1764300009000 } from "./1764300009000-ForeignKeysAndTruncateGuards";
import { FeatureFlags1764300009001 } from "./1764300009001-FeatureFlags";
import { BusinessHolidayChanges1764300009002 } from "./1764300009002-BusinessHolidayChanges";
import { CaseDocumentVersions1764300009003 } from "./1764300009003-CaseDocumentVersions";

/**
 * Every migration, in order. Listed explicitly so the same list runs from src (tests) and
 * dist (deployments). A new migration is generated (`pnpm --filter @loan/api
 * db:migration:generate ../../packages/base/src/database/migrations/<Name>`), renamed to
 * the next timestamp in this list, and added here.
 */
export const MIGRATIONS = [
  LendingSchema1764300000000,
  SimulatorsSchema1764300000001,
  InsertOnlyRecords1764300000002,
  StaffSignIn1764300000003,
  ConsentRecords1764300000004,
  OneOpenApplication1764300000005,
  WithdrawAndExpiry1764300000006,
  InfoRequestAndDocuments1764300001000,
  RoutingAndWalkIns1764300001001,
  ApprovalMatrix1764300001002,
  AuditLogAndAmlEscalations1764300002000,
  ReconciliationRuns1764300002001,
  BusinessHolidays1764300002002,
  Notifications1764300002003,
  DisclosureStatements1764300002004,
  CreditMemos1764300002005,
  AutomationAndTriggers1764300003000,
  ProviderResilienceAndEstimates1764300003001,
  ExternalDecisionEngine1764300003002,
  IntakeAndExtraction1764300004000,
  IntakeCapturedApplicant1764300004001,
  CounterScans1764300004002,
  ForeignKeysAndTruncateGuards1764300009000,
  FeatureFlags1764300009001,
  BusinessHolidayChanges1764300009002,
  CaseDocumentVersions1764300009003,
];
