"use client";

import type { StaffNotificationList, StaffNotificationView } from "@loan/core";
import { Button, Callout, cn, EmptyState, formatDateTime, Icon, useToast } from "@loan/ui";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { Resource } from "@/lib/use-api";

/** How many of the newest alerts the quick panel lists; the rest are on Notifications. */
export const ALERTS_PANEL_LIMIT = 8;

/** Where an alert leads: its case, or the Notifications page for one with no case. */
export function alertTarget(n: StaffNotificationView): string {
  return n.caseId ? `/cases/${n.caseId}` : "/notifications";
}

/**
 * The top bar's bell and its quick alerts panel (R9, UX-15). A disclosure, like the user menu:
 * the bell is a `<button>` with `aria-expanded` and `aria-controls` (no `aria-haspopup`, which
 * would announce a menu), the panel follows it in the DOM so Tab moves into it, and Escape or a
 * click outside closes it with focus back on the bell (tabbing out of it closes it and leaves
 * focus where it went).
 *
 * The bell's name carries the count ("Alerts, 2 unread"; "Alerts" until it is known) and never
 * holds the nav link's "Notifications": the browser journeys find that link by name, unscoped.
 * The panel reads the shell's own `GET /notifications` (read again each time it opens; the
 * server is the source of truth) and lists the newest alerts, an unread one marked by a dot,
 * bold text and a screen-reader "Unread:", each saying its audience ("For your role", "For
 * you") and, once a role alert is read, who read it. Choosing one marks it read through the
 * existing `POST /notifications/:id/read` (when unread; an unread role alert says beforehand
 * that opening reads it for everyone in the role), refreshes the bell and the Notifications
 * page through `onChanged`, puts focus back on the bell and opens its case (Notifications when
 * it has none; nothing more when that is the page already shown). A failed read offers "Try
 * again". Under 860px the panel spans the viewport below the top bar, so it never runs
 * off-screen.
 */
export function AlertsBell({
  alerts,
  onChanged,
}: {
  alerts: Resource<StaffNotificationList>;
  /** Re-read the alerts everywhere they show (the bell, the sidebar badge, Notifications). */
  onChanged: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const panelId = useId();
  const titleId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { data, error, loading, reload } = alerts;
  const unread = data?.unread ?? 0;
  const latest = data?.items.slice(0, ALERTS_PANEL_LIMIT) ?? [];
  const bellName = data ? `Alerts, ${unread} unread` : "Alerts";

  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    // A click outside closes it. Focus goes back to the bell once the click has settled,
    // unless the click put it on something else focusable (the browser blurs to the body on a
    // click on plain content, which would drop the keyboard user's place).
    const onPointer = (e: PointerEvent) => {
      if (wrapRef.current?.contains(e.target as Node)) return;
      setOpen(false);
      setTimeout(() => {
        const active = document.activeElement;
        if (!active || active === document.body) buttonRef.current?.focus();
      }, 0);
    };
    // Focus moved out of the bell and its panel (Tab past the footer): close, focus stays put.
    const onFocus = (e: FocusEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("focusin", onFocus);
    };
  }, [open]);

  function toggle() {
    // Opening reads the alerts again, so the panel shows what the server holds now.
    if (!open) void reload();
    setOpen((o) => !o);
  }

  async function openAlert(n: StaffNotificationView) {
    // One at a time: a row stays focusable while busy (aria-disabled), so a second click is
    // ignored here rather than by \`disabled\`, which would drop focus to the body.
    if (busy !== null) return;
    setBusy(n.id);
    if (!n.readAt) {
      try {
        await api<StaffNotificationView>(`/notifications/${n.id}/read`, { method: "POST" });
      } catch (e) {
        // Opening the case matters more than the read mark: go there and say what failed.
        toast(
          `The alert opened, but it was not marked read: ${errorMessage(e)} Mark it read on Notifications.`,
          "warn",
        );
      }
      onChanged();
    }
    setBusy(null);
    // Focus goes back to the bell before the panel hides, so it never falls to the body; on
    // the page the alert leads to already, closing the panel is all there is to do.
    setOpen(false);
    buttonRef.current?.focus();
    const target = alertTarget(n);
    if (target !== pathname) router.push(target);
  }

  function viewAll() {
    setOpen(false);
    router.push("/notifications");
  }

  return (
    <div ref={wrapRef} className="min-[860px]:relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={bellName}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={toggle}
        data-testid="alerts-bell"
        className={cn(
          "relative grid size-11 place-items-center rounded-full border border-line bg-surface text-ink-700 hover:bg-mist-050",
          open && "bg-mist-050",
        )}
      >
        <Icon name="bell" className="size-5" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            data-testid="bell-count"
            className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-gold-500 px-1 text-2xs font-extrabold text-ink-900 tabular-nums"
          >
            {unread}
          </span>
        )}
      </button>
      {/* Always in the DOM (aria-controls names it), hidden while closed. Under 860px it is
          fixed below the top bar, 16px in from each side; from 860px it hangs from the bell's
          right edge. */}
      <section
        id={panelId}
        hidden={!open}
        aria-labelledby={titleId}
        data-testid="alerts-panel"
        className="fixed inset-x-4 top-18 z-30 flex max-h-[70vh] flex-col overflow-hidden rounded-card border border-line-soft bg-surface shadow-card min-[860px]:absolute min-[860px]:inset-x-auto min-[860px]:top-full min-[860px]:right-0 min-[860px]:mt-2 min-[860px]:w-96"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line-soft px-4 py-3">
          <p id={titleId} className="text-title font-bold text-ink-900">
            Latest alerts
          </p>
          {data && <span className="text-xs text-mist-600">{unread} unread</span>}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {error && (
            <Callout tone="bad" className="m-1.5">
              {data
                ? `These may be out of date: the alerts could not be read again (${error}).`
                : `The alerts could not be loaded: ${error}`}{" "}
              Try again, or view all notifications to try again there.
              <span className="mt-2 block">
                <Button variant="secondary" size="sm" busy={loading} onClick={() => void reload()}>
                  Try again
                </Button>
              </span>
            </Callout>
          )}
          {!data ? (
            !error &&
            loading && (
              <p role="status" className="px-3 py-6 text-center text-sm text-mist-600">
                Loading alerts…
              </p>
            )
          ) : latest.length === 0 ? (
            <EmptyState
              title="No alerts yet"
              hint="Work assigned to you, work waiting for your role and cases past their SLA show here."
            />
          ) : (
            <ul // eslint-disable-line jsx-a11y/no-redundant-roles -- WebKit drops it without
              // biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role once list-style is none
              role="list"
              className="flex flex-col gap-1"
            >
              {latest.map((n) => {
                const isUnread = !n.readAt;
                const isBusy = busy === n.id;
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      aria-disabled={busy !== null || undefined}
                      aria-busy={isBusy || undefined}
                      onClick={() => void openAlert(n)}
                      data-unread={isUnread || undefined}
                      className="flex w-full items-start gap-2.5 rounded-btn px-3 py-2 text-left text-sm hover:bg-mist-100 aria-disabled:cursor-wait"
                    >
                      {/* The dot is one of three marks (with the bold text and the sr-only
                          word), so unread is never told by colour alone. */}
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-1.5 size-2 shrink-0 rounded-full",
                          isUnread ? "bg-gold-600" : "bg-transparent",
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            "block text-ink-900",
                            isUnread ? "font-bold" : "font-medium",
                          )}
                        >
                          {/* The spaces sit outside the spans, so the name reads "Unread: <title>
                              <time>"; at a block's edge they take no room. */}
                          {isUnread && (
                            <>
                              <span className="sr-only">Unread:</span>{" "}
                            </>
                          )}
                          {n.title}
                        </span>{" "}
                        <span className="mt-0.5 block text-xs text-mist-600">
                          {formatDateTime(n.createdAt)}
                          {/* The audience and who read it, as the Notifications page says. */}
                          {" · "}
                          {n.forRole ? "For your role" : "For you"}
                          {n.readAt && n.forRole && (
                            <>
                              {" · "}Read by {n.readByName ?? "a colleague"}
                            </>
                          )}
                          {n.caseReference && (
                            <>
                              {" · "}
                              <span className="font-mono">{n.caseReference}</span>
                            </>
                          )}
                        </span>
                        {/* Opening a role alert reads it for the whole role (the same
                            endpoint as the page's "Mark read for your role"): say so before
                            the click, in the button's name too. */}
                        {isUnread && n.forRole && (
                          <>
                            {" "}
                            <span className="mt-0.5 block text-xs font-semibold text-ink-700">
                              Opening marks it read for everyone in your role
                            </span>
                          </>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="border-t border-line-soft p-2">
          <Button variant="secondary" size="sm" className="w-full justify-center" onClick={viewAll}>
            View all notifications
          </Button>
        </div>
      </section>
    </div>
  );
}
