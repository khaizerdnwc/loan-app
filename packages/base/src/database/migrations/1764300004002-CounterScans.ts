import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * OCR at the counter (PRD F3, DOC-002): `counter_scan`, the simulated OCR reading of a
 * government ID or payslip scanned while a walk-in is captured (identity, employer, income; no
 * image), and the applicant it fed once a capture used it. A new table only: nothing existing is
 * altered or backfilled. Not insert-only (the capture sets `applicant_id` once, under a row
 * lock), so it has no refuse_change triggers. down() drops it.
 */
export class CounterScans1764300004002 implements MigrationInterface {
  name = "CounterScans1764300004002";

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "counter_scan" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "reference" character varying(40) NOT NULL,
      "kind" character varying(20) NOT NULL,
      "full_name" character varying(120),
      "birth_date" date,
      "government_id_last4" character varying(4),
      "employer" character varying(160),
      "monthly_income" numeric(14,2),
      "provider_mode" character varying(20) NOT NULL,
      "scanned_by" character varying(40) NOT NULL,
      "scanned_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "applicant_id" character varying(40),
      CONSTRAINT "PK_counter_scan_id" PRIMARY KEY ("id"),
      CONSTRAINT "FK_counter_scan_applicant" FOREIGN KEY ("applicant_id")
        REFERENCES "applicant"("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`);
    await q.query(`CREATE INDEX "IDX_counter_scan_applicant" ON "counter_scan" ("applicant_id")`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "public"."IDX_counter_scan_applicant"`);
    await q.query(`DROP TABLE "counter_scan"`);
  }
}
