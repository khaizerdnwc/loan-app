import { Logger } from "@nestjs/common";
import { DataSource, type DataSourceOptions, type Migration, type QueryRunner } from "typeorm";

/**
 * The Postgres advisory lock key that serialises migrations (an arbitrary constant, unique to
 * this application). Every process that migrates this database takes it first.
 */
export const MIGRATION_LOCK_KEY = "7643000090";

/** How long a migrator waits for another to finish before giving up (5 minutes). */
export const DEFAULT_MIGRATION_LOCK_TIMEOUT_MS = 300_000;

export interface MigrationLockOptions {
  /** Give up, with an error, if the lock is not free within this many milliseconds. */
  timeoutMs?: number;
  /** How often to try the lock while another process holds it. */
  pollMs?: number;
  logger?: Pick<Logger, "log" | "warn" | "error">;
}

/**
 * Apply pending migrations while holding a session-level Postgres advisory lock, so several
 * API replicas starting at once with MIGRATE_ON_BOOT (or a replica and `db:migrate`) run them
 * one after another: the first applies them, the rest wait, then find nothing pending.
 * Without it, two processes can both see a migration as pending and the second fails part way.
 *
 * The lock is held on its own connection for the whole run (the migrations use others). It
 * is taken with pg_try_advisory_lock in a poll, so a waiter gives up after `timeoutMs`
 * instead of hanging behind a stuck holder. It is released by unlock or, if the process
 * dies, when that connection closes. Releasing never throws: a failed or refused unlock is
 * logged, so it can never replace the migrations' own result or error.
 */
export async function runMigrationsLocked(
  ds: DataSource,
  options: MigrationLockOptions = {},
): Promise<Migration[]> {
  const {
    timeoutMs = DEFAULT_MIGRATION_LOCK_TIMEOUT_MS,
    pollMs = 500,
    logger = new Logger("migrations"),
  } = options;
  const lock = ds.createQueryRunner();
  await lock.connect();
  try {
    await acquire(lock, timeoutMs, pollMs, logger);
    try {
      // Names only (TypeORM's own logging is off): which migrations will run, and on failure
      // the first one still pending, so a failed deploy is diagnosable without any value.
      const pending = await pendingMigrationNames(ds);
      if (pending.length) logger.log(`pending migrations: ${pending.join(", ")}`);
      try {
        return await ds.runMigrations({ transaction: "each" });
      } catch (err) {
        const [failed] = await pendingMigrationNames(ds);
        logger.error(`migration failed: ${failed ?? "unknown"}`);
        throw err;
      }
    } finally {
      await release(lock, logger);
    }
  } finally {
    await lock.release();
  }
}

/** A migration name's trailing timestamp (`FeatureFlags1764300009001` → 1764300009001). */
const timestampOf = (name: string) =>
  Number(/(\d{13})$/.exec(name)?.[1] ?? Number.MAX_SAFE_INTEGER);

/**
 * The listed migrations not yet recorded, oldest timestamp first (the order TypeORM runs
 * them), read without writing (no migrations table yet means all of them). Best effort: a
 * diagnostic, so a failure to read returns [] instead of replacing the migrations' own result.
 */
async function pendingMigrationNames(ds: DataSource): Promise<string[]> {
  try {
    const listed = (ds.migrations ?? [])
      .map((m) => m.name ?? m.constructor.name)
      .sort((a, b) => timestampOf(a) - timestampOf(b));
    const [table] = (await ds.query(
      "SELECT to_regclass('public.migrations') IS NOT NULL AS present",
    )) as { present: boolean }[];
    if (!table?.present) return listed;
    const rows = (await ds.query("SELECT name FROM migrations")) as { name: string }[];
    const applied = new Set(rows.map((r) => r.name));
    return listed.filter((n) => !applied.has(n));
  } catch {
    return [];
  }
}

async function acquire(
  lock: QueryRunner,
  timeoutMs: number,
  pollMs: number,
  logger: Pick<Logger, "log">,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let waiting = false;
  for (;;) {
    const [row] = (await lock.query("SELECT pg_try_advisory_lock($1::bigint) AS locked", [
      MIGRATION_LOCK_KEY,
    ])) as { locked: boolean }[];
    if (row?.locked) return;
    if (Date.now() + pollMs > deadline) {
      throw new Error(
        `Migration lock not free after ${timeoutMs} ms: another process is still migrating this database. Nothing was migrated.`,
      );
    }
    if (!waiting) {
      logger.log("Another process holds the migration lock; waiting for it to finish.");
      waiting = true;
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

async function release(lock: QueryRunner, logger: Pick<Logger, "warn" | "error">): Promise<void> {
  try {
    const [row] = (await lock.query("SELECT pg_advisory_unlock($1::bigint) AS released", [
      MIGRATION_LOCK_KEY,
    ])) as { released: boolean }[];
    if (!row?.released) {
      logger.error(
        "The migration lock was not held when releasing it: another migrator may have run at the same time. Check the migrations table.",
      );
    }
  } catch (err) {
    // The connection is gone, which also frees the session lock.
    logger.warn(
      `Could not release the migration lock (${err instanceof Error ? err.message : String(err)}); it is freed when the connection closes.`,
    );
  }
}

/**
 * Open a DataSource and, when `migrate` is set, apply pending migrations under the lock first.
 * The API's TypeOrmModule uses this as its data source factory (MIGRATE_ON_BOOT).
 *
 * With `migrateWith`, the migrations run on a short-lived DataSource built from those options
 * (the API passes its options without session timeouts, so a slow migration or backfill is never
 * cancelled by statement_timeout or lock_timeout), which is closed before the returned DataSource
 * (with `options`, timeouts included) is opened. Without it, both use `options`.
 */
export async function openDataSource(
  options: DataSourceOptions,
  migrate: boolean,
  lockOptions: MigrationLockOptions = {},
  migrateWith?: DataSourceOptions,
): Promise<DataSource> {
  if (migrate && migrateWith) {
    const migrator = await new DataSource({ ...migrateWith, migrationsRun: false }).initialize();
    try {
      await runMigrationsLocked(migrator, lockOptions);
    } finally {
      await migrator.destroy();
    }
    return new DataSource({ ...options, migrationsRun: false }).initialize();
  }
  const ds = await new DataSource({ ...options, migrationsRun: false }).initialize();
  if (migrate) {
    try {
      await runMigrationsLocked(ds, lockOptions);
    } catch (err) {
      await ds.destroy();
      throw err;
    }
  }
  return ds;
}
