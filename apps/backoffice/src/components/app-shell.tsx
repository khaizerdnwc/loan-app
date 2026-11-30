"use client";

import {
  type CaseList,
  type FeatureStateView,
  ROLE_LABEL,
  type SimulationServiceView,
  type StaffNotificationList,
} from "@loan/core";
import { Avatar, buttonClass, cn, Icon, type IconName, useToast } from "@loan/ui";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { AlertsBell } from "@/components/alerts-panel";
import { GlobalSearch } from "@/components/global-search";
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

const ShellAlertsVersion = createContext(0);

/**
 * A number that goes up each time the top bar's alerts panel marks an alert read (R9). The
 * Notifications page re-reads its list when it changes, so the server stays the one source of
 * truth for what is read. Outside the shell it is always 0.
 */
export function useShellAlertsVersion(): number {
  return useContext(ShellAlertsVersion);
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
 * The ADR 0024 shell: a light sidebar with the brand and grouped, iconed navigation (the
 * active item a dark pill, count badges above zero; a drawer under 860px); a sticky top bar
 * reading, left to right, the drawer's Menu button (under 860px), the "Section / Page"
 * breadcrumb (on a case, "Section / All applications / reference"; R8b moved it up from the
 * page), a spacer, the global search over screens and cases (R8b, UX-13), the bell carrying
 * the unread count and opening the quick alerts panel (R9, UX-15; `alerts-panel.tsx`), and the
 * user menu (avatar, name and role on a button whose panel lists the
 * actions, "Sign out" for now); and a warning banner while any simulated service is not
 * answering normally. All applications keeps its own list search (UX-4).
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
  // Bumped when the bell's panel marks an alert read, so an open Notifications page re-reads.
  const [alertsVersion, setAlertsVersion] = useState(0);
  const alertsChanged = useCallback(() => {
    void reloadAlerts();
    setAlertsVersion((v) => v + 1);
  }, [reloadAlerts]);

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
          find a page's own header as "the <header> holding an h1". */}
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
        {/* The breadcrumb sits in the top bar (R8b). Under 860px it hides and the case header
            carries the reference instead (U-6). */}
        <nav
          aria-label="Breadcrumb"
          className="hidden min-w-0 shrink items-center gap-2 overflow-hidden text-sm whitespace-nowrap text-mist-500 min-[860px]:flex"
        >
          {detailParent ? (
            <>
              <span className="truncate">{detailParent.heading}</span>
              <span aria-hidden="true" className="text-mist-400">
                /
              </span>
              <Link href={detailParent.href} className="truncate hover:text-ink-900">
                {detailParent.label}
              </Link>
              <span aria-hidden="true" className="text-mist-400">
                /
              </span>
              <span aria-current="page" className="truncate font-bold text-ink-900">
                {detailCrumb ?? (detailParent.href === "/cases" ? crumb.page : "Details")}
              </span>
            </>
          ) : (
            <>
              <span className="truncate">{crumb.section}</span>
              <span aria-hidden="true" className="text-mist-400">
                /
              </span>
              <span aria-current="page" className="truncate font-bold text-ink-900">
                {crumb.page}
              </span>
            </>
          )}
        </nav>
        {/* The spacer: the search, bell and user menu sit at the right. */}
        <div aria-hidden="true" className="min-w-0 flex-1" />
        <GlobalSearch role={me.role} groups={groups} />
        <div className="flex shrink-0 items-center gap-2.5">
          {me.role === "ADMIN" && !pathname.startsWith("/simulation") && (
            <Link href="/simulation" className={buttonClass("primary")}>
              <Icon name="sliders" className="size-4" />
              Run simulation
            </Link>
          )}
          <AlertsBell alerts={alerts} onChanged={alertsChanged} />
          <UserMenu name={me.fullName} role={ROLE_LABEL[me.role]} onSignOut={signOut} />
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
          <ShellRefresh.Provider value={refresh}>
            <ShellCrumb.Provider value={setDetailCrumb}>
              <ShellAlertsVersion.Provider value={alertsVersion}>
                <FeaturesContext.Provider value={features.data}>
                  {children}
                </FeaturesContext.Provider>
              </ShellAlertsVersion.Provider>
            </ShellCrumb.Provider>
          </ShellRefresh.Provider>
        </div>
      </main>
    </div>
  );
}

/**
 * The top bar's user menu (R7, R8b): a button showing the avatar (a circle), the name and the
 * role, whose panel is a list of action rows, "Sign out" for now (no avatar or name: the
 * button shows them). A disclosure, not an ARIA menu: the button carries
 * `aria-expanded` and `aria-controls` (no `aria-haspopup`, which would announce a menu), and
 * the panel follows it in the DOM, so
 * Tab moves from the button into the panel and on. Escape or a click outside closes it and puts
 * focus back on the button; tabbing out of it closes it and leaves focus where it went. The
 * button's name is "<name>, <role>" at every width (under 860px it shows only the avatar);
 * the browser journeys find it by the person's name.
 */
function UserMenu({
  name,
  role,
  onSignOut,
}: {
  name: string;
  role: string;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    // A click outside closes it. Focus goes back to the button once the click has settled,
    // unless the click put it on something else focusable (a link, a field): the browser
    // blurs to the body on a click on plain content, which would drop the keyboard user's
    // place.
    const onPointer = (e: PointerEvent) => {
      if (wrapRef.current?.contains(e.target as Node)) return;
      setOpen(false);
      setTimeout(() => {
        const active = document.activeElement;
        if (!active || active === document.body) buttonRef.current?.focus();
      }, 0);
    };
    // Focus moved out of the button and its panel (Tab past Sign out): close, focus stays put.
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

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={`${name}, ${role}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        data-testid="user-menu-chip"
        className="flex shrink-0 items-center gap-2.5 rounded-full border border-line bg-surface p-1.25 text-left hover:bg-mist-050 min-[860px]:pr-3"
      >
        {/* The circle is inset by the same 5px (p-1.25) on the left, top and bottom: 1 + 5 +
            32 + 5 + 1 = 44px, the bell's and the search field's height. The two text lines
            are set at 16px each (32px, the avatar's height), so they never make the chip
            taller than the circle and its padding (R8b). Under 860px only the circle shows,
            centred in a round chip. */}
        <Avatar name={name} className="size-8" />
        <span className="hidden min-[860px]:block">
          <span className="block text-sm leading-4 font-bold text-ink-900">{name}</span>
          <span className="block text-xs leading-4 text-mist-500">{role}</span>
        </span>
        <Icon
          name="chevronDown"
          className={cn(
            "hidden size-4 text-mist-500 transition-transform min-[860px]:block",
            open && "rotate-180",
          )}
        />
      </button>
      {/* Always in the DOM (aria-controls names it), hidden while closed. */}
      <div
        id={panelId}
        hidden={!open}
        data-testid="user-menu-panel"
        className="absolute top-full right-0 z-30 mt-2 w-56 rounded-card border border-line-soft bg-surface p-1.5 shadow-card"
      >
        {/* Only the actions (R8b): the chip already shows who is signed in. Each is a
            full-width row with an icon and a label, a hover tint and the shared focus ring
            (the panel's padding leaves room for its 2px offset). role="list" because WebKit
            drops a list's semantics once list-style is none. */}
        <ul // eslint-disable-line jsx-a11y/no-redundant-roles -- WebKit drops it without
          // biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role once list-style is none
          role="list"
          className="flex flex-col gap-1"
        >
          <li>
            <button
              type="button"
              onClick={onSignOut}
              className="flex w-full items-center gap-2.5 rounded-btn px-3 py-2 text-left text-sm font-semibold text-ink-800 hover:bg-mist-100 hover:text-ink-900"
            >
              <Icon name="signOut" className="size-4 text-mist-500" />
              Sign out
            </button>
          </li>
        </ul>
      </div>
    </div>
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
