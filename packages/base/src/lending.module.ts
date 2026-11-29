import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AuditController } from "./audit/audit.controller";
import { AuditRepository } from "./audit/audit.repository";
import { AuditService } from "./audit/audit.service";
import { AuthController } from "./auth/auth.controller";
import { SessionGuard } from "./auth/session.guard";
import { StaffEntity } from "./auth/staff.entity";
import { StaffRepository } from "./auth/staff.repository";
import { AutomationController } from "./automation/automation.controller";
import { ProductAutomationEntity } from "./automation/automation.entities";
import { AutomationRepository } from "./automation/automation.repository";
import { AutomationService } from "./automation/automation.service";
import { ActivityService } from "./cases/activity.service";
import { ApplicantsService } from "./cases/applicants.service";
import { BookingService } from "./cases/booking.service";
import { CaseViews } from "./cases/case-views";
import { CasesController } from "./cases/cases.controller";
import { CasesRepository } from "./cases/cases.repository";
import { CasesService } from "./cases/cases.service";
import { CreditMemoRepository } from "./cases/credit-memo.repository";
import { CreditMemoService } from "./cases/credit-memo.service";
import { DecisionService } from "./cases/decision.service";
import { DisclosureRepository } from "./cases/disclosure.repository";
import { DisclosureService } from "./cases/disclosure.service";
import { DocumentsController } from "./cases/documents.controller";
import { DocumentsService } from "./cases/documents.service";
import { ApplicantEntity } from "./cases/entities/applicant.entity";
import { LoanCaseEntity } from "./cases/entities/loan-case.entity";
import { ExpiryService } from "./cases/expiry.service";
import { ExpiryPolicy } from "./cases/expiry-policy";
import { RoutingController } from "./cases/routing.controller";
import { RoutingService } from "./cases/routing.service";
import { ComplianceController } from "./compliance/compliance.controller";
import { ComplianceRepository } from "./compliance/compliance.repository";
import { ComplianceService } from "./compliance/compliance.service";
import { TransactionRunner } from "./database/transaction-runner";
import { EligibilityController } from "./eligibility/eligibility.controller";
import { EligibilityService } from "./eligibility/eligibility.service";
import { FeaturesController } from "./features/features.controller";
import { FeatureFlagEntity } from "./features/features.entities";
import { FeaturesRepository } from "./features/features.repository";
import { FeaturesService } from "./features/features.service";
import { GovernanceController } from "./governance/governance.controller";
import { GovernanceRepository } from "./governance/governance.repository";
import { GovernanceService } from "./governance/governance.service";
import { ExtractionService } from "./intake/extraction.service";
import { IntakeController } from "./intake/intake.controller";
import { IntakeRepository } from "./intake/intake.repository";
import { IntakeService } from "./intake/intake.service";
import { LENDING_OPTIONS, type LendingModuleOptions } from "./lending.options";
import { NotificationRepository } from "./notifications/notification.repository";
import { NotificationService } from "./notifications/notification.service";
import { NotificationReadsService } from "./notifications/notification-reads.service";
import { NotificationsController } from "./notifications/notifications.controller";
import { OperationsController } from "./operations/operations.controller";
import { OperationsRepository } from "./operations/operations.repository";
import { OperationsService } from "./operations/operations.service";
import { DataAccessController } from "./privacy/data-access.controller";
import { DataAccessRepository } from "./privacy/data-access.repository";
import { DataAccessService } from "./privacy/data-access.service";
import { ProviderClock } from "./providers/provider-clock";
import { ProviderGateway } from "./providers/provider-gateway.service";
import { ProvidersController } from "./providers/providers.controller";
import { ProvidersRepository } from "./providers/providers.repository";
import { ReportExportService } from "./reports/report-export.service";
import { ReportsController } from "./reports/reports.controller";
import { ReportsRepository } from "./reports/reports.repository";
import { ReportsService } from "./reports/reports.service";
import { SegregationRepository } from "./reports/segregation.repository";
import { SegregationService } from "./reports/segregation.service";
import { SimulationController } from "./simulation/simulation.controller";
import { CalendarController } from "./sla/calendar.controller";
import { CalendarRepository } from "./sla/calendar.repository";
import { CalendarService } from "./sla/calendar.service";
import { SlaController, TurnaroundController } from "./sla/sla.controller";
import { SlaRepository } from "./sla/sla.repository";
import { SlaService } from "./sla/sla.service";

export type { LendingModuleOptions };

/**
 * The lending domain as one Nest module: auth, cases (capture, decision, review, approval,
 * booking, history) and the simulation controls. The ports it needs (bureau, KYC/AML, core
 * banking, disbursement, e-signature, simulation control) are provided by whoever imports
 * it — the API's composition root binds the simulated providers.
 */
@Module({})
export class LendingModule {
  static register(options: LendingModuleOptions) {
    return {
      module: LendingModule,
      imports: [
        TypeOrmModule.forFeature([
          StaffEntity,
          ApplicantEntity,
          LoanCaseEntity,
          ProductAutomationEntity,
          FeatureFlagEntity,
        ]),
        JwtModule.register({ secret: options.jwtSecret, signOptions: { algorithm: "HS256" } }),
      ],
      controllers: [
        AuthController,
        CasesController,
        DocumentsController,
        RoutingController,
        SimulationController,
        AuditController,
        ComplianceController,
        AutomationController,
        FeaturesController,
        OperationsController,
        ReportsController,
        SlaController,
        TurnaroundController,
        CalendarController,
        NotificationsController,
        DataAccessController,
        ProvidersController,
        GovernanceController,
        IntakeController,
        EligibilityController,
      ],
      providers: [
        { provide: LENDING_OPTIONS, useValue: options },
        TransactionRunner,
        StaffRepository,
        CasesRepository,
        ActivityService,
        DecisionService,
        CaseViews,
        CasesService,
        DisclosureRepository,
        DisclosureService,
        CreditMemoRepository,
        CreditMemoService,
        ExpiryPolicy,
        ExpiryService,
        BookingService,
        DocumentsService,
        RoutingService,
        ApplicantsService,
        SessionGuard,
        AuditRepository,
        AuditService,
        ComplianceRepository,
        ComplianceService,
        AutomationRepository,
        AutomationService,
        FeaturesRepository,
        FeaturesService,
        OperationsRepository,
        OperationsService,
        ReportsRepository,
        ReportsService,
        SegregationRepository,
        SegregationService,
        ReportExportService,
        SlaRepository,
        SlaService,
        CalendarRepository,
        CalendarService,
        NotificationRepository,
        DataAccessRepository,
        DataAccessService,
        NotificationService,
        NotificationReadsService,
        ProvidersRepository,
        ProviderClock,
        ProviderGateway,
        GovernanceRepository,
        GovernanceService,
        IntakeRepository,
        IntakeService,
        ExtractionService,
        EligibilityService,
      ],
      // ExpiryService: the API's composition root schedules the expiry sweep (expireStale).
      // ProviderGateway: read by the API's GET /metrics (provider attempts and circuits).
      // NotificationService and NotificationReadsService: likewise the notification sweep.
      exports: [
        SessionGuard,
        JwtModule,
        ExpiryService,
        ProviderGateway,
        NotificationService,
        NotificationReadsService,
      ],
    };
  }
}
