import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Versioned, immutable document upload records (PRD DOC-006).
 *
 * - `case_document_version`: one row per upload a checklist document received, insert-only
 *   (refuse_change on UPDATE or DELETE, and on TRUNCATE), one per document and attempt
 *   (unique), with NO ACTION foreign keys to the case and to the checklist line.
 * - Backfill: each existing checklist line that holds an upload today (reference, file name,
 *   received time and provider mode all set) gets one version, at the line's current attempt,
 *   with the same metadata. Who recorded it is read from the line's DOCUMENT_RECEIVED activity
 *   event (matched by the upload reference), or left null when there is none. An upload an
 *   earlier attempt held was already cleared from the line by a re-request, so it has no version;
 *   its activity events still name it. Nothing existing is altered: the backfill only inserts.
 * - down() refuses once a version exists that the checklist no longer holds (an upload that
 *   was rejected and asked for again). Why: the checklist line was reset by the re-request, so
 *   this table is then the only record of that upload's metadata, and dropping it would destroy
 *   history the insert-only design exists to keep. Where the checklist still holds every
 *   version (an empty or freshly backfilled database), down() runs. Nothing in the gate or the
 *   harness reverts this migration: `verify --only db` migrates from empty, checks drift and
 *   seeds twice; the integration harness re-migrates a fresh database; the only test that calls
 *   a down() (approval-matrix-migration.e2e-spec.ts) reverts 1764300001002, not this one, and
 *   this file's own DV-4 tests run down() inside transactions that are always rolled back.
 */
export class CaseDocumentVersions1764300009003 implements MigrationInterface {
  name = "CaseDocumentVersions1764300009003";

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "case_document_version" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "case_id" uuid NOT NULL,
      "case_document_id" uuid NOT NULL,
      "document_type" character varying(40) NOT NULL,
      "attempt" integer NOT NULL,
      "upload_reference" character varying(40) NOT NULL,
      "file_name" character varying(120) NOT NULL,
      "content_type" character varying(60),
      "size_bytes" integer,
      "pages" integer,
      "received_at" TIMESTAMP WITH TIME ZONE NOT NULL,
      "provider_mode" character varying(20) NOT NULL,
      "received_by" character varying(40),
      "recorded_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_case_document_version_id" PRIMARY KEY ("id"),
      CONSTRAINT "FK_case_document_version_case" FOREIGN KEY ("case_id")
        REFERENCES "loan_case"("id") ON DELETE NO ACTION ON UPDATE NO ACTION,
      CONSTRAINT "FK_case_document_version_document" FOREIGN KEY ("case_document_id")
        REFERENCES "case_document"("id") ON DELETE NO ACTION ON UPDATE NO ACTION)`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_case_document_version_attempt" ON "case_document_version" ("case_document_id", "attempt")`,
    );
    await q.query(
      `CREATE INDEX "IDX_case_document_version_case" ON "case_document_version" ("case_id")`,
    );
    await q.query(`INSERT INTO "case_document_version"
        ("case_id", "case_document_id", "document_type", "attempt", "upload_reference",
         "file_name", "content_type", "size_bytes", "pages", "received_at", "provider_mode",
         "received_by")
      SELECT d.case_id, d.id, d.document_type, d.attempt, d.upload_reference, d.file_name,
             d.content_type, d.size_bytes, d.pages, d.received_at, d.provider_mode,
             (SELECT e.actor_id FROM activity_event e
               WHERE e.case_id = d.case_id AND e.action = 'DOCUMENT_RECEIVED'
                 AND e.details->>'reference' = d.upload_reference
               ORDER BY e.created_at DESC LIMIT 1)
        FROM case_document d
       WHERE d.upload_reference IS NOT NULL AND d.file_name IS NOT NULL
         AND d.received_at IS NOT NULL AND d.provider_mode IS NOT NULL`);
    await q.query(`CREATE TRIGGER case_document_version_insert_only
      BEFORE UPDATE OR DELETE ON case_document_version
      FOR EACH ROW EXECUTE FUNCTION refuse_change()`);
    // TRUNCATE empties a table without touching a row, so the row trigger cannot see it.
    await q.query(`CREATE TRIGGER case_document_version_no_truncate
      BEFORE TRUNCATE ON "case_document_version"
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_change()`);
  }

  async down(q: QueryRunner): Promise<void> {
    const [{ n }] = (await q.query(
      `SELECT count(*)::int AS n FROM case_document_version v
        WHERE NOT EXISTS (SELECT 1 FROM case_document d
                           WHERE d.id = v.case_document_id AND d.attempt = v.attempt
                             AND d.upload_reference = v.upload_reference)`,
    )) as [{ n: number }];
    if (n > 0) {
      throw new Error(
        `Refusing to revert CaseDocumentVersions1764300009003: ${n} upload version(s) are no longer held by the checklist, and dropping the table would lose them.`,
      );
    }
    await q.query("DROP TRIGGER case_document_version_no_truncate ON case_document_version");
    await q.query("DROP TRIGGER case_document_version_insert_only ON case_document_version");
    await q.query(`DROP INDEX "IDX_case_document_version_case"`);
    await q.query(`DROP INDEX "UQ_case_document_version_attempt"`);
    await q.query(`DROP TABLE "case_document_version"`);
  }
}
