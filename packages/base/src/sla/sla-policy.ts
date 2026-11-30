import { CaseStatus, Role } from "@loan/core";

/**
 * Stage SLAs in Philippine business minutes (the prototype's workflow table: review 8
 * business hours, approval 4; booking 4). A stage absent here has no clock: a draft is the
 * officer's own, an information request waits on the borrower (the review clock starts again
 * when the case comes back), an offer has its own expiry (WF-012), and closed cases are done.
 */
export const SLA_POLICY: Partial<
  Record<CaseStatus, { minutes: number; owner: string; role: Role }>
> = {
  [CaseStatus.Review]: { minutes: 8 * 60, owner: "Loan officer", role: Role.LoanOfficer },
  [CaseStatus.Approval]: { minutes: 4 * 60, owner: "Approver", role: Role.Approver },
  [CaseStatus.Booking]: { minutes: 4 * 60, owner: "Loan operations", role: Role.LoanOperations },
  [CaseStatus.PendingChecker]: {
    minutes: 4 * 60,
    owner: "Loan operations supervisor",
    role: Role.LoanOperationsSupervisor,
  },
  [CaseStatus.BookingFailed]: {
    minutes: 4 * 60,
    owner: "Loan operations supervisor",
    role: Role.LoanOperationsSupervisor,
  },
};

/** At risk: this many business minutes or fewer left (the prototype's "due within 2 hours"). */
export const AT_RISK_MINUTES = 2 * 60;

/** A case escalates once it has been in its stage for this many times the stage's target. */
export const ESCALATE_AT_TARGETS = 2;

/**
 * Who an escalation goes to (PRD WF-003): one level above whoever got the breach alert, among
 * people who can open the case in that stage. Review: the whole loan officer team (the breach
 * went to the owner). Approval: the head of credit (the approver at the top approval level).
 * Booking stages: loan operations supervisors (there is no operations head role in this
 * release, so a checker-stage escalation is a second, escalated alert to the same role).
 */
export type EscalationTarget = "TEAM" | "HEAD_OF_CREDIT" | Role;

/**
 * The recipients of one escalation: the loan officer team as a role; each head of credit by
 * name, or the approvers as a role when none is on record (never nobody); or a role.
 */
export function escalationRecipients(
  target: EscalationTarget,
  headsOfCredit: string[],
): { role: Role; staffId: string | null }[] {
  if (target === "TEAM") return [{ role: Role.LoanOfficer, staffId: null }];
  if (target === "HEAD_OF_CREDIT") {
    return headsOfCredit.length
      ? headsOfCredit.map((id) => ({ role: Role.Approver, staffId: id }))
      : [{ role: Role.Approver, staffId: null }];
  }
  return [{ role: target, staffId: null }];
}

export const ESCALATE_TO: Partial<Record<CaseStatus, EscalationTarget>> = {
  [CaseStatus.Review]: "TEAM",
  [CaseStatus.Approval]: "HEAD_OF_CREDIT",
  [CaseStatus.Booking]: Role.LoanOperationsSupervisor,
  [CaseStatus.PendingChecker]: Role.LoanOperationsSupervisor,
  [CaseStatus.BookingFailed]: Role.LoanOperationsSupervisor,
};
