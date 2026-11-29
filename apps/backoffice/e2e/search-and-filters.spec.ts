import { expect, type Page, test } from "@playwright/test";
import { caseHeader, signIn, submitApplication } from "./support";

/**
 * The top bar's case search in the browser (ACCEPTANCE UX-4): searching for a reference or an
 * applicant's name opens All applications with `?q=` beside the scope already in the URL, and
 * a reload and Back keep the search. Rafael Gomez is this file's own applicant: the journey
 * captures his application first, then searches for its reference and his name, so it passes
 * run alone against a fresh seed.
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

/** The line above the list naming the search in force. */
const showing = (page: Page) => page.getByText(/Showing cases matching/);

async function search(page: Page, text: string): Promise<void> {
  const box = page.getByRole("searchbox", { name: "Search applications" });
  await box.fill(text);
  await box.press("Enter");
}

test("UX-4 the top bar search finds a case by reference or applicant, and a reload and Back keep it", async ({
  page,
}) => {
  await submitApplication(page, "APL-RAFAEL", "150000", "24");
  const current = page
    .getByRole("navigation", { name: "Breadcrumb" })
    .locator('[aria-current="page"]');
  await expect(current).toHaveText(/^APP-\d+$/);
  const reference = ((await current.textContent()) ?? "").trim();

  await signIn(page, "paolo");
  await page.goto("/cases?scope=all");
  await expect(page.getByRole("heading", { name: "All applications", level: 1 })).toBeVisible();

  // By reference, typed in lower case: the scope already in the URL is kept beside q.
  await search(page, reference.toLowerCase());
  await expect.poll(() => query(page).get("q")).toBe(reference.toLowerCase());
  expect(query(page).get("scope")).toBe("all");
  await expect(showing(page)).toContainText(reference.toLowerCase());
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText(reference);
  await expect(rows(page).first()).toContainText(APPLICANT);
  // The box shows the search in force.
  await expect(page.getByRole("searchbox", { name: "Search applications" })).toHaveValue(
    reference.toLowerCase(),
  );

  // A reload keeps the search.
  await page.reload();
  await expect(showing(page)).toContainText(reference.toLowerCase());
  await expect(rows(page).first()).toContainText(reference);
  expect(query(page).get("q")).toBe(reference.toLowerCase());

  // By name; wait for the list to show the new search before reading its rows.
  await search(page, APPLICANT);
  await expect.poll(() => query(page).get("q")).toBe(APPLICANT);
  await expect(showing(page)).toContainText(APPLICANT);
  await expect(rows(page).filter({ hasText: reference })).toHaveCount(1);
  for (const row of await rows(page).all()) await expect(row).toContainText(APPLICANT);

  // Back returns to the reference search, in the URL, the list and the box.
  await page.goBack();
  await expect.poll(() => query(page).get("q")).toBe(reference.toLowerCase());
  await expect(showing(page)).toContainText(reference.toLowerCase());
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByRole("searchbox", { name: "Search applications" })).toHaveValue(
    reference.toLowerCase(),
  );

  // No match says so, and clearing the search keeps the scope and empties the box.
  await search(page, "zz no such case");
  await expect(page.getByText("No cases match 'zz no such case'")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect.poll(() => query(page).get("q")).toBeNull();
  expect(query(page).get("scope")).toBe("all");
  await expect(rows(page).filter({ hasText: reference })).toHaveCount(1);
  await expect(page.getByRole("searchbox", { name: "Search applications" })).toHaveValue("");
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

test("UX-4 the administrator, who cannot read cases, has no search box", async ({ page }) => {
  await signIn(page, "leo");
  await expect(page.getByRole("link", { name: /^Alerts, \d+ unread$/ })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Search applications" })).toHaveCount(0);
});
