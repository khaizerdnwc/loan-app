import type { CounterScanKind, Money, ProviderMode } from "@loan/core";
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { moneyColumn } from "../../database/money.transformer";
import { ApplicantEntity } from "./applicant.entity";

/**
 * OCR's reading of a document scanned at the counter while a walk-in is captured (PRD F3,
 * DOC-002): a government ID (identity) or a payslip (employer, monthly income). Simulated, of a
 * synthetic document; no image is stored. The capture that uses it takes its identity or
 * verified income from here, never from the request, and records which applicant it fed: a
 * scan feeds one capture, by the officer who scanned it (re-checked under the scan's row lock).
 */
@Entity({ name: "counter_scan" })
@Index("IDX_counter_scan_applicant", ["applicantId"])
export class CounterScanEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  /** The OCR provider's reference for the reading, e.g. OCR-S-1A2B3C4D. */
  @Column({ type: "varchar", length: 40 })
  reference!: string;

  @Column({ type: "varchar", length: 20 })
  kind!: CounterScanKind;

  @Column({ name: "full_name", type: "varchar", length: 120, nullable: true })
  fullName!: string | null;

  @Column({ name: "birth_date", type: "date", nullable: true })
  birthDate!: string | null;

  @Column({ name: "government_id_last4", type: "varchar", length: 4, nullable: true })
  governmentIdLast4!: string | null;

  @Column({ type: "varchar", length: 160, nullable: true })
  employer!: string | null;

  @Column(moneyColumn({ name: "monthly_income", nullable: true }))
  monthlyIncome!: Money | null;

  @Column({ name: "provider_mode", type: "varchar", length: 20 })
  providerMode!: ProviderMode;

  @Column({ name: "scanned_by", type: "varchar", length: 40 })
  scannedBy!: string;

  @CreateDateColumn({ name: "scanned_at", type: "timestamptz" })
  scannedAt!: Date;

  /** The applicant the scan fed, once a capture used it (one capture per scan). */
  @Column({ name: "applicant_id", type: "varchar", length: 40, nullable: true })
  applicantId!: string | null;

  @ManyToOne(() => ApplicantEntity, { onDelete: "NO ACTION" })
  @JoinColumn({ name: "applicant_id", foreignKeyConstraintName: "FK_counter_scan_applicant" })
  applicant?: ApplicantEntity | null;
}
