"use client";

import {
  type CaseList,
  type FeatureStateView,
  ROLE_LABEL,
  type SimulationServiceView,
  type StaffNotificationList,
} from "@loan/core";
import { Avatar, Button, buttonClass, cn, Icon, type IconName, Input, useToast } from "@loan/ui";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  createContext,
  type FormEvent,
  type ReactNode,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { api, errorMessage } from "@/lib/api";
import { FeaturesContext } from "@/lib/features";
import { breadcrumbFor, isActive, navFor, pageIconFor } from "@/lib/navigation";
import { useSession } from "@/lib/session";
import { MODE_LABEL } from "@/lib/simulation";
import { useApi } from "@/lib/use-api";

export const ShellRefresh = createContext<() => void>(() => {});

/**
 * Refreshes the shell's queue count and simulated-failure banner. Call it after an action
 * that may change either (a case action, a mode switch). Outside the shell it does nothing.
 */
export function useShellRefresh(): () => void {
  return useContext(ShellRefresh);
}

const ShellCrumb = createContext<(label: string | null) => void>(() => {});

/**
 * Names the record a detail page shows in the top bar's breadcrumb (the prototype's
 * "Applications / All applications / APP-1042"). The page passes its reference once loaded;
 * it is cleared when the page goes. Outside the shell it does nothing.
 */
export function useShellCrumb(label: string | null): void {
  const set = useContext(ShellCrumb);
  useEffect(() => {
    set(label);
    return () => set(null);
  }, [label, set]);
}

/**
 * The ADR 0024 shell: a light sidebar with the brand, grouped, iconed navigation (the active
 * item a dark pill, count badges above zero) and the signed-in persona with a visible
 * "Sign out" at its foot (a drawer under 860px); a sticky top bar with a greeting (text, not a
 * heading), the case search, a bell with the unread count and a user chip with name and role;
 * the "Section / Page" breadcrumb beneath it (on a case, "Section / All applications /
 * reference"); and a warning banner while any simulated service is not answering normally.
 * The queue count, the bell and the banner refresh on every navigation, so a mode switch or a
 * completed action shows without a reload.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const me = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [detailCrumb, setDetailCrumb] = useState<string | null>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  /** Close the drawer and put focus back on the Menu button that opened it. */
  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    menuRef.current?.focus();
  }, []);
  const queue = useApi<CaseList>(
    me.role === "ADMIN" || me.role === "COMPLIANCE" ? null : "/cases?view=queue",
  );
  const services = useApi<SimulationServiceView[]>("/simulation/services");
  const alerts = useApi<StaffNotificationList>("/notifications");
  const unread = alerts.data?.unread ?? 0;
  // Which modules the bank has switched on: a switched-off one leaves the sidebar.
  const features = useApi<FeatureStateView>("/features");
  const degraded = services.data?.filter((s) => s.mode !== "OK") ?? [];
  const reloadQueue = queue.reload;
  const reloadServices = services.reload;
  const reloadAlerts = alerts.reload;
  const refresh = useCallback(() => {
    void reloadQueue();
    void reloadServices();
    void reloadAlerts();
  }, [reloadQueue, reloadServices, reloadAlerts]);

  // useApi loads on mount; after that, refetch whenever the route changes.
  const firstRoute = useRef(pathname);
  useEffect(() => {
    if (firstRoute.current === pathname) return;
    firstRoute.current = pathname;
    refresh();
  }, [pathname, refresh]);

  // Under 860px the sidebar is a drawer: hidden from keyboard and screen readers while
  // closed, focus moves into it when it opens, and Escape closes it.
  useEffect(() => {
    // Without matchMedia (test environments; every supported browser has it) the screen
    // counts as wide, so the sidebar is never made inert.
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(max-width: 859.98px)");
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!drawerOpen) return;
    // The first navigation link (the brand above it is not focusable).
    drawerRef.current?.querySelector<HTMLElement>("nav a")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDrawer();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen, closeDrawer]);

  async function signOut() {
    try {
      await api("/auth/logout", { method: "POST" });
      router.replace("/sign-in");
    } catch (e) {
      toast(`Sign-out did not complete: ${errorMessage(e)}`, "bad");
    }
  }

  const crumb = breadcrumbFor(me.role, pathname);
  // A detail page under a list: "<group> / <the list, a link> / <the record>", like the
  // prototype's "Applications / All applications / APP-1042". A case sits under All
  // applications; any other detail (an AML escalation) under the nav item whose path it extends.
  const groups = navFor(me.role, features.data);
  const casesGroup = groups.find((g) => g.items.some((i) => i.href === "/cases"));
  const parentOf = (): { heading: string; label: string; href: string } | null => {
    if (/^\/cases\/(?!new$)[^/]+$/.test(pathname)) {
      return casesGroup
        ? { heading: casesGroup.heading, label: crumb.section, href: "/cases" }
        : null;
    }
    // A page with its own nav item (New application) is not a detail.
    if (groups.some((g) => g.items.some((i) => i.href === pathname))) return null;
    for (const g of groups) {
      const item = g.items.find((i) => pathname.startsWith(`${i.href}/`));
      if (item) return { heading: g.heading, label: item.label, href: item.href };
    }
    return null;
  };
  const detailParent = parentOf();

  // The badges sit on the light sidebar, or on the dark active pill: ink-900 on gold-500 is
  // 5.8:1 either way (the figure is text; the unread one's sr-only " unread" names it).
  const BADGE =
    "grid h-5.5 min-w-5.5 place-items-center rounded-full bg-gold-500 px-1.5 text-2xs font-extrabold text-ink-900 tabular-nums";
  const nav = (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
      {groups.map((group) => (
        <div key={group.heading}>
          <p className="px-3 text-2xs font-bold tracking-widest text-mist-500 uppercase">
            {group.heading}
          </p>
          <ul className="mt-1.5 flex flex-col gap-1.5">
            {group.items.map((item) => {
              const active = isActive(item, pathname);
              return (
                <li key={item.href}>
                  {/* The active item is a dark pill; the gold-700 focus ring keeps its 2px
                      offset, so it shows on the white sidebar around the pill. The items sit
                      gap-1.5 (5.25px) apart, more than the ring's 4px (offset plus width), so a
                      focused item's ring never draws over a neighbouring pill. */}
                  <Link
                    href={item.href}
                    onClick={() => setDrawerOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-full px-3 py-2 text-sm",
                      active
                        ? "bg-ink-800 font-semibold text-white"
                        : "font-medium text-mist-600 hover:bg-mist-100 hover:text-ink-900",
                    )}
                  >
                    <Icon
                      name={item.icon}
                      className={cn("size-5", active ? "text-white" : "text-mist-500")}
                    />
                    <span className="min-w-0 flex-1">{item.label}</span>
                    {/* A count only when there is something to do. */}
                    {item.count && queue.data && queue.data.items.length > 0 && (
                      <span className={BADGE}>{queue.data.items.length}</span>
                    )}
                    {item.unread && unread > 0 && (
                      <span data-testid="unread-badge" className={BADGE}>
                        {unread}
                        <span className="sr-only"> unread</span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const canSearch = me.role !== "ADMIN";
  const firstName = me.fullName.trim().split(" ")[0] || me.fullName;
  // The bell's name carries the count, and never equals the nav link's "Notifications"
  // (the browser journeys find that link by its name, unscoped).
  const bellName = alerts.data ? `Alerts, ${unread} unread` : "Alerts";

  return (
    <div className="min-h-screen min-[860px]:pl-sidebar">
      <aside
        ref={drawerRef}
        inert={narrow && !drawerOpen}
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-sidebar flex-col border-r border-line bg-surface transition-transform",
          drawerOpen ? "translate-x-0" : "-translate-x-full min-[860px]:translate-x-0",
        )}
      >
        <div className="flex items-center gap-3 px-5 pt-5 pb-2">
          <span
            aria-hidden="true"
            className="grid size-9 place-items-center rounded-btn bg-ink-800 text-white"
          >
            <Icon name="book" className="size-4" />
          </span>
          <div>
            <p className="text-base font-extrabold text-ink-900">Lending Ops</p>
            <p className="text-xs text-mist-500">WhiteBank Lending</p>
          </div>
        </div>
        {nav}
        <div className="mx-3 border-t border-line-soft px-1 pt-3 pb-4">
          <div className="flex items-center gap-2.5">
            <Avatar name={me.fullName} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-ink-900">{me.fullName}</p>
              <p className="truncate text-xs text-mist-500">{ROLE_LABEL[me.role]}</p>
            </div>
          </div>
          {/* Visible, never in a closed menu: every browser journey waits for it. */}
          <Button size="sm" onClick={signOut} className="mt-3 w-full">
            <Icon name="signOut" className="size-4" />
            Sign out
          </Button>
          <p className="mt-3 text-2xs text-mist-500">MVP · synthetic data · simulated services</p>
        </div>
      </aside>
      {drawerOpen && (
        <button
          type="button"
          aria-label="Close menu"
          className="fixed inset-0 z-30 bg-ink-900/40 min-[860px]:hidden"
          onClick={closeDrawer}
        />
      )}

      {/* The top bar (the banner landmark). It must never hold an h1: the browser journeys
          find a page's own header as "the <header> holding an h1", so the greeting is text. */}
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-line bg-surface px-4 py-3 min-[860px]:px-8">
        <button
          ref={menuRef}
          type="button"
          className="grid size-10 shrink-0 place-items-center rounded-nav border border-line bg-surface text-ink-700 hover:bg-mist-050 min-[860px]:hidden"
          onClick={() => setDrawerOpen(true)}
          aria-expanded={drawerOpen}
          aria-label="Menu"
        >
          <Icon name="menu" />
        </button>
        <div className="hidden min-w-0 shrink-0 min-[1100px]:block">
          <p className="text-lg font-extrabold text-ink-900">Hello, {firstName}</p>
          <p className="text-xs text-mist-500">Welcome back to WhiteBank Lending.</p>
        </div>
        {canSearch && <CaseSearch />}
        <div className="ml-auto flex shrink-0 items-center gap-2.5">
          {me.role === "ADMIN" && !pathname.startsWith("/simulation") && (
            <Link href="/simulation" className={buttonClass("primary")}>
              <Icon name="sliders" className="size-4" />
              Run simulation
            </Link>
          )}
          <Link
            href="/notifications"
            aria-label={bellName}
            className="relative grid size-10 place-items-center rounded-full border border-line bg-surface text-ink-700 hover:bg-mist-050"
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
          </Link>
          <div
            data-testid="user-chip"
            className="flex items-center gap-2.5 rounded-full border border-line bg-surface p-1 min-[860px]:pr-4"
          >
            <Avatar name={me.fullName} className="size-8 rounded-full" />
            <div className="hidden min-[860px]:block">
              <p className="text-sm font-bold text-ink-900">{me.fullName}</p>
              <p className="text-xs text-mist-500">{ROLE_LABEL[me.role]}</p>
            </div>
          </div>
        </div>
      </header>

      {degraded.length > 0 && (
        <div
          role="status"
          className="border-b border-gold-200 bg-gold-050 px-4 py-2 text-sm text-gold-700 min-[860px]:px-8"
        >
          <strong>Simulated failure active:</strong>{" "}
          {degraded.map((s) => `${s.label} — ${MODE_LABEL[s.mode].toLowerCase()}`).join("; ")}.
          Cases that need these services are referred or can be retried; modes reset on their own.
        </div>
      )}

      <main className="px-4 py-6 min-[860px]:px-8">
        <div className="mx-auto max-w-page">
          {/* Beneath the top bar; under 860px the case header carries the reference instead. */}
          <nav
            aria-label="Breadcrumb"
            className="mb-5 hidden items-center gap-2 text-sm whitespace-nowrap text-mist-500 min-[860px]:flex"
          >
            {detailParent ? (
              <>
                <span>{detailParent.heading}</span>
                <span aria-hidden="true" className="text-mist-400">
                  /
                </span>
                <Link href={detailParent.href} className="hover:text-ink-900">
                  {detailParent.label}
                </Link>
                <span aria-hidden="true" className="text-mist-400">
                  /
                </span>
                <span aria-current="page" className="font-bold text-ink-900">
                  {detailCrumb ?? (detailParent.href === "/cases" ? crumb.page : "Details")}
                </span>
              </>
            ) : (
              <>
                <span>{crumb.section}</span>
                <span aria-hidden="true" className="text-mist-400">
                  /
                </span>
                <span aria-current="page" className="font-bold text-ink-900">
                  {crumb.page}
                </span>
              </>
            )}
          </nav>
          <ShellRefresh.Provider value={refresh}>
            <ShellCrumb.Provider value={setDetailCrumb}>
              <FeaturesContext.Provider value={features.data}>{children}</FeaturesContext.Provider>
            </ShellCrumb.Provider>
          </ShellRefresh.Provider>
        </div>
      </main>
    </div>
  );
}

/**
 * The top bar's case search (UX-4): a labelled search box that opens All applications with
 * `?q=`, where the list is filtered on the page (the API takes no `q`). On All applications
 * it keeps the filters already in the URL (U-5). Not offered to the administrator, the one
 * role that cannot read cases.
 */
function CaseSearch() {
  // useSearchParams needs a Suspense boundary in a statically rendered page; until the URL is
  // read, the box shows empty.
  return (
    <Suspense fallback={<CaseSearchForm search="" />}>
      <CaseSearchFromUrl />
    </Suspense>
  );
}

function CaseSearchFromUrl() {
  return <CaseSearchForm search={useSearchParams().toString()} />;
}

/**
 * The box follows the URL: on All applications it shows `?q=` (after a reload, Back or Clear
 * search too); on any other route it is empty.
 */
function CaseSearchForm({ search }: { search: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const onCases = pathname === "/cases";
  const urlQ = onCases ? (new URLSearchParams(search).get("q") ?? "") : "";
  const [text, setText] = useState(urlQ);
  // Re-sync when the route or its q changes (state adjusted during render, not in an effect).
  const key = `${pathname}?${urlQ}`;
  const [synced, setSynced] = useState(key);
  if (synced !== key) {
    setSynced(key);
    setText(urlQ);
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const params = new URLSearchParams(onCases ? search : "");
    const q = text.trim();
    if (q) params.set("q", q);
    else params.delete("q");
    const query = params.toString();
    router.push(query ? `/cases?${query}` : "/cases");
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: the <search> element has no role mapping in aria-query (testing-library) yet; a form with role="search" is the same landmark
    <form
      role="search"
      aria-label="Case search"
      onSubmit={submit}
      className="flex max-w-md min-w-0 flex-1 items-center gap-2"
    >
      <label htmlFor="case-search" className="sr-only">
        Search applications
      </label>
      <div className="min-w-0 flex-1">
        <Input
          id="case-search"
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Reference or applicant name"
          autoComplete="off"
        />
      </div>
      {/* Not named "Search": the audit log's own button has that exact name. */}
      <Button type="submit" aria-label="Find applications" className="shrink-0">
        <Icon name="search" className="size-4" />
      </Button>
    </form>
  );
}

/**
 * A page heading: the prototype's 42px icon tile, the title and description, and actions on
 * the right. The icon defaults to the current nav item's.
 */
export function PageHeader({
  title,
  description,
  actions,
  icon,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  icon?: IconName;
}) {
  const me = useSession();
  const pathname = usePathname();
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-start gap-4">
        <span className="mt-1 grid size-12 shrink-0 place-items-center rounded-btn border border-line bg-mist-100 text-ink-700">
          <Icon name={icon ?? pageIconFor(me.role, pathname)} className="size-5" />
        </span>
        <div>
          <h1 className="text-display leading-tight font-extrabold">{title}</h1>
          {description && <p className="mt-1.5 max-w-[70ch] text-base">{description}</p>}
        </div>
      </div>
      {actions}
    </div>
  );
}
