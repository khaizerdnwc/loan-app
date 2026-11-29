export { AuditService } from "./audit/audit.service";
export {
  CurrentUser,
  Public,
  Roles,
  SIGN_IN_KEY,
  SIGN_IN_LIMITS,
  SignInRoute,
} from "./auth/auth.decorators";
export { SESSION_COOKIE, type SessionUser } from "./auth/session";
export { SessionGuard, sessionTokenFrom } from "./auth/session.guard";
export { AutomationService } from "./automation/automation.service";
export { identityKey } from "./cases/applicant-identity";
export { ApplicantsService } from "./cases/applicants.service";
export { assertReconciles } from "./cases/booking.service";
export { CasesRepository } from "./cases/cases.repository";
export { DecisionService } from "./cases/decision.service";
export { DomainError } from "./cases/domain-error";
export { ExpiryService } from "./cases/expiry.service";
export {
  createDataSource,
  dataSourceOptions,
  dropEverything,
  ENTITIES,
  type SessionTimeouts,
} from "./database/data-source";
export {
  DEFAULT_MIGRATION_LOCK_TIMEOUT_MS,
  MIGRATION_LOCK_KEY,
  type MigrationLockOptions,
  openDataSource,
  runMigrationsLocked,
} from "./database/migration-lock";
export { MIGRATIONS } from "./database/migrations";
export { moneyColumn, moneyTransformer } from "./database/money.transformer";
export * from "./decisioning/engine";
export { GovernanceRepository } from "./governance/governance.repository";
export { GovernanceService, HARNESS_CAP } from "./governance/governance.service";
export { IntakeRepository } from "./intake/intake.repository";
export { LendingModule, type LendingModuleOptions } from "./lending.module";
export { NotificationService } from "./notifications/notification.service";
export { NotificationReadsService } from "./notifications/notification-reads.service";
// The data access file's table coverage, for the catalogue check (CMP-004).
export { EXCLUDED_TABLES, READ_TABLES } from "./privacy/data-access.repository";
// The circuit breakers' clock: the providers spec holds it still instead of sleeping (PR-3).
export { ProviderClock } from "./providers/provider-clock";
export { ProviderGateway } from "./providers/provider-gateway.service";
export { ProvidersRepository } from "./providers/providers.repository";
export {
  SEED_APPLICANTS,
  SEED_HOLIDAYS,
  SEED_STAFF,
  SEED_TEST_PASSWORD,
  seed,
} from "./seed/seed";
