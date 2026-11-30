import type { DataSource, QueryRunner } from "typeorm";

/**
 * Waiting for a concurrent request to reach a lock, without a fixed sleep. A sleep either
 * slows the suite or, on a loaded machine, ends before the request got there, so the "still
 * waiting" assertion after it passes without proving anything.
 */

/** Poll `check` every `everyMs` until it is true; throw naming `what` after `timeoutMs`. */
export async function waitFor(
  check: () => Promise<boolean> | boolean,
  what: string,
  { timeoutMs = 5_000, everyMs = 25 }: { timeoutMs?: number; everyMs?: number } = {},
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await check()) return;
    if (Date.now() >= deadline) throw new Error(`Timed out after ${timeoutMs} ms: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}

/** The Postgres backend pid of a connected query runner (the lock holder). */
export async function backendPid(holder: QueryRunner): Promise<number> {
  const [row] = (await holder.query("SELECT pg_backend_pid() AS pid")) as [{ pid: number }];
  return row.pid;
}

/**
 * Resolve once some backend is blocked by `holderPid`'s locks (row, share or advisory), as
 * Postgres itself reports it (pg_blocking_pids), so only a waiter behind this test's own holder
 * counts. `observer` must be a different connection from the holder.
 */
export async function waitUntilBlockedBy(
  observer: DataSource,
  holderPid: number,
  what: string,
  timeoutMs = 5_000,
): Promise<void> {
  await waitFor(
    async () => {
      const [row] = (await observer.query(
        "SELECT count(*) AS n FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))",
        [holderPid],
      )) as [{ n: string }];
      return Number(row.n) > 0;
    },
    `no backend became blocked by pid ${holderPid}: ${what} never reached the lock`,
    { timeoutMs },
  );
}
