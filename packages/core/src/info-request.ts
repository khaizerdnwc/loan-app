/**
 * Whether a request for information is past its due date (PRD WF-007). The one definition: the
 * API computes `infoRequestOverdue` with it and the screens show that flag. The due date is a
 * Philippine calendar date (YYYY-MM-DD, UTC+8, no daylight saving) and the request is overdue
 * from the day after it: on the due date itself the borrower still has time. `now` is always
 * passed in, so the boundary is tested with explicit instants. Shown only; nothing enforces it.
 */
export function isOverdue(dueOn: string, now: Date): boolean {
  const today = new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
  return dueOn < today;
}
