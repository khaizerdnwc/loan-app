import type { DisclosureContent } from "@loan/core";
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
 * The disclosure statement exactly as the borrower acknowledged it (PRD CMP-002): written once,
 * in the signing transaction with its SIGNED activity event, and never regenerated: a signed
 * case shows this row. Insert-only (refuse_change row and TRUNCATE triggers), one per case
 * (unique), NO ACTION foreign key to the case.
 */
@Entity({ name: "disclosure_statement" })
@Index("UQ_disclosure_statement_case", ["caseId"], { unique: true })
export class DisclosureStatementEntity {
  @PrimaryGeneratedColumn("uuid", { primaryKeyConstraintName: "PK_disclosure_statement_id" })
  id!: string;

  @Column({ name: "case_id", type: "uuid" })
  caseId!: string;

  @ManyToOne(() => LoanCaseEntity, { onDelete: "NO ACTION" })
  @JoinColumn({ name: "case_id", foreignKeyConstraintName: "FK_disclosure_statement_case" })
  loanCase?: LoanCaseEntity;

  @Column({ type: "jsonb" })
  content!: DisclosureContent;

  /** SHA-256 of the content (disclosureHash): the statement the staff member's request acknowledged. */
  @Column({ name: "content_hash", type: "char", length: 64 })
  contentHash!: string;

  /** The staff member who recorded the borrower's acknowledgement, and their name then. */
  @Column({ name: "acknowledged_by", type: "varchar", length: 40 })
  acknowledgedBy!: string;

  @Column({ name: "acknowledged_by_name", type: "varchar", length: 120 })
  acknowledgedByName!: string;

  @CreateDateColumn({ name: "acknowledged_at", type: "timestamptz" })
  acknowledgedAt!: Date;
}
