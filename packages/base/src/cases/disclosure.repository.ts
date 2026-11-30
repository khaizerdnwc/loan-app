import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, type EntityManager } from "typeorm";
import { DisclosureStatementEntity } from "./entities/disclosure-statement.entity";

/** The acknowledged disclosure statements (PRD CMP-002): read one, or insert one at signing. */
@Injectable()
export class DisclosureRepository {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  stored(caseId: string): Promise<DisclosureStatementEntity | null> {
    return this.ds.getRepository(DisclosureStatementEntity).findOneBy({ caseId });
  }

  async insert(m: EntityManager, row: Partial<DisclosureStatementEntity>): Promise<void> {
    await m.getRepository(DisclosureStatementEntity).insert(row);
  }
}
