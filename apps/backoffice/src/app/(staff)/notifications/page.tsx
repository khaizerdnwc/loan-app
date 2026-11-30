"use client";

import { SlaAlertKind, type StaffNotificationList, type StaffNotificationView } from "@loan/core";
import { Button, Callout, Card, EmptyState, formatDateTime, Pill } from "@loan/ui";
import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { PageHeader, useShellAlertsVersion, useShellRefresh } from "@/components/app-shell";
import { LoadState } from "@/components/load-state";
import { matchesText, NoMatches, TableToolbar, useListUrl } from "@/components/table-toolbar";
import { api, errorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";

/**
 * Staff alerts (PRD NTF-002): work assigned to you, work waiting for your role, and cases past
 * their SLA, newest first. Marking one read changes nothing about the case; an alert sent to
 * your whole role is read for everyone in it. The search (`?q=`, by the alert's text or case
 * reference) is in the URL and filters on the page.
 */
export default function NotificationsPage() {
  // useSearchParams needs a Suspense boundary in a statically rendered page.
  return (
    <Suspense fallback={null}>
      <Notifications />
    </Suspense>
  );
}

function Notifications() {
  const url = useListUrl();
  const q = url.get("q").trim();
  const setSearch = (next: string) => url.set({ q: next });
  const loaded = useApi<StaffNotificationList>("/notifications");
  const [list, setList] = useState<StaffNotificationList | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refreshShell = useShellRefresh();
  const shown = list?.items.filter((n) => matchesText(q, n.title, n.caseReference)) ?? [];

  useEffect(() => {
    if (loaded.data) setList(loaded.data);
  }, [loaded.data]);

  // The top bar's alerts panel marked one read (R9): read the list again from the server.
  const alertsVersion = useShellAlertsVersion();
  const seenVersion = useRef(alertsVersion);
  const reloadList = loaded.reload;
  useEffect(() => {
    if (seenVersion.current === alertsVersion) return;
    seenVersion.current = alertsVersion;
    void reloadList();
  }, [alertsVersion, reloadList]);

  async function markRead(n: StaffNotificationView) {
    setBusy(n.id);
    setError(null);
    try {
      const next = await api<StaffNotificationView>(`/notifications/${n.id}/read`, {
        method: "POST",
      });
      setList((l) =>
        l
          ? {
              items: l.items.map((x) => (x.id === next.id ? next : x)),
              unread: Math.max(0, l.unread - (n.readAt ? 0 : 1)),
            }
          : l,
      );
      // The sidebar's unread badge follows.
      refreshShell();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Work assigned to you, work waiting for your role, and cases past their SLA. Alerts point at the case; the case is where you act."
      />
      {!list ? (
        <LoadState loading={loaded.loading} error={loaded.error} onRetry={loaded.reload} />
      ) : (
        <>
          <TableToolbar
            // Nothing to search while there are no alerts.
            search={
              list.items.length > 0
                ? { value: q, onChange: setSearch, placeholder: "Filter alerts by text or case" }
                : undefined
            }
            matched={{ shown: shown.length, total: list.items.length }}
          />
          <Card title="Alerts" aside={`${list.unread} unread`}>
            {error && (
              <Callout tone="bad" alert className="mb-3">
                {error}
              </Callout>
            )}
            {list.items.length === 0 ? (
              <EmptyState
                title="No alerts for you yet."
                hint="Work assigned to you, work waiting for your role and cases past their SLA show here."
              />
            ) : shown.length === 0 ? (
              <NoMatches
                query={q}
                what="alerts"
                hint="Search by the alert's text or the case reference."
                onClear={() => setSearch("")}
              />
            ) : (
              <ul aria-label="Alerts" className="flex flex-col gap-3">
                {shown.map((n) => (
                  <li
                    key={n.id}
                    className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3 text-sm last:border-b-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        {!n.readAt && <Pill tone="info">New</Pill>}
                        {n.kind === SlaAlertKind.Breached && <Pill tone="bad">Past SLA</Pill>}
                        {n.kind === SlaAlertKind.Escalated && <Pill tone="bad">Escalated</Pill>}
                        <span className="font-semibold text-ink-900">{n.title}</span>
                      </p>
                      <p className="mt-1 text-xs text-mist-500">
                        {formatDateTime(n.createdAt)} ·{" "}
                        {n.forRole ? "for everyone in your role" : "for you"}
                        {n.readAt && n.forRole && (
                          <>
                            {" "}
                            · read by {n.readByName ?? "a colleague"} {formatDateTime(n.readAt)}
                          </>
                        )}
                        {n.caseId && n.caseReference && (
                          <>
                            {" "}
                            ·{" "}
                            <Link
                              href={`/cases/${n.caseId}`}
                              className="font-mono underline-offset-2 hover:underline"
                            >
                              {n.caseReference}
                            </Link>
                          </>
                        )}
                      </p>
                    </div>
                    {!n.readAt && (
                      <Button
                        size="sm"
                        variant="secondary"
                        busy={busy === n.id}
                        onClick={() => void markRead(n)}
                        aria-label={
                          n.forRole
                            ? `Mark "${n.title}" read for your role`
                            : `Mark "${n.title}" read`
                        }
                      >
                        {n.forRole ? "Mark read for your role" : "Mark read"}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </>
  );
}
