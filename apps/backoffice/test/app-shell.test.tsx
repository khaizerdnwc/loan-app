import { ToastProvider } from "@loan/ui";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Component, type ReactNode } from "react";
import { afterEach, beforeEach, vi } from "vitest";
import { AppShell, useShellCrumb, useShellRefresh } from "@/components/app-shell";
import { navFor } from "@/lib/navigation";
import { SessionProvider } from "@/lib/session";

const { router, location } = vi.hoisted(() => ({
  router: { replace: vi.fn(), push: vi.fn() },
  location: { pathname: "/queue", search: "" },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => location.pathname,
  useSearchParams: () => new URLSearchParams(location.search),
}));

let modes: { service: string; label: string; mode: string }[];
let me: { id: string; fullName: string; role: string };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  location.pathname = "/queue";
  location.search = "";
  modes = [{ service: "CREDIT_BUREAU", label: "Credit bureau", mode: "OK" }];
  me = { id: "STF-PAOLO", fullName: "Paolo Tan", role: "LOAN_OFFICER" };
  // The drawer behaviour applies under 860px.
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  fetchMock = vi.fn(async (url: string) => {
    const body = url.endsWith("/auth/me")
      ? me
      : url.includes("/simulation/services")
        ? modes
        : { items: [] };
    return new Response(JSON.stringify(body), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function RefreshButton() {
  const refresh = useShellRefresh();
  return (
    <button type="button" onClick={refresh}>
      Do something
    </button>
  );
}

function CasePageStandIn({ reference }: { reference: string | null }) {
  useShellCrumb(reference);
  return <p>Case page</p>;
}

/** Turns a render-time or effect error into visible text, so a test fails instead of erroring. */
class Boundary extends Component<{ children: ReactNode }, { error: string | null }> {
  override state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  override render() {
    return this.state.error ? <p>Crashed: {this.state.error}</p> : this.props.children;
  }
}

const renderShell = () =>
  render(
    <ToastProvider>
      <SessionProvider fallback={<p>Checking…</p>}>
        <AppShell>
          <RefreshButton />
        </AppShell>
      </SessionProvider>
    </ToastProvider>,
  );

describe("AppShell", () => {
  it("refreshes the failure banner when a screen asks, without navigating", async () => {
    renderShell();
    await screen.findAllByText("Paolo Tan");
    expect(screen.queryByText(/Simulated failure active/)).not.toBeInTheDocument();
    modes = [{ service: "CREDIT_BUREAU", label: "Credit bureau", mode: "OUTAGE" }];
    await userEvent.click(screen.getByRole("button", { name: "Do something" }));
    await screen.findByText(/Simulated failure active/);
    expect(screen.getByRole("status")).toHaveTextContent("Credit bureau — outage");
  });

  it("shows the unread alert count on Notifications, and refreshes it when a screen asks (NTF-2)", async () => {
    let unread = 2;
    const base = fetchMock.getMockImplementation() as (url: string) => Promise<Response>;
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("/notifications")
        ? new Response(JSON.stringify({ items: [], unread }), { status: 200 })
        : base(url),
    );
    renderShell();
    // The sidebar is a closed drawer at this width (inert), hence hidden: true.
    const link = (await screen.findAllByRole("link", { hidden: true })).find(
      (l) => l.getAttribute("href") === "/notifications" && l.closest('nav[aria-label="Main"]'),
    ) as HTMLElement;
    // The badge reads "2 unread" to a screen reader (visually "2").
    expect(await within(link).findByTestId("unread-badge")).toHaveTextContent("2 unread");
    unread = 0;
    await userEvent.click(screen.getByRole("button", { name: "Do something" }));
    await vi.waitFor(() => expect(within(link).queryByTestId("unread-badge")).toBeNull());
    expect(link).toHaveAccessibleName("Notifications");
  });

  it("shows the persona and sign-out at the sidebar foot, and a Section / Page breadcrumb", async () => {
    renderShell();
    await screen.findAllByText("Paolo Tan");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    const crumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(crumb).toHaveTextContent("My work/Work queue");
    expect(screen.getAllByText("Loan officer").length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: /Run simulation/ })).not.toBeInTheDocument();
  });

  it("on a case, names the section, links back to All applications and ends with the reference", async () => {
    location.pathname = "/cases/case-1";
    const { rerender } = render(
      <ToastProvider>
        <SessionProvider fallback={<p>Checking…</p>}>
          <AppShell>
            <CasePageStandIn reference={null} />
          </AppShell>
        </SessionProvider>
      </ToastProvider>,
    );
    await screen.findByText("Case page");
    const crumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    // Until the case has loaded, the last part says "Case".
    expect(crumb).toHaveTextContent(/\/All applications\/Case$/);
    expect(within(crumb).getByRole("link", { name: "All applications" })).toHaveAttribute(
      "href",
      "/cases",
    );
    rerender(
      <ToastProvider>
        <SessionProvider fallback={<p>Checking…</p>}>
          <AppShell>
            <CasePageStandIn reference="APP-1002" />
          </AppShell>
        </SessionProvider>
      </ToastProvider>,
    );
    expect(within(crumb).getByText("APP-1002")).toHaveAttribute("aria-current", "page");
  });

  it("on another detail page (an AML escalation), links back to its list and ends with the record", async () => {
    me = { id: "STF-DIANE", fullName: "Diane Yu", role: "COMPLIANCE" };
    location.pathname = "/compliance/escalations/esc-1";
    render(
      <ToastProvider>
        <SessionProvider fallback={<p>Checking…</p>}>
          <AppShell>
            <CasePageStandIn reference="APP-1007" />
          </AppShell>
        </SessionProvider>
      </ToastProvider>,
    );
    await screen.findByText("Case page");
    const crumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    // The page names its record from an effect, so the last part arrives a moment later.
    expect(await within(crumb).findByText("APP-1007")).toHaveAttribute("aria-current", "page");
    expect(crumb).toHaveTextContent("Compliance/AML escalations/APP-1007");
    expect(within(crumb).getByRole("link", { name: "AML escalations" })).toHaveAttribute(
      "href",
      "/compliance/escalations",
    );
  });

  it("keeps a page with its own nav item (New application) as Section / Page", async () => {
    location.pathname = "/cases/new";
    renderShell();
    await screen.findAllByText("Paolo Tan");
    const crumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumb).queryByRole("link")).toBeNull();
    expect(crumb).toHaveTextContent(/New application$/);
  });

  it("renders where matchMedia is unavailable, treating the screen as wide (sidebar not inert)", async () => {
    vi.stubGlobal("matchMedia", undefined);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      render(
        <Boundary>
          <ToastProvider>
            <SessionProvider fallback={<p>Checking…</p>}>
              <AppShell>
                <RefreshButton />
              </AppShell>
            </SessionProvider>
          </ToastProvider>
        </Boundary>,
      );
      expect((await screen.findAllByText("Paolo Tan")).length).toBeGreaterThan(0);
      expect(screen.queryByText(/Crashed/)).not.toBeInTheDocument();
      expect(screen.getByRole("navigation", { name: "Main" }).closest("aside")).not.toHaveAttribute(
        "inert",
      );
    } finally {
      quiet.mockRestore();
    }
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toBeInTheDocument();
  });

  it("gives the admin a Run simulation link to the simulation screen", async () => {
    me = { id: "STF-LEO", fullName: "Leo Santiago", role: "ADMIN" };
    renderShell();
    await screen.findAllByText("Leo Santiago");
    expect(screen.getByRole("link", { name: "Run simulation" })).toHaveAttribute(
      "href",
      "/simulation",
    );
  });

  it("returns focus to the Menu button when the drawer closes by Escape or the backdrop", async () => {
    renderShell();
    const menu = await screen.findByRole("button", { name: "Menu" });
    await userEvent.click(menu);
    // The drawer focuses its first link: the Dashboard, first for every role (UX-7).
    expect(screen.getByRole("link", { name: /Dashboard/ })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(menu).toHaveFocus();
    expect(menu).toHaveAttribute("aria-expanded", "false");

    await userEvent.click(menu);
    await userEvent.click(screen.getByRole("button", { name: "Close menu" }));
    expect(menu).toHaveFocus();
  });
});

/**
 * The top bar: the <header> holding the Menu button. (In a browser it is the one banner
 * landmark; jsdom also counts a page's own <header> inside <main> as one.)
 */
function topBar(): HTMLElement {
  const bar = screen.getByRole("button", { name: "Menu" }).closest("header");
  if (!bar) throw new Error("The top bar is not a <header>");
  return bar;
}

/** Answer /notifications with an unread figure, and /cases?view=queue with `queued` cases. */
function stubAlertsAndQueue(state: { unread: number; queued?: number }) {
  const base = fetchMock.getMockImplementation() as (url: string) => Promise<Response>;
  fetchMock.mockImplementation(async (url: string) => {
    if (url.includes("/notifications"))
      return new Response(JSON.stringify({ items: [], unread: state.unread }), { status: 200 });
    if (url.includes("/cases?view=queue"))
      return new Response(
        JSON.stringify({ items: Array.from({ length: state.queued ?? 0 }, (_, i) => ({ id: i })) }),
        { status: 200 },
      );
    return base(url);
  });
}

describe("AppShell on the ADR 0024 layout (UX-3)", () => {
  it("is a light sidebar: Main navigation inside an aside, grouped as navFor says, and none of the old-look markers", async () => {
    const { container } = renderShell();
    await screen.findAllByText("Paolo Tan");
    const main = screen.getByRole("navigation", { name: "Main", hidden: true });
    expect(main.closest("aside")).not.toBeNull();
    const headings = Array.from(main.querySelectorAll(":scope > div > p")).map(
      (p) => p.textContent,
    );
    expect(headings).toEqual(navFor("LOAN_OFFICER").map((g) => g.heading));
    const labels = Array.from(main.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(labels).toEqual(navFor("LOAN_OFFICER").flatMap((g) => g.items.map((i) => i.href)));
    // UX-9's old-look markers are gone from the shell.
    expect(container.querySelector("[data-surface]")).toBeNull();
    expect(container.innerHTML).not.toContain("w-[252px]");
    expect(main.closest("aside")).toHaveClass("bg-surface");
  });

  it("marks the active item as a dark pill with aria-current, and only that one", async () => {
    renderShell();
    await screen.findAllByText("Paolo Tan");
    const main = screen.getByRole("navigation", { name: "Main", hidden: true });
    const current = main.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("href", "/queue");
    expect(current[0]).toHaveClass("bg-ink-800", "text-white");
  });

  it("shows the queue badge only above zero", async () => {
    const state = { unread: 0, queued: 0 };
    stubAlertsAndQueue(state);
    renderShell();
    await screen.findAllByText("Paolo Tan");
    const queueLink = within(screen.getByRole("navigation", { name: "Main", hidden: true }))
      .getAllByRole("link", { hidden: true })
      .find((l) => l.getAttribute("href") === "/queue") as HTMLElement;
    expect(queueLink).toHaveTextContent(/^Work queue$/);
    state.queued = 3;
    await userEvent.click(screen.getByRole("button", { name: "Do something" }));
    await vi.waitFor(() => expect(queueLink).toHaveTextContent(/^Work queue3$/));
  });

  it("keeps a visible Sign out button with the persona at the sidebar foot", async () => {
    renderShell();
    await screen.findAllByText("Paolo Tan");
    const signOut = screen.getByRole("button", { name: "Sign out", hidden: true });
    expect(signOut).toHaveTextContent("Sign out");
    const aside = signOut.closest("aside") as HTMLElement;
    expect(aside).not.toBeNull();
    expect(within(aside).getByText("Paolo Tan")).toBeInTheDocument();
  });

  it("greets the user in text, not a heading, in a top bar that holds no h1", async () => {
    render(
      <ToastProvider>
        <SessionProvider fallback={<p>Checking…</p>}>
          <AppShell>
            <header>
              <h1>Case APP-1002</h1>
            </header>
          </AppShell>
        </SessionProvider>
      </ToastProvider>,
    );
    await screen.findAllByText("Paolo Tan");
    const bar = topBar();
    expect(within(bar).getByText("Hello, Paolo")).toBeInTheDocument();
    expect(within(bar).queryByRole("heading")).toBeNull();
    // The browser journeys find a page's header as "a <header> holding an h1" (caseHeader in
    // e2e/support.ts, compliance.spec.ts): that must still be the page's header alone.
    const withH1 = Array.from(document.querySelectorAll("header")).filter((h) =>
      h.querySelector("h1"),
    );
    expect(withH1).toHaveLength(1);
    expect(withH1[0]).toHaveTextContent("Case APP-1002");
    expect(withH1[0]).not.toBe(bar);
  });

  it("shows a user chip with the name and the role", async () => {
    renderShell();
    await screen.findAllByText("Paolo Tan");
    const chip = within(topBar()).getByTestId("user-chip");
    expect(chip).toHaveTextContent("Paolo Tan");
    expect(chip).toHaveTextContent("Loan officer");
  });

  it("puts a bell linking to Notifications whose count equals the /notifications unread figure, never named like the nav link", async () => {
    const state = { unread: 2 };
    stubAlertsAndQueue(state);
    renderShell();
    await screen.findAllByText("Paolo Tan");
    const bell = await within(topBar()).findByRole("link", {
      name: "Alerts, 2 unread",
    });
    expect(bell).toHaveAttribute("href", "/notifications");
    expect(within(bell).getByTestId("bell-count")).toHaveTextContent(/^2$/);
    // The journeys click the one link named exactly "Notifications": the nav item.
    const named = screen
      .getAllByRole("link", { hidden: true })
      .filter(
        (l) =>
          /notifications/i.test(l.textContent ?? "") ||
          /notifications/i.test(l.getAttribute("aria-label") ?? ""),
      );
    expect(named).toHaveLength(1);
    expect(named[0]?.closest('nav[aria-label="Main"]')).not.toBeNull();
    state.unread = 0;
    await userEvent.click(screen.getByRole("button", { name: "Do something" }));
    await vi.waitFor(() => expect(bell).toHaveAccessibleName("Alerts, 0 unread"));
    expect(within(bell).queryByTestId("bell-count")).toBeNull();
  });

  it("keeps the Breadcrumb landmark beneath the top bar, not inside it", async () => {
    renderShell();
    await screen.findAllByText("Paolo Tan");
    const crumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(topBar()).not.toContainElement(crumb);
    expect(crumb.closest("main")).not.toBeNull();
    expect(within(crumb).getByText("Work queue")).toHaveAttribute("aria-current", "page");
  });
});

describe("Top bar case search (UX-4)", () => {
  it("is a labelled search box; submitting opens All applications with ?q=", async () => {
    renderShell();
    await screen.findAllByText("Paolo Tan");
    const box = within(screen.getByRole("search", { name: "Case search" })).getByRole("searchbox", {
      name: "Search applications",
    });
    await userEvent.type(box, "  Maria Santos {Enter}");
    expect(router.push).toHaveBeenLastCalledWith("/cases?q=Maria+Santos");
  });

  it("on All applications keeps the filters already in the URL (U-5)", async () => {
    location.pathname = "/cases";
    location.search = "?scope=closed&q=old";
    renderShell();
    await screen.findAllByText("Paolo Tan");
    const box = screen.getByRole("searchbox", { name: "Search applications" });
    await userEvent.clear(box);
    await userEvent.type(box, "APP-1002");
    await userEvent.click(screen.getByRole("button", { name: "Find applications" }));
    expect(router.push).toHaveBeenLastCalledWith("/cases?scope=closed&q=APP-1002");
  });

  it("follows the URL: a reload, Back and Clear search each leave the box showing ?q=, and another route clears it", async () => {
    // Reload: the page opens on /cases?q=… and the box shows it.
    location.pathname = "/cases";
    location.search = "?q=Maria";
    // A fresh element each time, so a rerender re-reads the URL as a navigation would.
    const shell = () => (
      <ToastProvider>
        <SessionProvider fallback={<p>Checking…</p>}>
          <AppShell>
            <RefreshButton />
          </AppShell>
        </SessionProvider>
      </ToastProvider>
    );
    const { rerender } = render(shell());
    await screen.findAllByText("Paolo Tan");
    const box = () => screen.getByRole("searchbox", { name: "Search applications" });
    expect(box()).toHaveValue("Maria");

    // A new search, then Back to the earlier one: the box follows.
    await userEvent.clear(box());
    await userEvent.type(box(), "APP-1002{Enter}");
    expect(router.push).toHaveBeenLastCalledWith("/cases?q=APP-1002");
    location.search = "?q=APP-1002";
    rerender(shell());
    expect(box()).toHaveValue("APP-1002");
    location.search = "?q=Maria";
    rerender(shell());
    expect(box()).toHaveValue("Maria");

    // Clear search on the page drops q (the scope stays): the box empties.
    location.search = "?scope=closed";
    rerender(shell());
    expect(box()).toHaveValue("");

    // Typed but not submitted, then off to another route: cleared there.
    await userEvent.type(box(), "half typed");
    location.search = "?scope=closed&q=Rosa";
    rerender(shell());
    expect(box()).toHaveValue("Rosa");
    location.pathname = "/queue";
    location.search = "";
    rerender(shell());
    expect(box()).toHaveValue("");
  });

  it("is never named plain Search (the audit log's own button is)", async () => {
    renderShell();
    await screen.findAllByText("Paolo Tan");
    expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
  });

  it.each(["APPROVER", "LOAN_OPERATIONS", "COMPLIANCE"])("is offered to %s", async (role) => {
    me = { id: "STF-X", fullName: "Xavier Cruz", role };
    renderShell();
    await screen.findAllByText("Xavier Cruz");
    expect(screen.getByRole("searchbox", { name: "Search applications" })).toBeInTheDocument();
  });

  it("is not offered to the administrator, who cannot read cases", async () => {
    me = { id: "STF-LEO", fullName: "Leo Santiago", role: "ADMIN" };
    renderShell();
    await screen.findAllByText("Leo Santiago");
    expect(screen.queryByRole("search")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});
