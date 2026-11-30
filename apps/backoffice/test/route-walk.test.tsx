import { FEATURE_FLAGS, Role } from "@loan/core";
import { ToastProvider } from "@loan/ui";
import { render, screen, waitFor, within } from "@testing-library/react";
import { Component, type ComponentType, type ReactNode } from "react";
import { afterEach, beforeEach, vi } from "vitest";
import { navFor } from "@/lib/navigation";

/**
 * UX-9 (ADR 0024): no screen is left on the old look. Every route under src/app is found from
 * the file system (import.meta.glob), so a new route joins the walk on its own; a route no role
 * can reach, or one that does not render, fails it. Each staff route is rendered for every role
 * whose navigation reaches it, inside the real staff layout (session and shell), with the
 * shell's own sources answered and every screen's data refused with a problem, so each screen
 * shows its own header or error state. The 800px check is the browser walk in R6, not this.
 */

const PAGES = import.meta.glob<{ default: ComponentType }>("../src/app/**/page.tsx");
const STAFF_LAYOUT = "../src/app/(staff)/layout.tsx";
const LAYOUTS = import.meta.glob<{ default: ComponentType<{ children: ReactNode }> }>(
  "../src/app/(staff)/layout.tsx",
);

/** "../src/app/(staff)/cases/[id]/page.tsx" → "/cases/[id]" (route groups drop out). */
function routeOf(file: string): string {
  const segments = file
    .replace(/^\.\.\/src\/app/, "")
    .replace(/\/page\.tsx$/, "")
    .split("/")
    .filter((s) => s && !/^\(.+\)$/.test(s));
  return `/${segments.join("/")}`;
}

/** Pages outside the staff shell, each with its own check below. */
const OUTSIDE_SHELL = new Set(["/", "/sign-in"]);

const ROLES = Object.values(Role);
const ALL_ON = Object.fromEntries(FEATURE_FLAGS.map((f) => [f, true]));

/**
 * The roles whose navigation reaches a route: a nav item for the route itself, or for the list
 * a detail route sits under ("/cases/[id]" → "/cases"). A route reached by no nav item fails the
 * walk until it is linked (or listed here with the reason).
 */
function rolesFor(route: string): Role[] {
  const parent = route.replace(/\/\[[^\]]+\]$/, "");
  return ROLES.filter((role) =>
    navFor(role, ALL_ON as never)
      .flatMap((g) => g.items)
      .some((item) => item.href === route || item.href === parent),
  );
}

const { router, location, redirect } = vi.hoisted(() => ({
  router: { replace: vi.fn(), push: vi.fn(), back: vi.fn(), refresh: vi.fn() },
  location: { pathname: "/", search: "" },
  redirect: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => location.pathname,
  useSearchParams: () => new URLSearchParams(location.search),
  useParams: () => ({ id: "00000000-0000-4000-8000-000000000001" }),
  redirect,
}));

let me: { id: string; username: string; fullName: string; role: Role };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": status < 400 ? "application/json" : "application/problem+json" },
  });

beforeEach(() => {
  router.replace.mockReset();
  router.push.mockReset();
  redirect.mockReset();
  location.search = "";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const path = String(input).replace(/^\/api/, "");
      // The shell's own sources: the persona, modules, simulator modes and alerts.
      if (path === "/auth/me") return json(me);
      if (path === "/features") return json(ALL_ON);
      if (path === "/simulation/services") return json([]);
      if (path === "/notifications") return json({ items: [], unread: 0 });
      // Every screen's data is refused: the walk checks the look, not the data.
      return json(
        {
          type: "about:blank",
          title: "Service Unavailable",
          status: 503,
          detail: "The route walk serves no screen data.",
          code: "UNKNOWN",
        },
        503,
      );
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

/** Turns a render error into visible text, so the walk fails with the reason. */
class Boundary extends Component<{ children: ReactNode }, { error: string | null }> {
  override state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  override render() {
    return this.state.error ? <p>Crashed: {this.state.error}</p> : this.props.children;
  }
}

/** The old shell's markers, both unique to its dark 252px sidebar (UX-9). */
function expectNoOldLook() {
  expect(document.querySelector('[data-surface="dark"]')).toBeNull();
  expect(document.querySelector('[class*="w-[252px]"]')).toBeNull();
}

const routes = Object.keys(PAGES)
  .map((file) => ({ file, route: routeOf(file) }))
  .sort((a, b) => a.route.localeCompare(b.route));
const staffRoutes = routes.filter((r) => !OUTSIDE_SHELL.has(r.route));

describe("UX-9 the route walk", () => {
  it("finds the routes from src/app, and every staff route is reached by some role", () => {
    expect(staffRoutes.length).toBeGreaterThan(20);
    expect(routes.map((r) => r.route)).toEqual(expect.arrayContaining(["/", "/sign-in"]));
    for (const { file, route } of staffRoutes) {
      expect(file.startsWith("../src/app/(staff)/"), `${route} is outside the staff shell`).toBe(
        true,
      );
      expect(rolesFor(route), `no role's navigation reaches ${route}`).not.toHaveLength(0);
    }
  });

  it("the old-look check fails on each old marker (positive control)", () => {
    // The markers are gone from src, so show here that the check would catch either one.
    const dark = render(<div data-surface="dark" />);
    expect(() => expectNoOldLook()).toThrow();
    dark.unmount();
    const wide = render(<div className="w-[252px]" />);
    expect(() => expectNoOldLook()).toThrow();
    wide.unmount();
    expectNoOldLook();
  });

  it("sends / on to a role's landing page", async () => {
    const { default: Home } = await (
      PAGES["../src/app/page.tsx"] as () => Promise<{
        default: ComponentType;
      }>
    )();
    render(<Home />);
    expect(redirect).toHaveBeenCalledTimes(1);
  });

  it("renders sign-in on the new look, outside the shell", async () => {
    location.pathname = "/sign-in";
    const { default: SignIn } = await (
      PAGES["../src/app/sign-in/page.tsx"] as () => Promise<{
        default: ComponentType;
      }>
    )();
    render(
      <ToastProvider>
        <SignIn />
      </ToastProvider>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Username" })).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expectNoOldLook();
  });

  const cases = staffRoutes.flatMap(({ file, route }) =>
    rolesFor(route).map((role) => ({ file, route, role })),
  );

  it.each(cases)("$route as $role: ADR 0024 shell, no old look", async ({ file, route, role }) => {
    me = { id: `STF-${role}`, username: role.toLowerCase(), fullName: "Walk Tester", role };
    location.pathname = route.replace("[id]", "00000000-0000-4000-8000-000000000001");
    const load = PAGES[file] as () => Promise<{ default: ComponentType }>;
    const loadLayout = LAYOUTS[STAFF_LAYOUT] as () => Promise<{
      default: ComponentType<{ children: ReactNode }>;
    }>;
    const [{ default: Page }, { default: StaffLayout }] = await Promise.all([load(), loadLayout()]);
    render(
      <ToastProvider>
        <Boundary>
          <StaffLayout>
            <Page />
          </StaffLayout>
        </Boundary>
      </ToastProvider>,
    );

    // The shell: the Main nav in the sidebar, the breadcrumb and the user menu (which holds
    // Sign out, R7).
    const nav = await screen.findByRole("navigation", { name: "Main", hidden: true });
    // The light sidebar (ADR 0024): on the card surface, at the sidebar token's width.
    expect(nav.closest("aside")).toHaveClass("bg-surface", "w-sidebar");
    expect(
      screen.getByRole("navigation", { name: "Breadcrumb", hidden: true }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Walk Tester, / })).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    // The screen itself rendered: its own h1, or its error state (the walk serves no data).
    const main = screen.getByRole("main");
    await waitFor(() => {
      expect(screen.queryByText(/^Crashed:/)).toBeNull();
      const h1 = within(main).queryAllByRole("heading", { level: 1 });
      const alert = within(main).queryAllByRole("alert");
      expect(h1.length + alert.length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(/^Crashed:/)).toBeNull();
    expectNoOldLook();
  });
});
