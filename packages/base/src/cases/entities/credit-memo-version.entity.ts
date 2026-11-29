import type { CreditMemoSections } from "@loan/core";
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { LoanCaseEntity } from "./loan-case.entity";

/**
 * One saved version of a case's credit memo (PRD WF-008). Insert-only (refuse_change row and
 * TRUNCATE triggers): each save adds the next version, written under the case lock with its
 * CREDIT_MEMO_SAVED activity event, so earlier versions are kept as written. One row per case
 * and version (unique), NO ACTION foreign key to the case.
 */
@Entity({ name: "credit_memo_version" })
@Index("UQ_credit_memo_version_case_version", ["caseId", "version"], { unique: true })
export class CreditMemoVersionEntity {
  @PrimaryGeneratedColumn("uuid", { primaryKeyConstraintName: "PK_credit_memo_version_id" })
  id!: string;

  @Column({ name: "case_id", type: "uuid" })
  caseId!: string;

  @ManyToOne(() => LoanCaseEntity, { onDelete: "NO ACTION" })
  @JoinColumn({ name: "case_id", foreignKeyConstraintName: "FK_credit_memo_version_case" })
  loanCase?: LoanCaseEntity;

  /** 1 for the first save, then one more each time. */
  @Column({ type: "integer" })
  version!: number;

  @Column({ type: "jsonb" })
  sections!: CreditMemoSections;

  @Column({ name: "author_id", type: "varchar", length: 40 })
  authorId!: string;

  @Column({ name: "author_name", type: "varchar", length: 120 })
  authorName!: string;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}
