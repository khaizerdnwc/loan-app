import { MIGRATIONS } from "@loan/base";
import type { CaseDetail } from "@loan/core";
import type { MigrationInterface } from "typeorm";
import {
  count,
  type Harness,
  resetData,
  setMode,
  startHarness,
  submitCase,
} from "./support/harness";

/**
 * Versioned, immutable document upload records (PRD DOC-006, DV-1..DV-4): every upload a
 * checklist document receives is kept as it arrived, even after the document is rejected and
 * asked for again.
 */
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});
afterEach(async () => {
  await h.ds.query("TRUNCATE sim.service_mode");
});

const COE = "CERTIFICATE_OF_EMPLOYMENT";

/** Joel, referred, with the certificate of employment requested. */
async function coeRequested(): Promise<CaseDetail> {
  const c = await submitCase(h, { applicantId: "APL-JOEL", amount: "200000.00", tenorMonths: 36 });
  return (
    await h
      .as("paolo")
      .post(`/cases/${c.id}/info-request`, {
        documents: [COE],
        message: "Please upload your certificate of employment.",
        dueInDays: 3,
      })
      .expect(200)
  ).body as CaseDetail;
}

const upload = (id: string) => h.as("paolo").post(`/cases/${id}/documents/${COE}/upload`);
const review = (id: string, body: object) =>
  h.as("paolo").post(`/cases/${id}/documents/${COE}/review`, body);
const askAgain = (id: string) =>
  h
    .as("paolo")
    .post(`/cases/${id}/info-request`, {
      documents: [COE],
      message: "Signed, please.",
      dueInDays: 5,
    })
    .expect(200);

interface VersionRow {
  attempt: number;
  upload_reference: string;
  file_name: string;
  content_type: string | null;
  size_bytes: number | null;
  pages: number | null;
  provider_mode: string;
  received_by: string | null;
}
const VERSION_SQL = `SELECT attempt, upload_reference, file_name, content_type, size_bytes, pages,
       provider_mode, received_by
  FROM case_document_version WHERE case_id = $1 ORDER BY attempt`;
const versions = async (caseId: string) =>
  (await h.ds.query(VERSION_SQL, [caseId])) as VersionRow[];

/** Postgres's error code for a failed query (P0001 is refuse_change). */
async function failure(sql: string, params: unknown[] = []): Promise<string | undefined> {
  try {
    await h.ds.query(sql, params);
  } catch (err) {
    return (err as { driverError?: { code?: string } }).driverError?.code;
  }
  return undefined;
}

const migration = () =>
  MIGRATIONS.map((M) => new M() as MigrationInterface).find(
    (m) => m.name === "CaseDocumentVersions1764300009003",
  ) as MigrationInterface;

describe("DV-4 the migration carries existing uploads over", () => {
  it("re-run on existing data, it gives each checklist line holding an upload one version at its attempt", async () => {
    // From empty tables: down() rightly refuses while any version outlives the checklist.
    await resetData(h.ds);
    const c = await coeRequested();
    await upload(c.id).expect(200);
    const kept = await versions(c.id);
    const qr = h.ds.createQueryRunner();
    await qr.connect();
    try {
      await qr.startTransaction();
      await migration().down(qr);
      await migration().up(qr);
      expect((await qr.query(VERSION_SQL, [c.id])) as VersionRow[]).toEqual(kept);
    } finally {
      // Never committed: the real table and its rows stay as they were.
      await qr.rollbackTransaction();
      await qr.release();
    }
    expect(await versions(c.id)).toEqual(kept);
  });

  it("over a line at attempt 2, it carries over one version at attempt 2, recorded by that attempt's uploader", async () => {
    const c = await coeRequested();
    const first = (await upload(c.id).expect(200)).body as CaseDetail;
    const firstRef = first.documents.find((d) => d.type === COE)?.upload?.reference as string;
    await review(c.id, { decision: "REJECTED", reason: "Unsigned by the employer." }).expect(200);
    await askAgain(c.id);
    const second = (await upload(c.id).expect(200)).body as CaseDetail;
    const secondRef = second.documents.find((d) => d.type === COE)?.upload?.reference as string;
    const qr = h.ds.createQueryRunner();
    await qr.connect();
    try {
      await qr.startTransaction();
      // The first upload's event made later and by someone else: the backfill must still take
      // the uploader of the line's own reference, not the latest DOCUMENT_RECEIVED.
      await qr.query("ALTER TABLE activity_event DISABLE TRIGGER activity_event_insert_only");
      await qr.query(
        `UPDATE activity_event SET actor_id = 'STF-EARLIER', created_at = now() + interval '1 hour'
          WHERE case_id = $1 AND action = 'DOCUMENT_RECEIVED' AND details->>'reference' = $2`,
        [c.id, firstRef],
      );
      await qr.query("ALTER TABLE activity_event ENABLE TRIGGER activity_event_insert_only");
      expect(
        Number(
          (
            await qr.query(
              `SELECT count(*) AS n FROM activity_event
                WHERE case_id = $1 AND action = 'DOCUMENT_RECEIVED'`,
              [c.id],
            )
          )[0].n,
        ),
      ).toBe(2);
      // As on the day of the migration: no versions table yet (down() would refuse here).
      await qr.query("DROP TABLE case_document_version");
      await migration().up(qr);
      const rebuilt = (await qr.query(VERSION_SQL, [c.id])) as VersionRow[];
      expect(rebuilt.map((v) => [v.attempt, v.upload_reference, v.received_by])).toEqual([
        [2, secondRef, "STF-PAOLO"],
      ]);
    } finally {
      await qr.rollbackTransaction();
      await qr.release();
    }
    expect((await versions(c.id)).map((v) => v.attempt)).toEqual([1, 2]);
  });
});

describe("DV-1 every upload is kept as it arrived", () => {
  it("an upload writes one version with its metadata in the upload's transaction; a refused upload writes none", async () => {
    const c = await coeRequested();
    await setMode(h, "DOCUMENT_INTAKE", "OUTAGE");
    await upload(c.id).expect(503);
    expect(await versions(c.id)).toEqual([]);
    await setMode(h, "DOCUMENT_INTAKE", "OK");

    const after = (await upload(c.id).expect(200)).body as CaseDetail;
    const doc = after.documents.find((d) => d.type === COE);
    expect(await versions(c.id)).toEqual([
      {
        attempt: 1,
        upload_reference: doc?.upload?.reference,
        file_name: doc?.upload?.fileName,
        content_type: doc?.upload?.contentType,
        size_bytes: doc?.upload?.sizeBytes,
        pages: doc?.upload?.pages,
        provider_mode: doc?.upload?.providerMode,
        received_by: "STF-PAOLO",
      },
    ]);
    // The current upload is not an earlier one.
    expect(doc?.earlierUploads).toEqual([]);
    // A second upload of a received document is refused and adds no version.
    await upload(c.id).expect(409);
    expect(await versions(c.id)).toHaveLength(1);
  });

  it("a rejected upload asked for again keeps its own record and the officer's reason beside the new one", async () => {
    const c = await coeRequested();
    const first = (await upload(c.id).expect(200)).body as CaseDetail;
    const firstRef = first.documents.find((d) => d.type === COE)?.upload?.reference as string;
    await review(c.id, { decision: "REJECTED", reason: "Unsigned by the employer." }).expect(200);
    const asked = (await askAgain(c.id)).body as CaseDetail;
    const waiting = asked.documents.find((d) => d.type === COE);
    // The checklist line is reset; the first upload is still shown, as an earlier one.
    expect(waiting).toMatchObject({ status: "REQUESTED", upload: null, review: null });
    expect(waiting?.earlierUploads).toEqual([
      {
        attempt: 1,
        reference: firstRef,
        fileName: expect.any(String),
        contentType: expect.any(String),
        sizeBytes: expect.any(Number),
        pages: expect.any(Number),
        receivedAt: expect.any(String),
        providerMode: "SIMULATED",
        receivedByName: "Paolo Tan",
        review: {
          decision: "REJECTED",
          byName: "Paolo Tan",
          at: expect.any(String),
          reason: "Unsigned by the employer.",
        },
      },
    ]);

    const second = (await upload(c.id).expect(200)).body as CaseDetail;
    const secondRef = second.documents.find((d) => d.type === COE)?.upload?.reference;
    expect(secondRef).not.toBe(firstRef);
    expect((await versions(c.id)).map((v) => [v.attempt, v.upload_reference])).toEqual([
      [1, firstRef],
      [2, secondRef],
    ]);
    const verified = (await review(c.id, { decision: "VERIFIED" }).expect(200)).body as CaseDetail;
    const coe = verified.documents.find((d) => d.type === COE);
    expect(coe?.status).toBe("VERIFIED");
    expect(coe?.earlierUploads.map((u) => [u.attempt, u.review?.decision])).toEqual([
      [1, "REJECTED"],
    ]);
    // The decision's event names the upload it judged, by reference and attempt.
    const [event] = await h.ds.query(
      `SELECT details FROM activity_event WHERE case_id = $1 AND action = 'DOCUMENT_VERIFIED'`,
      [c.id],
    );
    expect(event.details).toMatchObject({ reference: secondRef, attempt: 2 });
    const [rejected] = await h.ds.query(
      `SELECT details FROM activity_event WHERE case_id = $1 AND action = 'DOCUMENT_REJECTED'`,
      [c.id],
    );
    expect(rejected.details).toMatchObject({
      documentType: COE,
      reference: firstRef,
      attempt: 1,
      reason: "Unsigned by the employer.",
    });
  });
});

describe("DV-2 versions are immutable", () => {
  it("UPDATE, DELETE and TRUNCATE of a version are refused, and it stays as it was", async () => {
    const c = await coeRequested();
    await upload(c.id).expect(200);
    const before = await versions(c.id);
    expect(
      await failure("UPDATE case_document_version SET file_name = 'x.pdf' WHERE case_id = $1", [
        c.id,
      ]),
    ).toBe("P0001");
    expect(await failure("DELETE FROM case_document_version WHERE case_id = $1", [c.id])).toBe(
      "P0001",
    );
    expect(await failure("TRUNCATE case_document_version CASCADE")).toBe("P0001");
    expect(await versions(c.id)).toEqual(before);
  });
});

describe("DV-3 two uploads at once record one version", () => {
  it("both uploads wait on the case lock together; one is recorded, the other refused", async () => {
    const c = await coeRequested();
    // Hold the case row so both requests are past the provider call and waiting on the lock
    // at the same time before either can write.
    const qr = h.ds.createQueryRunner();
    await qr.connect();
    try {
      await qr.startTransaction();
      await qr.query("SELECT id FROM loan_case WHERE id = $1 FOR UPDATE", [c.id]);
      const both = Promise.all([upload(c.id).then((r) => r), upload(c.id).then((r) => r)]);
      let waiting = 0;
      for (let i = 0; i < 200 && waiting < 2; i++) {
        waiting = await count(
          h.ds,
          "SELECT count(*) AS n FROM pg_locks WHERE NOT granted AND locktype IN ('transactionid', 'tuple')",
        );
        if (waiting < 2) await new Promise((r) => setTimeout(r, 25));
      }
      expect(waiting).toBeGreaterThanOrEqual(2);
      await qr.commitTransaction();
      const results = await both;
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    } finally {
      if (qr.isTransactionActive) await qr.rollbackTransaction();
      await qr.release();
    }
    expect(await versions(c.id)).toHaveLength(1);
    expect(
      await count(
        h.ds,
        "SELECT count(*) AS n FROM activity_event WHERE case_id = $1 AND action = 'DOCUMENT_RECEIVED'",
        [c.id],
      ),
    ).toBe(1);
  });
});

describe("DV-4 the migration will not drop history", () => {
  it("down() refuses once a version is no longer held by the checklist", async () => {
    const c = await coeRequested();
    await upload(c.id).expect(200);
    await review(c.id, { decision: "REJECTED", reason: "Unsigned by the employer." }).expect(200);
    await askAgain(c.id);
    const qr = h.ds.createQueryRunner();
    await qr.connect();
    try {
      await qr.startTransaction();
      await expect(migration().down(qr)).rejects.toThrow(/no longer held by the checklist/);
    } finally {
      await qr.rollbackTransaction();
      await qr.release();
    }
    expect(await versions(c.id)).toHaveLength(1);
  });
});
