import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Credit memo versions (PRD WF-008).
 *
 * - `credit_memo_version`: one row per saved version of a case's memo (unique per case and
 *   version), insert-only (refuse_change on UPDATE or DELETE, and on TRUNCATE), with a NO ACTION
 *   foreign key to the case. New table only: nothing existing is altered, nothing backfilled.
 * - down() refuses once a version exists: the versions are the only record of the officers'
 *   assessments, and the insert-only design exists to keep them. On an empty table it runs.
 */
export class CreditMemos1764300002005 implements MigrationInterface {
  name = "CreditMemos1764300002005";

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "credit_memo_version" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "case_id" uuid NOT NULL,
      "version" integer NOT NULL,
      "sections" jsonb NOT NULL,
      "author_id" character varying(40) NOT NULL,
      "author_name" character varying(120) NOT NULL,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_credit_memo_version_id" PRIMARY KEY ("id"),
      CONSTRAINT "FK_credit_memo_version_case" FOREIGN KEY ("case_id")
        REFERENCES "loan_case"("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_credit_memo_version_case_version" ON "credit_memo_version" ("case_id", "version")`,
    );
    await q.query(`CREATE TRIGGER credit_memo_version_insert_only
      BEFORE UPDATE OR DELETE ON credit_memo_version
      FOR EACH ROW EXECUTE FUNCTION refuse_change()`);
    // TRUNCATE empties a table without touching a row, so the row trigger cannot see it.
    await q.query(`CREATE TRIGGER credit_memo_version_no_truncate
      BEFORE TRUNCATE ON "credit_memo_version"
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_change()`);
  }

  async down(q: QueryRunner): Promise<void> {
    const [{ n }] = (await q.query(`SELECT count(*)::int AS n FROM credit_memo_version`)) as [
      { n: number },
    ];
    if (n > 0) {
      throw new Error(
        `Cannot revert CreditMemos: ${n} saved credit memo version(s) would be lost. Reset the demo database instead.`,
      );
    }
    await q.query(`DROP TRIGGER credit_memo_version_no_truncate ON "credit_memo_version"`);
    await q.query(`DROP TRIGGER credit_memo_version_insert_only ON "credit_memo_version"`);
    await q.query(`DROP INDEX "public"."UQ_credit_memo_version_case_version"`);
    await q.query(`DROP TABLE "credit_memo_version"`);
  }
}
