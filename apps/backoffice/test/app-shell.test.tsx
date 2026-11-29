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

  it("shows the persona on the user menu button, and a Section / Page breadcrumb", async () => {
    renderShell();
    await screen.findAllByText("Paolo Tan");
    expect(screen.getByRole("button", { name: "Paolo Tan, Loan officer" })).toBeInTheDocument();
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

/** The top bar's user menu button, once the session has loaded. */
async function userMenuButton(): Promise<HTMLElement> {
  const chip = await screen.findByRole("button", { name: "Paolo Tan, Loan officer" });
  expect(topBar()).toContainElement(chip);
  return chip;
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

  it("has no sidebar foot: no persona, no Sign out and no MVP line in the sidebar (R7)", async () => {
    renderShell();
    await screen.findAllByText("Paolo Tan");
    const aside = screen
      .getByRole("navigation", { name: "Main", hidden: true })
      .closest("aside") as HTMLElement;
    expect(within(aside).queryByText("Paolo Tan")).toBeNull();
    expect(within(aside).queryByRole("button", { name: "Sign out", hidden: true })).toBeNull();
    expect(aside).not.toHaveTextContent(/MVP/);
    expect(document.body).not.toHaveTextContent(/synthetic data · simulated services/);
  });

  it("has no greeting and no h1 in the top bar (R7)", async () => {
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
    expect(bar).not.toHaveTextContent(/Hello/);
    expect(bar).not.toHaveTextContent(/Welcome back/);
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

  it("shows the user menu as a button with a circular avatar, the name and the role", async () => {
    renderShell();
    await screen.findAllByText("Paolo Tan");
    const chip = within(topBar()).getByRole("button", { name: "Paolo Tan, Loan officer" });
    expect(chip.tagName).toBe("BUTTON");
    expect(chip).toHaveTextContent("Paolo Tan");
    expect(chip).toHaveTextContent("Loan officer");
    // A disclosure: aria-expanded and aria-controls, no aria-haspopup (it announces a menu).
    expect(chip).not.toHaveAttribute("aria-haspopup");
    expect(chip).toHaveAttribute("aria-controls");
    expect(chip).toHaveAttribute("aria-expanded", "false");
    const avatar = chip.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(avatar).toHaveTextContent("PT");
    expect(avatar).toHaveClass("rounded-full");
    expect(avatar).not.toHaveClass("rounded-tile");
  });

  it("opens the user menu to a Sign out button, and closes it by clicking the button again", async () => {
    renderShell();
    const chip = await userMenuButton();
    // Closed: no Sign out to be seen.
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    await userEvent.click(chip);
    expect(chip).toHaveAttribute("aria-expanded", "true");
    const panel = document.getElementById(chip.getAttribute("aria-controls") ?? "");
    expect(panel).not.toBeNull();
    expect(panel).toBeVisible();
    // A disclosure, not an ARIA menu.
    expect(screen.queryByRole("menu")).toBeNull();
    expect(within(panel as HTMLElement).getByRole("button", { name: "Sign out" })).toBeVisible();
    await userEvent.click(chip);
    expect(chip).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });

  it("Tab moves from the user menu button into its panel, to Sign out", async () => {
    renderShell();
    const chip = await userMenuButton();
    await userEvent.click(chip);
    expect(chip).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Sign out" })).toHaveFocus();
  });

  it("closes the user menu on Escape, with focus back on the button", async () => {
    renderShell();
    const chip = await userMenuButton();
    await userEvent.click(chip);
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Sign out" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(chip).toHaveAttribute("aria-expanded", "false");
    expect(chip).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });

  it("closes the user menu on a click outside, with focus back on the button", async () => {
    renderShell();
    const chip = await userMenuButton();
    await userEvent.click(chip);
    await userEvent.click(screen.getByRole("navigation", { name: "Breadcrumb" }));
    expect(chip).toHaveAttribute("aria-expanded", "false");
    await vi.waitFor(() => expect(chip).toHaveFocus());
  });

  it("a click outside on something focusable closes the menu and leaves focus there", async () => {
    renderShell();
    const chip = await userMenuButton();
    await userEvent.click(chip);
    const bell = within(topBar()).getByRole("link", { name: /^Alerts/ });
    // A pointer press only (the link would navigate): the browser focuses the link on press.
    await userEvent.pointer({ keys: "[MouseLeft>]", target: bell });
    expect(chip).toHaveAttribute("aria-expanded", "false");
    await new Promise((r) => setTimeout(r, 5));
    expect(bell).toHaveFocus();
  });

  it("signs out from the user menu", async () => {
    renderShell();
    const chip = await userMenuButton();
    await userEvent.click(chip);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/auth/logout"))).toBe(true);
    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in"));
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

describe("No top-bar case search (R7; UX-4 lives on All applications' toolbar)", () => {
  it.each(["LOAN_OFFICER", "APPROVER", "LOAN_OPERATIONS", "COMPLIANCE", "ADMIN"])(
    "gives %s no search box in the shell",
    async (role) => {
      me = { id: "STF-X", fullName: "Xavier Cruz", role };
      location.pathname = "/cases";
      location.search = "?q=Maria";
      renderShell();
      await screen.findAllByText("Xavier Cruz");
      expect(screen.queryByRole("search")).toBeNull();
      expect(screen.queryByRole("searchbox")).toBeNull();
      expect(screen.queryByRole("button", { name: "Find applications" })).toBeNull();
    },
  );

  it("names no control plain Search (the audit log's own button is)", async () => {
    renderShell();
    await screen.findAllByText("Paolo Tan");
    expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
  });
});
