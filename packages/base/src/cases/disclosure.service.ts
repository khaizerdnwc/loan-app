import {
  CORE_BANKING,
  type CoreBanking,
  isProviderUnavailable,
  type LoanTerms,
  type Quote,
} from "@loan/contracts";
import {
  CaseStatus,
  type DisclosureContent,
  type DisclosureStatementView,
  ProblemCode,
} from "@loan/core";
import { Inject, Injectable } from "@nestjs/common";
import type { EntityManager } from "typeorm";
import type { SessionUser } from "../auth/session";
import { approvedTerms, buildDisclosure, disclosureHash } from "./disclosure";
import { DisclosureRepository } from "./disclosure.repository";
import { DomainError, invalidState, notFound } from "./domain-error";
import type { LoanCaseEntity } from "./entities/loan-case.entity";

/** A statement generated for an offer, with what it was generated from. */
export interface GeneratedDisclosure {
  content: DisclosureContent;
  hash: string;
  terms: LoanTerms;
  quote: Quote;
}

/**
 * The disclosure statement (PRD CMP-002). While an offer waits for signature it is generated
 * from the approved terms and core banking's quote (no transaction, no lock: a provider call);
 * at signing, the statement the borrower acknowledged is stored, and from then on the case
 * shows that row, never a regeneration.
 */
@Injectable()
export class DisclosureService {
  constructor(
    private readonly repo: DisclosureRepository,
    @Inject(CORE_BANKING) private readonly core: CoreBanking,
  ) {}

  /** Generate the statement for an offer's approved terms; core down is a readable 503. */
  async generate(c: LoanCaseEntity): Promise<GeneratedDisclosure> {
    const terms = approvedTerms(c);
    if (!terms)
      throw invalidState("There is no disclosure statement before the offer is approved.");
    let quote: Quote;
    try {
      quote = await this.core.quote(terms);
    } catch (err) {
      if (isProviderUnavailable(err)) {
        throw new DomainError(
          503,
          ProblemCode.ProviderUnavailable,
          "Core banking could not prepare the disclosure statement. Try again shortly; the offer stays open.",
        );
      }
      throw err;
    }
    const content = buildDisclosure(c, terms, quote);
    return { content, hash: disclosureHash(content), terms, quote };
  }

  /** The statement a case shows: the acknowledged one once signed, else the offer's. */
  async forCase(c: LoanCaseEntity): Promise<DisclosureStatementView> {
    const stored = await this.repo.stored(c.id);
    if (stored) {
      return {
        content: stored.content,
        hash: stored.contentHash,
        acknowledged: {
          byName: stored.acknowledgedByName,
          at: stored.acknowledgedAt.toISOString(),
        },
      };
    }
    if (c.status === CaseStatus.Offer) {
      const g = await this.generate(c);
      return { content: g.content, hash: g.hash, acknowledged: null };
    }
    if (approvedTerms(c) && c.signatureEnvelopeId) {
      throw notFound("disclosure statement recorded for this case");
    }
    throw invalidState("There is no disclosure statement before the offer is approved.");
  }

  /** Store the acknowledged statement, in the caller's (signing) transaction. */
  async record(
    m: EntityManager,
    c: LoanCaseEntity,
    content: DisclosureContent,
    hash: string,
    user: SessionUser,
  ): Promise<void> {
    await this.repo.insert(m, {
      caseId: c.id,
      content,
      contentHash: hash,
      acknowledgedBy: user.id,
      acknowledgedByName: user.fullName,
    });
  }
}
