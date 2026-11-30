import type { Role } from "@loan/core";
import { type BrowserContext, expect, type Locator, type Page } from "@playwright/test";
import { landingFor } from "../src/lib/navigation";

type Cookie = Awaited<ReturnType<BrowserContext["cookies"]>>[number];

/**
 * Each journey uses its own seeded applicant (one open application per applicant, INT-007).
 * The verify e2e stage starts a fresh throwaway database each run; against a long-lived
 * database, reseed (`pnpm db:reset`) before running the journeys again.
 *
 * Shared steps for the browser journeys. Every step goes through the real screens and the
 * same-origin /api proxy; the session is the cookie the API sets in the browser.
 */

export const PERSONA = {
  paolo: "Paolo Tan",
  rina: "Rina Aquino",
  ben: "Ben Castro",
  marco: "Marco Bautista",
  ella: "Ella Reyes",
  lito: "Lito Garcia",
  diane: "Diane Yu",
  leo: "Leo Santiago",
  celia: "Celia Ortiz",
  joy: "Joy Dela Cruz",
} as const;
export type Persona = keyof typeof PERSONA;

/** The one seeded test password (packages/base/src/seed/seed.ts, docs/TEST-ACCOUNTS.md). */
export const TEST_PASSWORD = "Password123!";

/** Each persona's role (packages/base/src/seed/seed.ts), for its landing screen. */
const ROLE: Record<Persona, Role> = {
  paolo: "LOAN_OFFICER",
  rina: "APPROVER",
  ben: "APPROVER",
  marco: "LOAN_OPERATIONS",
  ella: "LOAN_OPERATIONS_SUPERVISOR",
  lito: "LOAN_OPERATIONS_SUPERVISOR",
  diane: "COMPLIANCE",
  leo: "ADMIN",
  celia: "ADMIN",
  joy: "LOAN_OFFICER",
};

/**
 * Where a role does its work: its queue, or All applications (compliance) and Simulated
 * services (the administrator), which have none. Every role lands on the Dashboard (ADR 0024,
 * UX-7); `signIn` then opens this screen, so the journeys start where they always have.
 */
const WORK_HOME: Record<Role, string> = {
  LOAN_OFFICER: "/queue",
  APPROVER: "/queue",
  LOAN_OPERATIONS: "/queue",
  LOAN_OPERATIONS_SUPERVISOR: "/queue",
  COMPLIANCE: "/cases",
  ADMIN: "/simulation",
};

/**
 * Each persona's session cookie after its first sign-in in this worker. The API allows 60
 * sign-ins a minute per address (SIGN_IN_LIMITS.perSource), and the whole suite runs from one
 * address, so journeys reuse a persona's session instead of signing in again each time.
 * sign-in.spec and sign-out.spec still sign in through the form (`signInWithForm`).
 */
const sessions = new Map<Persona, Cookie[]>();

/** Drop a persona's cached session (after it signs out), so the next journey signs in again. */
export function forgetSession(persona: Persona): void {
  sessions.delete(persona);
}

/**
 * The top bar's user menu button (R7), named "<full name>, <role>": the sign of a signed-in
 * shell that every journey waits for (Sign out now sits in its panel, hidden until opened).
 */
export function userMenu(page: Page, persona: Persona): Locator {
  return page.getByRole("button", { name: new RegExp(`^${PERSONA[persona]}, `) });
}

/** Open the user menu and press Sign out. */
export async function signOutFromMenu(page: Page, persona: Persona): Promise<void> {
  const menu = userMenu(page, persona);
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Sign out" }).click();
}

/**
 * Sign in through the sign-in form, every time; waits for the landing screen (the Dashboard,
 * for every role: UX-7) and stays there.
 */
export async function signInWithForm(page: Page, persona: Persona): Promise<void> {
  await page.context().clearCookies();
  await page.goto("/sign-in");
  await page.getByRole("textbox", { name: "Username" }).fill(persona);
  await page.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);
  await expect(page).toHaveURL(new RegExp(`${landingFor(ROLE[persona])}$`));
  await expect(userMenu(page, persona)).toBeVisible();
  sessions.set(persona, await page.context().cookies());
}

/**
 * Be signed in as a persona on its work screen (WORK_HOME: the queue, All applications or
 * Simulated services), not the Dashboard it lands on: the first time through the form, then by
 * putting that session's cookie back in the browser (no new sign-in). A session the API no
 * longer accepts falls back to the form.
 */
export async function signIn(page: Page, persona: Persona): Promise<void> {
  const cached = sessions.get(persona);
  if (!cached) {
    await signInWithForm(page, persona);
    await page.goto(WORK_HOME[ROLE[persona]]);
    await expect(userMenu(page, persona)).toBeVisible();
    return;
  }
  await page.context().clearCookies();
  await page.context().addCookies(cached);
  await page.goto(WORK_HOME[ROLE[persona]]);
  const ok = await userMenu(page, persona)
    .waitFor({ state: "visible", timeout: 10_000 })
    .then(() => !/\/sign-in/.test(page.url()))
    .catch(() => false);
  if (!ok) {
    sessions.delete(persona);
    await signInWithForm(page, persona);
    await page.goto(WORK_HOME[ROLE[persona]]);
    await expect(userMenu(page, persona)).toBeVisible();
    return;
  }
  // The shell shows this persona (the menu button is named after them).
  await expect(userMenu(page, persona)).toBeVisible();
}

/** The open dialog. */
export function dialog(page: Page): Locator {
  return page.getByRole("dialog");
}

/** Click an action in the case's next-action card, then confirm it in the dialog. */
export async function act(page: Page, action: string, confirm = action): Promise<void> {
  await page.getByRole("button", { name: action, exact: true }).first().click();
  // Signing needs the borrower's acknowledgement of the disclosure statement shown (CMP-002).
  if (action === "Record borrower e-signature") {
    await expect(dialog(page).getByRole("region", { name: "Disclosure statement" })).toBeVisible();
    await dialog(page)
      .getByRole("checkbox", { name: /has read and acknowledged this disclosure statement/ })
      .check();
  }
  await dialog(page).getByRole("button", { name: confirm, exact: true }).click();
}

/**
 * Choose an option in the shared Select (packages/ui select.tsx, R8a). It is a custom
 * select-only combobox, not a native <select>, so Playwright's selectOption does not apply:
 * click the combobox, then click the option in the listbox it controls. `select` is the
 * combobox, found by its label (`page.getByLabel("Applicant", { exact: true })`); `value` is
 * the option's value (an applicant id such as APL-NICO, a mode such as SHADOW), matched on
 * the option's stable `data-value`, so a journey never depends on an option's wording.
 */
export async function choose(select: Locator, value: string): Promise<void> {
  await select.click();
  await expect(select).toHaveAttribute("aria-expanded", "true");
  const listboxId = await select.getAttribute("aria-controls");
  const listbox = select.page().locator(`[id="${listboxId}"]`);
  await listbox.locator(`[role="option"][data-value="${value}"]`).click();
  // Not asserting the new value here: some selects only propose a change and keep the old
  // value until a confirmation dialog runs it (the failure mode on /simulation).
  await expect(select).toHaveAttribute("aria-expanded", "false");
}

/**
 * Expect the shared Select to hold a value (its `data-value`; a string or a pattern such as
 * /^APL-W/) and, optionally, to show an option's text on its trigger. It is not a native
 * <select>: `toHaveValue`, `inputValue` and `option:checked` do not apply to it.
 */
export async function expectChosen(
  select: Locator,
  value: string | RegExp,
  label?: string | RegExp,
): Promise<void> {
  await expect(select).toHaveAttribute("data-value", value);
  if (label !== undefined) await expect(select).toContainText(label);
}

/** Capture an application as Paolo and submit it; returns the case page's path. */
export async function submitApplication(
  page: Page,
  applicantId: string,
  amount: string,
  tenorMonths: string,
): Promise<string> {
  await signIn(page, "paolo");
  await page.goto("/cases/new");
  await choose(page.getByLabel("Applicant", { exact: true }), applicantId);
  await page.getByLabel("Amount (pesos)").fill(amount);
  await page.getByLabel("Tenor (months)").fill(tenorMonths);
  await page.getByLabel("Purpose").fill("Home improvement");
  // No consent, no bureau check: both are recorded before submitting (C-1).
  await page.getByLabel("Credit bureau check").check();
  await page.getByLabel("Data processing under the Data Privacy Act").check();
  await page.getByRole("button", { name: "Submit for decision" }).click();
  await expect(dialog(page)).toContainText("months");
  await dialog(page).getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page).toHaveURL(/\/cases\/[0-9a-f-]{36}$/);
  return new URL(page.url()).pathname;
}

/** Open a case as a persona. */
export async function openCase(page: Page, persona: Persona, path: string): Promise<void> {
  await signIn(page, persona);
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Next action" })).toBeVisible();
}

/** The case page's header, which holds the stage pill and the Escalated flag. */
export function caseHeader(page: Page): Locator {
  return page.locator("header").filter({ has: page.getByRole("heading", { level: 1 }) });
}

/** The activity history card. */
export function history(page: Page): Locator {
  return page.locator("section").filter({
    has: page.getByRole("heading", { name: "Activity history" }),
  });
}

/** Set a simulated service's failure mode as Leo, through the simulation screen. */
export async function setMode(page: Page, serviceLabel: string, mode: string): Promise<void> {
  await signIn(page, "leo");
  await page.goto("/simulation");
  const card = page.locator("section").filter({
    has: page.getByRole("heading", { name: serviceLabel }),
  });
  await choose(card.getByLabel("Failure mode"), mode);
  await dialog(page).getByRole("button", { name: "Change mode" }).click();
  await expect(dialog(page)).toBeHidden();
}

/** Put every simulated service back to OK as Leo, through the API from the signed-in browser. */
export async function resetModes(page: Page): Promise<void> {
  await signIn(page, "leo");
  const statuses = await page.evaluate(async () => {
    const services = [
      "CREDIT_BUREAU",
      "KYC_AML",
      "CORE_BANKING",
      "DISBURSEMENT",
      "E_SIGNATURE",
      "FRAUD",
      "DOCUMENT_INTAKE",
      "CUSTOMER_LOOKUP",
      "NOTIFICATIONS",
      "DOCUMENT_EXTRACTION",
      "EXTERNAL_DECISION",
    ];
    const out: number[] = [];
    for (const s of services) {
      const res = await fetch(`/api/simulation/services/${s}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "OK" }),
      });
      out.push(res.status);
    }
    // Every service the API lists must be in the list above: a new one fails here.
    const listed = (await (await fetch("/api/simulation/services")).json()) as {
      service: string;
    }[];
    const missing = listed.map((l) => l.service).filter((name) => !services.includes(name));
    return { statuses: out, missing, listed: listed.length, expected: services.length };
  });
  // The reset list and the API's list are the same set: nothing missing, nothing extra.
  expect(statuses.missing).toEqual([]);
  expect(statuses.listed).toBe(statuses.expected);
  expect(statuses.statuses.every((s) => s === 200)).toBe(true);
}
