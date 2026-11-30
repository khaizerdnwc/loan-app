import { ToastProvider } from "@loan/ui";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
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
    const bell = within(topBar()).getByRole("button", { name: /^Alerts/ });
    // A pointer press only (a click would open its panel): the browser focuses the bell on press.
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

  it("puts a bell button whose count equals the /notifications unread figure, never named like the nav link", async () => {
    const state = { unread: 2 };
    stubAlertsAndQueue(state);
    renderShell();
    await screen.findAllByText("Paolo Tan");
    const bell = await within(topBar()).findByRole("button", {
      name: "Alerts, 2 unread",
    });
    // A disclosure (R9, UX-15), no longer a link.
    expect(bell.tagName).toBe("BUTTON");
    expect(bell).not.toHaveAttribute("href");
    expect(within(bell).getByTestId("bell-count")).toHaveTextContent(/^2$/);
    // The journeys click the one link named "Notifications" (Playwright matches by substring,
    // ignoring case): the nav item, with the bell's panel closed and open.
    const notificationLinks = () =>
      screen
        .getAllByRole("link", { hidden: true })
        .filter(
          (l) =>
            /notifications/i.test(l.textContent ?? "") ||
            /notifications/i.test(l.getAttribute("aria-label") ?? ""),
        );
    expect(notificationLinks()).toHaveLength(1);
    expect(notificationLinks()[0]?.closest('nav[aria-label="Main"]')).not.toBeNull();
    await userEvent.click(bell);
    await screen.findByRole("button", { name: "View all notifications" });
    expect(notificationLinks()).toHaveLength(1);
    await userEvent.click(bell);
    state.unread = 0;
    await userEvent.click(screen.getByRole("button", { name: "Do something" }));
    await vi.waitFor(() => expect(bell).toHaveAccessibleName("Alerts, 0 unread"));
    expect(within(bell).queryByTestId("bell-count")).toBeNull();
  });

  it("puts the Breadcrumb landmark in the top bar, after the Menu button (R8b)", async () => {
    renderShell();
    await screen.findAllByText("Paolo Tan");
    const crumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(topBar()).toContainElement(crumb);
    expect(crumb.closest("main")).toBeNull();
    expect(within(crumb).getByText("Work queue")).toHaveAttribute("aria-current", "page");
    // Left to right: Menu, the breadcrumb, then the search, the bell and the user menu.
    const order = [
      screen.getByRole("button", { name: "Menu" }),
      crumb,
      screen.getByRole("combobox", { name: "Search screens and cases" }),
      within(topBar()).getByRole("button", { name: /^Alerts/ }),
      screen.getByRole("button", { name: "Paolo Tan, Loan officer" }),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(
        (order[i - 1] as HTMLElement).compareDocumentPosition(order[i] as HTMLElement) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    // Under 860px it hides; the case header carries the reference instead (U-6).
    expect(crumb).toHaveClass("hidden", "min-[860px]:flex");
  });
});

describe("the user menu panel and chip (R8b)", () => {
  it("lists only the actions: one Sign out row, with no avatar, name or role in the panel", async () => {
    renderShell();
    const chip = await userMenuButton();
    await userEvent.click(chip);
    const panel = document.getElementById(chip.getAttribute("aria-controls") ?? "") as HTMLElement;
    const buttons = within(panel).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Sign out"]);
    // An explicit list role: WebKit drops it from a list with list-style none.
    expect(within(panel).getByRole("list")).toHaveAttribute("role", "list");
    expect(panel).not.toHaveTextContent("Paolo Tan");
    expect(panel).not.toHaveTextContent("Loan officer");
    expect(panel).not.toHaveTextContent("PT");
    // A menu-like row: full width, an icon and the label, a hover tint.
    const row = buttons[0] as HTMLElement;
    expect(row).toHaveClass("w-full", "hover:bg-mist-100");
    expect(row.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    // The chip keeps the person's name for the browser journeys.
    expect(chip).toHaveAccessibleName("Paolo Tan, Loan officer");
  });

  it("insets the avatar evenly: the same padding on every side, text no taller than the circle", async () => {
    renderShell();
    const chip = await userMenuButton();
    // 1px border + 5px + the 32px circle + 5px + 1px = 44px, the bell's height.
    expect(chip).toHaveClass("p-1.25", "rounded-full");
    expect(within(topBar()).getByRole("button", { name: /^Alerts/ })).toHaveClass("size-11");
    const avatar = chip.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(avatar).toHaveClass("size-8");
    // Two 16px lines (32px) beside a 32px circle: the text never stretches the chip.
    const lines = chip.querySelectorAll("span.block");
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line).toHaveClass("leading-4");
  });
});

/** A case as GET /cases?view=all lists it, for the search. */
function caseRow(id: string, reference: string, applicantName: string, status = "REVIEW") {
  return {
    id,
    reference,
    applicantName,
    status,
    requestedAmount: "150000.00",
    requestedTenorMonths: 24,
    productCode: "PL",
    outcome: "REFER",
    ownerId: null,
    ownerName: null,
  };
}

const SEARCH_CASES = [
  caseRow("c1", "APP-1001", "Maria Santos"),
  caseRow("c2", "APP-1002", "Jose Rizal", "APPROVAL"),
  caseRow("c3", "APP-1003", "Mark Dela Cruz", "DISBURSED"),
];

/** Answer the search's reads: every case, and the applicant register. */
function stubSearchData(
  cases: ReturnType<typeof caseRow>[] = SEARCH_CASES,
  applicants: { id: string; fullName: string }[] = [{ id: "APL-MARIA", fullName: "Maria Santos" }],
) {
  const base = fetchMock.getMockImplementation() as (url: string) => Promise<Response>;
  fetchMock.mockImplementation(async (url: string) => {
    if (url.includes("/cases?view=all"))
      return new Response(JSON.stringify({ items: cases }), { status: 200 });
    if (url.endsWith("/applicants"))
      return new Response(JSON.stringify(applicants), { status: 200 });
    return base(url);
  });
}

const searchCalls = () =>
  fetchMock.mock.calls.filter(([u]) => String(u).includes("/cases?view=all")).length;

async function searchField(name = "Search screens and cases"): Promise<HTMLElement> {
  return screen.findByRole("combobox", { name });
}

describe("the top bar's global search (R8b, UX-13)", () => {
  beforeEach(() => router.push.mockClear());

  it("is an APG combobox with a listbox popup, named for what it finds", async () => {
    renderShell();
    const box = await searchField();
    expect(topBar()).toContainElement(box);
    expect(box).toHaveAttribute("aria-autocomplete", "list");
    expect(box).toHaveAttribute("aria-expanded", "false");
    expect(box).not.toHaveAttribute("aria-activedescendant");
    expect(box).toHaveAttribute("placeholder", "Search screens, customers or references");
    const list = document.getElementById(box.getAttribute("aria-controls") ?? "");
    expect(list).toHaveAttribute("role", "listbox");
  });

  it("fetches the cases on first use only, not with the page, and reuses them", async () => {
    stubSearchData();
    renderShell();
    const box = await searchField();
    expect(searchCalls()).toBe(0);
    await userEvent.click(box);
    await vi.waitFor(() => expect(searchCalls()).toBe(1));
    await userEvent.tab();
    await userEvent.click(box);
    await userEvent.type(box, "ma");
    // The results came from the list already read.
    await screen.findByRole("group", { name: "Cases" });
    expect(searchCalls()).toBe(1);
  });

  it("reads the cases again once the minute's cache has run out", async () => {
    stubSearchData();
    renderShell();
    const box = await searchField();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await userEvent.click(box);
      await vi.waitFor(() => expect(searchCalls()).toBe(1));
      // Within the minute: the cached list serves.
      vi.setSystemTime(Date.now() + 59_000);
      await userEvent.tab();
      await userEvent.click(box);
      expect(searchCalls()).toBe(1);
      // Past it: a fresh read on the next use.
      vi.setSystemTime(Date.now() + 2_000);
      await userEvent.tab();
      await userEvent.click(box);
      await vi.waitFor(() => expect(searchCalls()).toBe(2));
    } finally {
      vi.useRealTimers();
    }
  });

  it("searches once per pause in typing: each keystroke restarts the 250ms wait", async () => {
    stubSearchData();
    renderShell();
    const box = await searchField();
    await userEvent.click(box);
    await vi.waitFor(() => expect(searchCalls()).toBe(1));
    const live = document.querySelector('[aria-live="polite"]') as HTMLElement;
    const heard: string[] = [];
    const observer = new MutationObserver(() => heard.push(live.textContent ?? ""));
    observer.observe(live, { childList: true, characterData: true, subtree: true });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // fireEvent, not userEvent: Testing Library's async wrapper waits on a real setTimeout.
      fireEvent.change(box, { target: { value: "ma" } });
      await act(() => vi.advanceTimersByTimeAsync(200));
      expect(screen.queryAllByRole("option")).toHaveLength(0);
      fireEvent.change(box, { target: { value: "mar" } });
      // 400ms after "ma", but only 200ms after "r": still waiting, nothing searched for "ma".
      await act(() => vi.advanceTimersByTimeAsync(200));
      expect(screen.queryAllByRole("option")).toHaveLength(0);
      expect(
        within(screen.getByTestId("global-search-results")).getByText("Searching…"),
      ).toBeVisible();
      await act(() => vi.advanceTimersByTimeAsync(60));
    } finally {
      vi.useRealTimers();
      observer.disconnect();
    }
    // One search, for "mar": Maria and Mark.
    expect(
      within(screen.getByRole("group", { name: "Cases" }))
        .getAllByRole("option")
        .map((o) => o.textContent?.slice(0, 8)),
    ).toEqual(["APP-1001", "APP-1003"]);
    // The live region went from Searching… straight to one result count.
    expect(heard.filter((h) => /results?$/.test(h))).toHaveLength(1);
  });

  it("opens at two characters after a pause, saying Searching… first, then groups the results", async () => {
    stubSearchData();
    renderShell();
    const box = await searchField();
    await userEvent.type(box, "m");
    expect(box).toHaveAttribute("aria-expanded", "false");
    await userEvent.type(box, "a");
    expect(box).toHaveAttribute("aria-expanded", "true");
    // Within the 250ms pause: a status line, not an option.
    expect(
      within(screen.getByTestId("global-search-results")).getByText("Searching…"),
    ).toBeVisible();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    const cases = await screen.findByRole("group", { name: "Cases" });
    expect(
      within(screen.getByTestId("global-search-results")).queryByText("Searching…"),
    ).toBeNull();
    // "ma": Email and file intake (a screen containing it), Maria and Mark (cases), Maria
    // (the applicant register), then See all.
    expect(
      within(screen.getByRole("group", { name: "Screens" }))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Email and file intakeMy work"]);
    const caseOptions = within(cases).getAllByRole("option");
    expect(caseOptions.map((o) => o.textContent)).toEqual([
      "APP-1001Maria SantosIn review₱150,000.00",
      "APP-1003Mark Dela CruzDisbursed₱150,000.00",
    ]);
    expect(
      within(screen.getByRole("group", { name: "Customers" })).getAllByRole("option"),
    ).toHaveLength(1);
    const options = screen.getAllByRole("option");
    expect(options.at(-1)).toHaveTextContent("See all results for ‘ma’");
    // The live region says how many, never the query.
    const live = document.querySelector('[aria-live="polite"]') as HTMLElement;
    expect(live).toHaveTextContent("4 results");
    expect(live.textContent).not.toContain("ma ");
  });

  it("moves through the options with the arrows while focus stays in the field", async () => {
    stubSearchData();
    renderShell();
    const box = await searchField();
    await userEvent.type(box, "app-100");
    await screen.findByRole("group", { name: "Cases" });
    const options = screen.getAllByRole("option");
    // Nothing is active until an arrow is pressed.
    expect(box).not.toHaveAttribute("aria-activedescendant");
    expect(options.every((o) => o.getAttribute("aria-selected") === "false")).toBe(true);
    await userEvent.keyboard("{ArrowDown}");
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute("aria-activedescendant", options[0]?.id);
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{ArrowDown}");
    expect(box).toHaveAttribute("aria-activedescendant", options[1]?.id);
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    // Up from the first wraps to the last: See all.
    expect(box).toHaveAttribute("aria-activedescendant", options.at(-1)?.id);
  });

  it("marks the active option with a 2px gold ring and keeps its captions at AA contrast", async () => {
    stubSearchData();
    renderShell();
    const box = await searchField();
    await userEvent.type(box, "ma");
    await screen.findByRole("group", { name: "Cases" });
    // Each option in turn, captions and icons included (mist-500 on the mist-100 tint is
    // 4.19:1; mist-600 passes).
    for (const option of screen.getAllByRole("option")) {
      await userEvent.keyboard("{ArrowDown}");
      expect(option).toHaveAttribute("aria-selected", "true");
      expect(option).toHaveClass("ring-2", "ring-inset", "ring-gold-700", "bg-mist-100");
      expect(option.querySelectorAll('[class*="text-mist-500"]')).toHaveLength(0);
    }
  });

  it("Enter on an option goes there and clears the field", async () => {
    stubSearchData();
    renderShell();
    const box = await searchField();
    await userEvent.type(box, "app-1002");
    await screen.findByRole("group", { name: "Cases" });
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(router.push).toHaveBeenCalledWith("/cases/c2");
    expect(box).toHaveValue("");
    expect(box).toHaveAttribute("aria-expanded", "false");
  });

  it("Enter with no active option runs See all: All applications searching every case", async () => {
    stubSearchData();
    renderShell();
    const box = await searchField();
    await userEvent.type(box, "Maria{Enter}");
    expect(router.push).toHaveBeenCalledWith("/cases?scope=all&q=Maria");
    expect(box).toHaveValue("");
  });

  it("a click on an option goes there; a customer with one case opens it", async () => {
    stubSearchData();
    renderShell();
    const box = await searchField();
    await userEvent.type(box, "maria");
    const customers = await screen.findByRole("group", { name: "Customers" });
    const maria = within(customers).getByRole("option");
    expect(maria).toHaveTextContent("Maria Santos1 application");
    await userEvent.click(maria);
    expect(router.push).toHaveBeenCalledWith("/cases/c1");
    await userEvent.type(box, "jose");
    await userEvent.click(
      within(await screen.findByRole("group", { name: "Cases" })).getByRole("option", {
        name: /APP-1002/,
      }),
    );
    expect(router.push).toHaveBeenLastCalledWith("/cases/c2");
  });

  it("counts each customer's applications: none, or several opening All applications by name", async () => {
    stubSearchData(
      [...SEARCH_CASES, caseRow("c4", "APP-1004", "Jose Rizal", "DECLINED")],
      [
        { id: "APL-JOSE", fullName: "Jose Rizal" },
        { id: "APL-JOSEFA", fullName: "Josefa Llanes" },
      ],
    );
    renderShell();
    const box = await searchField();
    await userEvent.type(box, "jose");
    const customers = await screen.findByRole("group", { name: "Customers" });
    const [jose, josefa] = within(customers).getAllByRole("option");
    expect(jose).toHaveTextContent("Jose Rizal2 applications");
    expect(josefa).toHaveTextContent("Josefa LlanesNo applications yet");
    await userEvent.click(jose as HTMLElement);
    expect(router.push).toHaveBeenCalledWith("/cases?scope=all&q=Jose%20Rizal");
  });

  it("under 860px, opens from its icon button; Escape twice closes the list, then the field, back to the button", async () => {
    stubSearchData();
    renderShell();
    const opener = await screen.findByRole("button", { name: "Find a screen or case" });
    expect(opener).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(opener);
    const box = await searchField();
    expect(box).toHaveFocus();
    expect(screen.getByRole("button", { name: "Close search" })).toBeInTheDocument();
    await userEvent.type(box, "ma");
    await screen.findByRole("group", { name: "Cases" });
    await userEvent.keyboard("{Escape}");
    expect(box).toHaveAttribute("aria-expanded", "false");
    expect(box).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(opener).toHaveFocus();
    expect(opener).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Close search" })).toBeNull();
  });

  it("under 860px, Close search shuts the field and hands focus back to the icon button", async () => {
    renderShell();
    const opener = await screen.findByRole("button", { name: "Find a screen or case" });
    await userEvent.click(opener);
    expect(await searchField()).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Close search" }));
    expect(opener).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Close search" })).toBeNull();
  });

  it("under 860px, tabbing out past Close search closes the field, so it never covers the focus", async () => {
    renderShell();
    const opener = await screen.findByRole("button", { name: "Find a screen or case" });
    await userEvent.click(opener);
    const box = await searchField();
    expect(box).toHaveFocus();
    await userEvent.tab();
    const close = screen.getByRole("button", { name: "Close search" });
    expect(close).toHaveFocus();
    await userEvent.tab();
    // Focus moved on (to the bell); the overlay is gone, not left open over it.
    expect(screen.queryByRole("button", { name: "Close search" })).toBeNull();
    expect(opener).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("global-search")).not.toContainElement(
      document.activeElement as HTMLElement,
    );
    expect(within(topBar()).getByRole("button", { name: /^Alerts/ })).toHaveFocus();
  });

  it("under 860px, Escape on Close search closes the field with focus back on the icon button", async () => {
    renderShell();
    const opener = await screen.findByRole("button", { name: "Find a screen or case" });
    await userEvent.click(opener);
    await searchField();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Close search" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(opener).toHaveFocus();
    expect(opener).toHaveAttribute("aria-expanded", "false");
  });

  it("Escape closes the results; nothing found says so as a status line", async () => {
    stubSearchData();
    renderShell();
    const box = await searchField();
    await userEvent.type(box, "zzzz");
    expect(
      await within(screen.getByTestId("global-search-results")).findByText("No results found"),
    ).toBeVisible();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    await userEvent.keyboard("{Escape}");
    expect(box).toHaveAttribute("aria-expanded", "false");
    expect(box).toHaveFocus();
  });

  it("gives the administrator screens only: no case read, no See all", async () => {
    me = { id: "STF-LEO", fullName: "Leo Santiago", role: "ADMIN" };
    stubSearchData();
    renderShell();
    const box = await searchField("Search screens");
    expect(box).toHaveAttribute("placeholder", "Search screens");
    await userEvent.type(box, "au");
    const screens = await screen.findByRole("group", { name: "Screens" });
    // Ranked: starts with "au" (Audit log, Automation controls) before containing it.
    expect(
      within(screens)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Audit logCompliance", "Automation controlsSystem"]);
    expect(screen.queryByRole("group", { name: "Cases" })).toBeNull();
    expect(screen.queryByText(/See all results/)).toBeNull();
    expect(searchCalls()).toBe(0);
    await userEvent.keyboard("{Enter}");
    expect(router.push).not.toHaveBeenCalled();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(router.push).toHaveBeenCalledWith("/audit");
  });

  it("offers customers to the loan officer only (GET /applicants is theirs)", async () => {
    me = { id: "STF-ANA", fullName: "Ana Reyes", role: "APPROVER" };
    stubSearchData();
    renderShell();
    const box = await searchField();
    expect(box).toHaveAttribute("placeholder", "Search screens or references");
    await userEvent.type(box, "maria");
    await screen.findByRole("group", { name: "Cases" });
    expect(screen.queryByRole("group", { name: "Customers" })).toBeNull();
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith("/applicants"))).toBe(false);
  });

  it.each(["LOAN_OFFICER", "APPROVER", "LOAN_OPERATIONS", "COMPLIANCE", "ADMIN"] as const)(
    "names no %s control plain Search, and no search name holds a nav label",
    async (role) => {
      me = { id: "STF-X", fullName: "Xavier Cruz", role };
      renderShell();
      await screen.findAllByText("Xavier Cruz");
      expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
      expect(screen.queryByRole("searchbox")).toBeNull();
      // The icon button names what the role can find.
      const opener = role === "ADMIN" ? "Find a screen" : "Find a screen or case";
      const names = [
        screen.getByRole("combobox").getAttribute("aria-label") ?? "",
        screen.getByRole("button", { name: opener }).getAttribute("aria-label") ?? "",
      ];
      const labels = navFor(role).flatMap((g) => g.items.map((i) => i.label.toLowerCase()));
      for (const name of names) {
        expect(name).not.toBe("Search");
        for (const label of labels) expect(name.toLowerCase()).not.toContain(label);
      }
    },
  );
});
