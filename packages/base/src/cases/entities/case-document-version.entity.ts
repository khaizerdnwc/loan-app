import type { DocumentType, ProviderMode } from "@loan/core";
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { CaseDocumentEntity } from "./case-document.entity";
import { LoanCaseEntity } from "./loan-case.entity";

/**
 * One upload of a checklist document, as received (PRD DOC-006: versioned, immutable document
 * records). The checklist line (`case_document`) is the document's current state and is reset
 * when a rejected document is asked for again; each upload it ever held stays here. Insert-only
 * (refuse_change row and TRUNCATE triggers): written once, in the upload's own transaction under
 * the case lock, with its activity event. One per document and attempt (unique), so a second
 * upload of the same attempt cannot add a version. The officer's verification or rejection of
 * a version is its activity event (`DOCUMENT_VERIFIED` / `DOCUMENT_REJECTED`, keyed by the
 * upload reference), not a column here: the decision comes after the row is written.
 * Metadata only: the uploads are simulated and no file is stored.
 */
@Entity({ name: "case_document_version" })
@Index("UQ_case_document_version_attempt", ["caseDocumentId", "attempt"], { unique: true })
@Index("IDX_case_document_version_case", ["caseId"])
export class CaseDocumentVersionEntity {
  @PrimaryGeneratedColumn("uuid", { primaryKeyConstraintName: "PK_case_document_version_id" })
  id!: string;

  @Column({ name: "case_id", type: "uuid" })
  caseId!: string;

  @ManyToOne(() => LoanCaseEntity, { onDelete: "NO ACTION" })
  @JoinColumn({ name: "case_id", foreignKeyConstraintName: "FK_case_document_version_case" })
  loanCase?: LoanCaseEntity;

  @Column({ name: "case_document_id", type: "uuid" })
  caseDocumentId!: string;

  @ManyToOne(() => CaseDocumentEntity, { onDelete: "NO ACTION" })
  @JoinColumn({
    name: "case_document_id",
    foreignKeyConstraintName: "FK_case_document_version_document",
  })
  caseDocument?: CaseDocumentEntity;

  @Column({ name: "document_type", type: "varchar", length: 40 })
  documentType!: DocumentType;

  /** The checklist line's attempt when this upload arrived (1 for the first request). */
  @Column({ type: "integer" })
  attempt!: number;

  @Column({ name: "upload_reference", type: "varchar", length: 40 })
  uploadReference!: string;

  @Column({ name: "file_name", type: "varchar", length: 120 })
  fileName!: string;

  @Column({ name: "content_type", type: "varchar", length: 60, nullable: true })
  contentType!: string | null;

  @Column({ name: "size_bytes", type: "integer", nullable: true })
  sizeBytes!: number | null;

  @Column({ type: "integer", nullable: true })
  pages!: number | null;

  @Column({ name: "received_at", type: "timestamptz" })
  receivedAt!: Date;

  /** The simulated upload service's mode when it answered. */
  @Column({ name: "provider_mode", type: "varchar", length: 20 })
  providerMode!: ProviderMode;

  /** Who recorded the upload; null only for a version backfilled with no matching event. */
  @Column({ name: "received_by", type: "varchar", length: 40, nullable: true })
  receivedBy!: string | null;

  @CreateDateColumn({ name: "recorded_at", type: "timestamptz" })
  recordedAt!: Date;
}
