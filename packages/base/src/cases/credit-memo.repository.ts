import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, type EntityManager } from "typeorm";
import { CreditMemoVersionEntity } from "./entities/credit-memo-version.entity";

/** A case's credit memo versions (PRD WF-008): read them, or add the next one. */
@Injectable()
export class CreditMemoRepository {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  /** Every version, newest first (a case has a handful; no cap, so nothing is filtered after one). */
  versions(caseId: string): Promise<CreditMemoVersionEntity[]> {
    return this.ds.getRepository(CreditMemoVersionEntity).find({
      where: { caseId },
      order: { version: "DESC" },
    });
  }

  /** The newest version number (0 before the first save), read under the caller's case lock. */
  async latestVersion(m: EntityManager, caseId: string): Promise<number> {
    const [row] = (await m.query(
      "SELECT coalesce(max(version), 0)::int AS v FROM credit_memo_version WHERE case_id = $1",
      [caseId],
    )) as [{ v: number }];
    return row.v;
  }

  /** An INSERT, never save(): the table is insert-only. */
  async insert(m: EntityManager, row: Partial<CreditMemoVersionEntity>): Promise<void> {
    await m.getRepository(CreditMemoVersionEntity).insert(row);
  }
}
