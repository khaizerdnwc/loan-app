import { expect, type Page, test } from "@playwright/test";
import { caseHeader, signIn, submitApplication } from "./support";

/**
 * All applications' own search in the browser (ACCEPTANCE UX-4, R7: the top bar no longer has
 * one): the box in the list's toolbar finds a case by reference or applicant name, writes
 * `?q=` beside the scope already in the URL, and a reload and Back from a case keep the search.
 * Rafael Gomez is this file's own applicant: the journey captures his application first, then
 * searches for its reference and his name, so it passes run alone against a fresh seed. The
 * search matches by substring, so the journey finds its own row by the exact reference cell.
 */

const APPLICANT = "Rafael Gomez";

/** The data rows of the list (the header row has no cells). */
const rows = (page: Page) =>
  page
    .getByRole("table")
    .getByRole("row")
    .filter({ has: page.getByRole("cell") });

/** The URL's search parameters, read as the browser has them. */
const query = (page: Page) => new URL(page.url()).searchParams;

test("UX-4 All applications' search finds a case by reference or applicant, and a reload and Back keep it", async ({
  page,
}) => {
  await submitApplication(page, "APL-RAFAEL", "150000", "24");
  const current = page
    .getByRole("navigation", { name: "Breadcrumb" })
    .locator('[aria-current="page"]');
  await expect(current).toHaveText(/^APP-\d+$/);
  const reference = ((await current.textContent()) ?? "").trim();
  const typed = reference.toLowerCase();

  await signIn(page, "paolo");
  await page.goto("/cases?scope=all");
  await expect(page.getByRole("heading", { name: "All applications", level: 1 })).toBeVisible();
  // The one search box, in the list's toolbar (none in the top bar).
  await expect(page.getByRole("searchbox")).toHaveCount(1);
  const box = page.getByRole("searchbox", { name: "Search this list" });
  await expect(box).toHaveAttribute("placeholder", "Filter by reference or applicant name");
  // This journey's row, by its exact reference (APP-101 must not match APP-1010).
  const ours = rows(page).filter({ has: page.getByText(reference, { exact: true }) });

  // By reference, typed in lower case: the scope already in the URL is kept beside q, and
  // every row left matches it.
  await box.fill(typed);
  await expect.poll(() => query(page).get("q")).toBe(typed);
  expect(query(page).get("scope")).toBe("all");
  await expect(ours).toHaveCount(1);
  await expect(ours).toContainText(APPLICANT);
  for (const row of await rows(page).all()) await expect(row).toContainText(reference);

  // A reload keeps the search, in the URL, the box and the list.
  await page.reload();
  await expect(box).toHaveValue(typed);
  await expect(ours).toHaveCount(1);
  expect(query(page).get("q")).toBe(typed);

  // By name; wait for the URL to carry the new search before reading the rows.
  await box.fill(APPLICANT);
  await expect.poll(() => query(page).get("q")).toBe(APPLICANT);
  await expect(ours).toHaveCount(1);
  for (const row of await rows(page).all()) await expect(row).toContainText(APPLICANT);

  // Back from the case returns to the same search and scope.
  await ours.getByRole("link", { name: APPLICANT }).click();
  await expect(page).toHaveURL(/\/cases\/[0-9a-f-]{36}$/);
  await page.goBack();
  await expect.poll(() => query(page).get("q")).toBe(APPLICANT);
  expect(query(page).get("scope")).toBe("all");
  await expect(box).toHaveValue(APPLICANT);
  await expect(ours).toHaveCount(1);

  // No match says so; Clear search keeps the scope, empties the box and hands it focus.
  await box.fill("zz no such case");
  await expect(page.getByText("No cases match 'zz no such case'")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect.poll(() => query(page).get("q")).toBeNull();
  expect(query(page).get("scope")).toBe("all");
  await expect(ours).toHaveCount(1);
  await expect(box).toHaveValue("");
  await expect(box).toBeFocused();
});

/**
 * UX-8 on the Work queue: the table toolbar's search and the owner filter live in the URL, so a
 * reload and Back from a case keep both. Nina Cruz is this journey's own applicant (no bureau
 * record, so her application is referred and lands unassigned in the team queue); it searches
 * for the reference it just created, so it passes run alone against a fresh seed. The search
 * matches by substring, so the journey finds its own row by the exact reference cell.
 */
test("UX-8 the Work queue keeps its search and owner filter through a reload and Back", async ({
  page,
}) => {
  await submitApplication(page, "APL-NINA", "150000", "24");
  await expect(caseHeader(page)).toContainText("In review");
  const current = page
    .getByRole("navigation", { name: "Breadcrumb" })
    .locator('[aria-current="page"]');
  await expect(current).toHaveText(/^APP-\d+$/);
  const reference = ((await current.textContent()) ?? "").trim();
  const typed = reference.toLowerCase();

  await page.goto("/queue");
  await expect(page.getByRole("heading", { name: "Work queue", level: 1 })).toBeVisible();
  const box = page.getByRole("searchbox", { name: "Search this list" });
  const unassigned = page
    .getByRole("group", { name: "Filter by owner" })
    .getByRole("button", { name: /^Unassigned/ });
  // This journey's row, by its exact reference (APP-101 must not match APP-1010).
  const ours = rows(page).filter({ has: page.getByText(reference, { exact: true }) });

  // The search filters the queue on the page and goes into the URL; every row left matches it.
  await box.fill(typed);
  await expect.poll(() => query(page).get("q")).toBe(typed);
  await expect(ours).toHaveCount(1);
  await expect(ours).toContainText("Nina Cruz");
  for (const row of await rows(page).all()) await expect(row).toContainText(reference);

  // The owner filter is kept beside the search.
  await unassigned.click();
  await expect.poll(() => query(page).get("owner")).toBe("unassigned");
  expect(query(page).get("q")).toBe(typed);
  await expect(ours).toHaveCount(1);

  // A reload keeps both, in the URL, the box, the filter and the list.
  await page.reload();
  await expect(box).toHaveValue(typed);
  await expect(unassigned).toHaveAttribute("aria-pressed", "true");
  await expect(ours).toHaveCount(1);

  // Back from the case returns to the same search and filter.
  await ours.getByRole("link", { name: "Nina Cruz" }).click();
  await expect(page).toHaveURL(/\/cases\/[0-9a-f-]{36}$/);
  await page.goBack();
  await expect.poll(() => query(page).get("q")).toBe(typed);
  expect(query(page).get("owner")).toBe("unassigned");
  await expect(box).toHaveValue(typed);
  await expect(unassigned).toHaveAttribute("aria-pressed", "true");
  await expect(ours).toHaveCount(1);

  // No match says so ("in this view": the owner filter narrows the queue); Clear search empties
  // the box, hands it focus and keeps the filter.
  await box.fill("zz no such case");
  await expect(page.getByText("No cases match 'zz no such case' in this view")).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect.poll(() => query(page).get("q")).toBeNull();
  expect(query(page).get("owner")).toBe("unassigned");
  await expect(box).toHaveValue("");
  await expect(box).toBeFocused();
});

test("UX-4 the administrator, who cannot read cases, has no All applications page and no case search", async ({
  page,
}) => {
  await signIn(page, "leo");
  await expect(page.getByRole("link", { name: /^Alerts, \d+ unread$/ })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link").first()).toBeVisible();
  await expect(nav.getByRole("link", { name: "All applications" })).toHaveCount(0);
  // The top bar holds no search for any role (R7).
  await expect(page.getByRole("banner").getByRole("searchbox")).toHaveCount(0);
});
