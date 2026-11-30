import { dataSourceOptions, openDataSource } from "@loan/base";
import type { DataSource } from "typeorm";
import type { Env } from "./config/env";

type DbEnv = Pick<
  Env,
  | "DATABASE_URL"
  | "MIGRATE_ON_BOOT"
  | "MIGRATION_LOCK_TIMEOUT_MS"
  | "DB_STATEMENT_TIMEOUT_MS"
  | "DB_LOCK_TIMEOUT_MS"
  | "DB_IDLE_TX_TIMEOUT_MS"
>;

/** The API pool's options: the database plus the Postgres session timeouts (DB-1). */
export function apiDataSourceOptions(e: DbEnv) {
  return dataSourceOptions(e.DATABASE_URL, {
    statementMs: e.DB_STATEMENT_TIMEOUT_MS,
    lockMs: e.DB_LOCK_TIMEOUT_MS,
    idleInTransactionMs: e.DB_IDLE_TX_TIMEOUT_MS,
  });
}

/**
 * Open the API's DataSource. With MIGRATE_ON_BOOT, pending migrations run first under the
 * advisory lock, on their own short-lived connection built without the session timeouts, so a
 * long migration or backfill is never cancelled; the pool then opens with them.
 */
export function openApiDataSource(e: DbEnv): Promise<DataSource> {
  return openDataSource(
    apiDataSourceOptions(e),
    e.MIGRATE_ON_BOOT,
    { timeoutMs: e.MIGRATION_LOCK_TIMEOUT_MS },
    dataSourceOptions(e.DATABASE_URL),
  );
}
