import { ToastProvider } from "@loan/ui";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, vi } from "vitest";
import NotificationsPage from "@/app/(staff)/notifications/page";
import { ALERTS_PANEL_LIMIT } from "@/components/alerts-panel";
import { AppShell } from "@/components/app-shell";
import { SessionProvider } from "@/lib/session";

/**
 * The top bar's bell and its quick alerts panel (R9, UX-15): a disclosure over the shell's
 * own `GET /notifications`, whose items open their case and are marked read through the
 * existing `POST /notifications/:id/read`.
 */

const { router, location } = vi.hoisted(() => ({
  router: { replace: vi.fn(), push: vi.fn() },
  location: { pathname: "/queue", search: "" },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => location.pathname,
  useSearchParams: () => new URLSearchParams(location.search),
}));

interface Alert {
  id: string;
  kind: string;
  title: string;
  caseId: string | null;
  caseReference: string | null;
  forRole: string | null;
  createdAt: string;
  readAt: string | null;
  readByName: string | null;
}

const alert = (n: number, over: Partial<Alert> = {}): Alert => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  kind: "APPROVAL_WAITING",
  title: `APP-10${String(n).padStart(2, "0")} is waiting for your approval`,
  caseId: `case-${n}`,
  caseReference: `APP-10${String(n).padStart(2, "0")}`,
  forRole: "APPROVER",
  createdAt: "2026-11-30T02:00:00.000Z",
  readAt: null,
  readByName: null,
  ...over,
});

/** The server's alerts; the read endpoint marks one read here, as the API would. */
let server: { items: Alert[]; failList: boolean; failRead: boolean };
let fetchMock: ReturnType<typeof vi.fn>;

const listBody = () => ({
  items: server.items,
  unread: server.items.filter((a) => !a.readAt).length,
});

beforeEach(() => {
  location.pathname = "/queue";
  router.push.mockReset();
  server = { items: [], failList: false, failRead: false };
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url.endsWith("/auth/me"))
      return json({ id: "STF-RINA", fullName: "Rina Cruz", role: "APPROVER" });
    const read = url.match(/\/notifications\/([^/]+)\/read$/);
    if (read && init?.method === "POST") {
      if (server.failRead)
        return json({ title: "Unavailable", status: 503, detail: "Try again shortly." }, 503);
      const a = server.items.find((x) => x.id === read[1]) as Alert;
      a.readAt = "2026-11-30T03:00:00.000Z";
      a.readByName = "Rina Cruz";
      return json(a);
    }
    if (url.endsWith("/notifications")) {
      if (server.failList)
        return json(
          { title: "Unavailable", status: 503, detail: "The alerts service is busy." },
          503,
        );
      return json(listBody());
    }
    if (url.includes("/simulation/services")) return json([]);
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const renderShell = () =>
  render(
    <ToastProvider>
      <SessionProvider fallback={<p>Checking…</p>}>
        <AppShell>
          <p>Page</p>
        </AppShell>
      </SessionProvider>
    </ToastProvider>,
  );

// The shell's top bar is the first banner (a page's card headers may be banners in jsdom).
const topBar = () => screen.getAllByRole("banner")[0] as HTMLElement;

async function bell(name: string | RegExp = /^Alerts/): Promise<HTMLElement> {
  await screen.findAllByText("Rina Cruz");
  return within(topBar()).findByRole("button", { name });
}

const panelOf = (b: HTMLElement) =>
  document.getElementById(b.getAttribute("aria-controls") ?? "") as HTMLElement;

const readCalls = () =>
  fetchMock.mock.calls.filter(
    ([url, init]) => /\/notifications\/[^/]+\/read$/.test(String(url)) && init?.method === "POST",
  );

describe("the top bar's alerts panel (R9, UX-15)", () => {
  it("is a disclosure button: aria-expanded and aria-controls, no aria-haspopup, panel hidden until opened", async () => {
    server.items = [alert(1)];
    renderShell();
    const b = await bell("Alerts, 1 unread");
    expect(b.tagName).toBe("BUTTON");
    expect(b).toHaveAttribute("aria-expanded", "false");
    expect(b).not.toHaveAttribute("aria-haspopup");
    const panel = panelOf(b);
    expect(panel).not.toBeNull();
    expect(panel).not.toBeVisible();
    await userEvent.click(b);
    expect(b).toHaveAttribute("aria-expanded", "true");
    expect(panel).toBeVisible();
    expect(screen.queryByRole("menu")).toBeNull();
    // Opening reads the alerts again: the server is the source of truth.
    const listReads = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith("/notifications"),
    );
    expect(listReads.length).toBeGreaterThanOrEqual(2);
    await userEvent.click(b);
    expect(b).toHaveAttribute("aria-expanded", "false");
    expect(panel).not.toBeVisible();
  });

  it("is named Alerts until the count is known, and never holds the nav label", async () => {
    server.failList = true;
    renderShell();
    const b = await bell("Alerts");
    expect(b).toHaveAccessibleName("Alerts");
    expect(b.getAttribute("aria-label")).not.toMatch(/notifications/i);
  });

  it(`lists the newest ${ALERTS_PANEL_LIMIT} alerts, unread ones marked by a dot, bold text and an sr-only word`, async () => {
    server.items = Array.from({ length: ALERTS_PANEL_LIMIT + 2 }, (_, i) =>
      alert(i + 1, i === 1 ? { readAt: "2026-11-30T02:30:00.000Z", readByName: "Ben" } : {}),
    );
    renderShell();
    const b = await bell();
    await userEvent.click(b);
    const panel = panelOf(b);
    const list = await within(panel).findByRole("list");
    const rows = within(list).getAllByRole("button");
    expect(rows).toHaveLength(ALERTS_PANEL_LIMIT);
    expect(rows[0]).toHaveTextContent("APP-1001 is waiting for your approval");
    // Unread: the name says so, the title is bold, and a dot is drawn (aria-hidden).
    const unreadRow = rows[0] as HTMLElement;
    expect(unreadRow).toHaveAccessibleName(/^Unread: APP-1001 is waiting for your approval/);
    expect(within(unreadRow).getByText("Unread:")).toHaveClass("sr-only");
    expect(within(unreadRow).getByText(/is waiting for your approval/)).toHaveClass("font-bold");
    expect(unreadRow.querySelector('[aria-hidden="true"]')).toHaveClass("bg-gold-600");
    // Read: none of the three marks.
    const readRow = rows[1] as HTMLElement;
    expect(readRow).toHaveAccessibleName(/^APP-1002 is waiting for your approval/);
    expect(within(readRow).queryByText("Unread:")).toBeNull();
    expect(within(readRow).getByText(/is waiting for your approval/)).not.toHaveClass("font-bold");
    expect(readRow.querySelector('[aria-hidden="true"]')).not.toHaveClass("bg-gold-600");
    // The panel's own header says the unread count.
    expect(panel).toHaveTextContent(`${ALERTS_PANEL_LIMIT + 1} unread`);
  });

  it("opening an unread alert marks it read through the existing endpoint, navigates to its case and updates the badge", async () => {
    server.items = [alert(1), alert(2)];
    renderShell();
    const b = await bell("Alerts, 2 unread");
    expect(within(b).getByTestId("bell-count")).toHaveTextContent(/^2$/);
    await userEvent.click(b);
    const row = await within(panelOf(b)).findByRole("button", {
      name: /^Unread: APP-1001 is waiting/,
    });
    await userEvent.click(row);
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/cases/case-1"));
    expect(readCalls()).toHaveLength(1);
    expect(String(readCalls()[0]?.[0])).toMatch(`/notifications/${alert(1).id}/read`);
    // The panel closed; the bell re-read the server, so the badge counts one fewer.
    expect(b).toHaveAttribute("aria-expanded", "false");
    await vi.waitFor(() => expect(b).toHaveAccessibleName("Alerts, 1 unread"));
    expect(within(b).getByTestId("bell-count")).toHaveTextContent(/^1$/);
  });

  it("opening an alert already read navigates without marking it again; one with no case opens Notifications", async () => {
    server.items = [
      alert(1, { readAt: "2026-11-30T02:30:00.000Z", readByName: "Ben" }),
      alert(2, { caseId: null, caseReference: null, title: "A holiday was added" }),
    ];
    renderShell();
    const b = await bell();
    await userEvent.click(b);
    await userEvent.click(
      await within(panelOf(b)).findByRole("button", { name: /^APP-1001 is waiting/ }),
    );
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/cases/case-1"));
    expect(readCalls()).toHaveLength(0);
    await userEvent.click(b);
    await userEvent.click(
      await within(panelOf(b)).findByRole("button", { name: /A holiday was added/ }),
    );
    await vi.waitFor(() => expect(router.push).toHaveBeenLastCalledWith("/notifications"));
    expect(readCalls()).toHaveLength(1);
  });

  it("when marking read fails, still opens the case and says what failed", async () => {
    server.items = [alert(1)];
    server.failRead = true;
    renderShell();
    const b = await bell("Alerts, 1 unread");
    await userEvent.click(b);
    await userEvent.click(await within(panelOf(b)).findByRole("button", { name: /APP-1001/ }));
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/cases/case-1"));
    expect(await screen.findByText(/was not marked read: Try again shortly\./)).toBeVisible();
    expect(b).toHaveAccessibleName("Alerts, 1 unread");
  });

  it("on the Notifications page, marking an alert read from the panel re-reads the page's list too", async () => {
    location.pathname = "/notifications";
    server.items = [alert(1, { caseId: null, caseReference: null, title: "A holiday was added" })];
    render(
      <ToastProvider>
        <SessionProvider fallback={<p>Checking…</p>}>
          <AppShell>
            <NotificationsPage />
          </AppShell>
        </SessionProvider>
      </ToastProvider>,
    );
    const page = await screen.findByRole("list", { name: "Alerts" });
    const item = within(page).getByRole("listitem");
    expect(item).toHaveTextContent("New");
    const b = await bell("Alerts, 1 unread");
    await userEvent.click(b);
    await userEvent.click(
      await within(panelOf(b)).findByRole("button", { name: /A holiday was added/ }),
    );
    // Already on the page it leads to: the panel closes with focus on the bell, no navigation.
    await vi.waitFor(() => expect(b).toHaveAttribute("aria-expanded", "false"));
    expect(b).toHaveFocus();
    expect(router.push).not.toHaveBeenCalled();
    // The page re-read the server: the alert is read there as well, and the bell says 0.
    await vi.waitFor(() =>
      expect(
        within(screen.getByRole("list", { name: "Alerts" })).getByRole("listitem"),
      ).not.toHaveTextContent("New"),
    );
    await vi.waitFor(() => expect(b).toHaveAccessibleName("Alerts, 0 unread"));
  });

  it("View all notifications closes the panel and goes to /notifications", async () => {
    server.items = [alert(1)];
    renderShell();
    const b = await bell();
    await userEvent.click(b);
    await userEvent.click(
      within(panelOf(b)).getByRole("button", { name: "View all notifications" }),
    );
    expect(router.push).toHaveBeenCalledWith("/notifications");
    expect(b).toHaveAttribute("aria-expanded", "false");
  });

  it("says No alerts yet when there are none, and still offers View all notifications", async () => {
    renderShell();
    const b = await bell("Alerts, 0 unread");
    await userEvent.click(b);
    const panel = panelOf(b);
    expect(await within(panel).findByText("No alerts yet")).toBeVisible();
    expect(within(panel).queryByRole("list")).toBeNull();
    expect(within(panel).getByRole("button", { name: "View all notifications" })).toBeVisible();
    expect(within(b).queryByTestId("bell-count")).toBeNull();
  });

  it("shows a loading line while the first read is out, then the alerts", async () => {
    let release: () => void = () => {};
    const base = fetchMock.getMockImplementation() as (
      url: string,
      init?: RequestInit,
    ) => Promise<Response>;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/notifications"))
        await new Promise<void>((r) => {
          release = r;
        });
      return base(url, init);
    });
    server.items = [alert(1)];
    renderShell();
    const b = await bell("Alerts");
    await userEvent.click(b);
    expect(within(panelOf(b)).getByRole("status")).toHaveTextContent("Loading alerts…");
    release();
    // The open triggered a second read; let every pending one finish.
    await vi.waitFor(() => {
      release();
      expect(within(panelOf(b)).queryByRole("status")).toBeNull();
    });
    expect(await within(panelOf(b)).findByRole("list")).toBeVisible();
  });

  it("on a failed read says why and still offers View all notifications", async () => {
    server.failList = true;
    renderShell();
    const b = await bell("Alerts");
    await userEvent.click(b);
    const panel = panelOf(b);
    expect(
      await within(panel).findByText(
        /The alerts could not be loaded: The alerts service is busy\./,
      ),
    ).toBeVisible();
    expect(within(panel).getByRole("button", { name: "View all notifications" })).toBeVisible();
    // Try again reads the alerts again, here and on the bell.
    server.failList = false;
    server.items = [alert(1)];
    await userEvent.click(within(panel).getByRole("button", { name: "Try again" }));
    expect(await within(panel).findByRole("list")).toBeVisible();
    expect(within(panel).queryByText(/could not be loaded/)).toBeNull();
    await vi.waitFor(() => expect(b).toHaveAccessibleName("Alerts, 1 unread"));
  });

  it("says each alert's audience, warns that opening an unread role alert reads it for the role, and names who read it", async () => {
    server.items = [
      alert(1),
      alert(2, { forRole: null, title: "APP-1002 is now yours" }),
      alert(3, { readAt: "2026-11-30T02:30:00.000Z", readByName: "Ben Castro" }),
      alert(4, {
        forRole: null,
        title: "APP-1004 was returned to you",
        readAt: "2026-11-30T02:40:00.000Z",
        readByName: "Rina Cruz",
      }),
    ];
    renderShell();
    const b = await bell();
    await userEvent.click(b);
    const panel = panelOf(b);
    await within(panel).findByRole("list");
    const note = "Opening marks it read for everyone in your role";
    // An unread role alert: its audience, and the note, visible and in the button's name.
    const roleUnread = within(panel).getByRole("button", { name: /APP-1001 is waiting/ });
    expect(roleUnread).toHaveTextContent("For your role");
    expect(within(roleUnread).getByText(note)).toBeVisible();
    expect(roleUnread).toHaveAccessibleName(new RegExp(`For your role.*${note}$`));
    // A personal alert: "For you", and no note (opening it reads it for you alone).
    const personal = within(panel).getByRole("button", { name: /APP-1002 is now yours/ });
    expect(personal).toHaveTextContent("For you");
    expect(personal).not.toHaveTextContent("For your role");
    expect(personal).not.toHaveTextContent(note);
    // A read role alert: who read it, as the Notifications page says; no note.
    const roleRead = within(panel).getByRole("button", { name: /APP-1003 is waiting/ });
    expect(roleRead).toHaveTextContent("For your role");
    expect(roleRead).toHaveTextContent("Read by Ben Castro");
    expect(roleRead).not.toHaveTextContent(note);
    // A read personal alert names no reader (it was you), as on the page.
    const personalRead = within(panel).getByRole("button", { name: /APP-1004 was returned/ });
    expect(personalRead).toHaveTextContent("For you");
    expect(personalRead).not.toHaveTextContent("Read by");
  });

  it("keeps focus while opening: the row stays focusable (aria-disabled, not disabled), a second click is ignored, then focus lands on the bell", async () => {
    let releaseRead: () => void = () => {};
    const base = fetchMock.getMockImplementation() as (
      url: string,
      init?: RequestInit,
    ) => Promise<Response>;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (/\/read$/.test(String(url)))
        await new Promise<void>((r) => {
          releaseRead = r;
        });
      return base(url, init);
    });
    server.items = [alert(1), alert(2)];
    renderShell();
    const b = await bell("Alerts, 2 unread");
    await userEvent.click(b);
    const row = await within(panelOf(b)).findByRole("button", { name: /APP-1001 is waiting/ });
    const other = within(panelOf(b)).getByRole("button", { name: /APP-1002 is waiting/ });
    await userEvent.click(row);
    await vi.waitFor(() => expect(row).toHaveAttribute("aria-busy", "true"));
    expect(row).toHaveAttribute("aria-disabled", "true");
    expect(other).toHaveAttribute("aria-disabled", "true");
    expect(row).not.toBeDisabled();
    expect(row).toHaveFocus();
    await userEvent.click(other);
    expect(readCalls()).toHaveLength(1);
    releaseRead();
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/cases/case-1"));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(b).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
  });

  it("Tab moves from the bell into the panel", async () => {
    server.items = [alert(1)];
    renderShell();
    const b = await bell("Alerts, 1 unread");
    await userEvent.click(b);
    await within(panelOf(b)).findByRole("list");
    expect(b).toHaveFocus();
    await userEvent.tab();
    expect(within(panelOf(b)).getByRole("button", { name: /APP-1001/ })).toHaveFocus();
  });

  it("closes on Escape, with focus back on the bell", async () => {
    server.items = [alert(1)];
    renderShell();
    const b = await bell("Alerts, 1 unread");
    await userEvent.click(b);
    await within(panelOf(b)).findByRole("list");
    await userEvent.tab();
    await userEvent.keyboard("{Escape}");
    expect(b).toHaveAttribute("aria-expanded", "false");
    expect(b).toHaveFocus();
    expect(panelOf(b)).not.toBeVisible();
  });

  it("closes on a click outside, with focus back on the bell", async () => {
    server.items = [alert(1)];
    renderShell();
    const b = await bell("Alerts, 1 unread");
    await userEvent.click(b);
    await userEvent.click(screen.getByText("Page"));
    expect(b).toHaveAttribute("aria-expanded", "false");
    await vi.waitFor(() => expect(b).toHaveFocus());
  });

  it("fits a narrow viewport: fixed 16px in from both sides under 860px, hung from the bell above it", async () => {
    renderShell();
    const b = await bell();
    const panel = panelOf(b);
    expect(panel).toHaveClass("fixed", "inset-x-4");
    expect(panel).toHaveClass("min-[860px]:absolute", "min-[860px]:right-0", "min-[860px]:w-96");
    // The bell keeps its 44px circle, the user menu chip's height.
    expect(b).toHaveClass("size-11", "rounded-full");
  });
});
