import { expect, type Page, test } from "@playwright/test";
import { signIn, submitApplication } from "./support";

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

test("UX-4 the administrator, who cannot read cases, has no search box", async ({ page }) => {
  await signIn(page, "leo");
  await expect(page.getByRole("link", { name: /^Alerts, \d+ unread$/ })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Search applications" })).toHaveCount(0);
});
