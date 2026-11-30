import {
  CaseStatus,
  type CreditMemoSections,
  type CreditMemoView,
  ProblemCode,
  Role,
  type SaveCreditMemoRequest,
} from "@loan/core";
import { Injectable } from "@nestjs/common";
import type { SessionUser } from "../auth/session";
import { TransactionRunner } from "../database/transaction-runner";
import { ActivityService } from "./activity.service";
import { canView } from "./case-access";
import { CasesRepository } from "./cases.repository";
import { CasesService } from "./cases.service";
import { creditMemoDraft } from "./credit-memo";
import { CreditMemoRepository } from "./credit-memo.repository";
import { DomainError, invalidState, notFound } from "./domain-error";
import type { LoanCaseEntity } from "./entities/loan-case.entity";

/** The stages a loan officer writes the memo in: the referral review, before recommending. */
const EDITABLE: CaseStatus[] = [CaseStatus.Review, CaseStatus.InfoRequested];

/** Why the caller may not save a version now, or null when they may. */
function readOnlyReason(user: SessionUser, c: LoanCaseEntity): string | null {
  if (user.role !== Role.LoanOfficer) return "Only a loan officer writes the credit memo.";
  if (!EDITABLE.includes(c.status)) {
    return "The credit memo is read-only once the case has left review (after the recommendation).";
  }
  return null;
}

/**
 * The credit memo (PRD WF-008): optional, pre-filled from the case's own records, written by a
 * loan officer during the referral review and saved in insert-only versions; read-only after the
 * recommendation. Each save is one transaction under the case lock, with its activity event. It
 * never writes the case row, so the case's updated_at clock stays where it is. The role and
 * status are checked only inside the locked transaction (nothing is read before it).
 */
@Injectable()
export class CreditMemoService {
  constructor(
    private readonly cases: CasesService,
    private readonly caseRepo: CasesRepository,
    private readonly repo: CreditMemoRepository,
    private readonly tx: TransactionRunner,
    private readonly activity: ActivityService,
  ) {}

  async view(user: SessionUser, id: string): Promise<CreditMemoView> {
    const c = await this.cases.visible(user, id);
    const versions = await this.repo.versions(c.id);
    const latest = versions[0] ?? null;
    const reason = readOnlyReason(user, c);
    // The draft is offered only to someone who may save it: a reader of a case left without a
    // memo is told there is none, never shown the draft as if it were one.
    let draft: CreditMemoSections | null = null;
    if (!latest && reason === null) {
      const decision = c.decisionId ? await this.caseRepo.findDecision(c.decisionId) : null;
      draft = creditMemoDraft(c, decision, await this.caseRepo.documents(c.id));
    }
    return {
      latest: latest
        ? {
            version: latest.version,
            sections: latest.sections,
            authorName: latest.authorName,
            createdAt: latest.createdAt.toISOString(),
          }
        : null,
      versions: versions.map((v) => ({
        version: v.version,
        authorName: v.authorName,
        createdAt: v.createdAt.toISOString(),
      })),
      draft,
      editable: reason === null,
      readOnlyReason: reason,
    };
  }

  /** Save the next version on top of the one the officer started from; a stale base is 409. */
  async save(user: SessionUser, id: string, body: SaveCreditMemoRequest): Promise<CreditMemoView> {
    await this.tx.run(async (m) => {
      const c = await this.caseRepo.lockCase(m, id);
      if (!c || !canView(user, c)) throw notFound();
      const reason = readOnlyReason(user, c);
      if (reason) throw invalidState(reason);
      const latest = await this.repo.latestVersion(m, c.id);
      if (body.baseVersion !== latest) {
        throw new DomainError(
          409,
          ProblemCode.Conflict,
          `The credit memo was saved again since you opened it (now version ${latest}). Reload it, then add your changes.`,
        );
      }
      const version = latest + 1;
      await this.repo.insert(m, {
        caseId: c.id,
        version,
        sections: body.sections,
        authorId: user.id,
        authorName: user.fullName,
      });
      await this.activity.record(m, {
        caseId: c.id,
        actor: user,
        action: "CREDIT_MEMO_SAVED",
        summary: `Saved credit memo version ${version}.`,
        details: { version },
      });
    });
    return this.view(user, id);
  }
}
