import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";

/**
 * The readiness probe's two reads (GET /health/ready). Read-only: it never creates the
 * migrations table (TypeORM's showMigrations() would) and touches no lending table.
 */
@Injectable()
export class HealthRepository {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  /** The database answers a trivial query. */
  async ping(): Promise<void> {
    await this.ds.query("SELECT 1");
  }

  /**
   * Whether a migration listed in code has not been applied yet: no migrations table at all,
   * or a listed migration's name missing from it.
   */
  async pendingMigrations(): Promise<boolean> {
    const [table] = (await this.ds.query(
      "SELECT to_regclass('public.migrations') IS NOT NULL AS present",
    )) as { present: boolean }[];
    if (!table?.present) return true;
    const rows = (await this.ds.query("SELECT name FROM migrations")) as { name: string }[];
    const applied = new Set(rows.map((r) => r.name));
    return this.ds.migrations.some((m) => !applied.has(m.name ?? m.constructor.name));
  }
}
