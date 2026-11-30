import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * The disclosure statement as acknowledged at signing (PRD CMP-002).
 *
 * - `disclosure_statement`: one row per case (unique), written in the signing transaction,
 *   insert-only (refuse_change on UPDATE or DELETE, and on TRUNCATE), with a NO ACTION foreign
 *   key to the case. New table only: nothing existing is altered and nothing is backfilled
 *   (cases signed before this have no statement, and the case page says so).
 * - down() refuses once a statement exists: it is the only record of what the borrower
 *   acknowledged, and the insert-only design exists to keep it. On an empty table it runs.
 */
export class DisclosureStatements1764300002004 implements MigrationInterface {
  name = "DisclosureStatements1764300002004";

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "disclosure_statement" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "case_id" uuid NOT NULL,
      "content" jsonb NOT NULL,
      "content_hash" character(64) NOT NULL,
      "acknowledged_by" character varying(40) NOT NULL,
      "acknowledged_by_name" character varying(120) NOT NULL,
      "acknowledged_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_disclosure_statement_id" PRIMARY KEY ("id"),
      CONSTRAINT "FK_disclosure_statement_case" FOREIGN KEY ("case_id")
        REFERENCES "loan_case"("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_disclosure_statement_case" ON "disclosure_statement" ("case_id")`,
    );
    await q.query(`CREATE TRIGGER disclosure_statement_insert_only
      BEFORE UPDATE OR DELETE ON disclosure_statement
      FOR EACH ROW EXECUTE FUNCTION refuse_change()`);
    // TRUNCATE empties a table without touching a row, so the row trigger cannot see it.
    await q.query(`CREATE TRIGGER disclosure_statement_no_truncate
      BEFORE TRUNCATE ON "disclosure_statement"
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_change()`);
  }

  async down(q: QueryRunner): Promise<void> {
    const [{ n }] = (await q.query(`SELECT count(*)::int AS n FROM disclosure_statement`)) as [
      { n: number },
    ];
    if (n > 0) {
      throw new Error(
        `Cannot revert DisclosureStatements: ${n} acknowledged disclosure statement(s) would be lost. Reset the demo database instead.`,
      );
    }
    await q.query(`DROP TRIGGER disclosure_statement_no_truncate ON "disclosure_statement"`);
    await q.query(`DROP TRIGGER disclosure_statement_insert_only ON "disclosure_statement"`);
    await q.query(`DROP INDEX "public"."UQ_disclosure_statement_case"`);
    await q.query(`DROP TABLE "disclosure_statement"`);
  }
}
