import { expect, test } from "@playwright/test";
import { caseHeader, choose, dialog, expectChosen, history, signIn } from "./support";

/**
 * WI-3 in the browser (PRD F3, DOC-002): at the counter, Paolo scans Liza Navarro's government
 * ID and payslip (simulated OCR of synthetic documents). She declares ₱85,000; the payslip shows
 * ₱64,000, more than 15% apart, so the server asks for a choice: he keeps the declared figure and
 * flags it, and the application is referred on the income mismatch. Liza is in no seed and no
 * other journey: she exists only once this journey captures her (a retry after she was captured
 * is refused as already on file — the known limit of journeys that create people).
 */
test("WI-3 a walk-in's ID and payslip are scanned; the income mismatch is kept and flagged, and the case is referred", async ({
  page,
}) => {
  await signIn(page, "paolo");
  await page.goto("/cases/new");
  await page.getByRole("button", { name: "New or walk-in customer" }).click();
  await dialog(page).getByRole("button", { name: "New to the bank" }).click();
  await expect(dialog(page)).toContainText("Simulated");

  await choose(dialog(page).getByLabel("Government ID to scan"), "LIZA_NAVARRO_ID");
  await dialog(page).getByRole("button", { name: "Scan ID" }).click();
  await expect(dialog(page).getByLabel("Full name", { exact: true })).toHaveValue("Liza Navarro");
  await expect(dialog(page)).toContainText(/From the scanned ID \(simulated, OCR-S-/);

  await choose(dialog(page).getByLabel("Payslip to scan"), "LIZA_NAVARRO_PAYSLIP");
  await dialog(page).getByRole("button", { name: "Scan payslip" }).click();
  await expect(dialog(page)).toContainText("₱64,000.00");

  await dialog(page).getByLabel("Months with employer", { exact: true }).fill("48");
  await dialog(page).getByLabel("Declared monthly income (pesos)", { exact: true }).fill("85000");
  await dialog(page).getByLabel("Monthly obligations (pesos)", { exact: true }).fill("9000");
  await dialog(page).getByRole("button", { name: "Add applicant" }).click();
  await expect(dialog(page)).toContainText("OCR mismatch.");
  await expect(dialog(page)).toContainText("₱85,000.00");
  await dialog(page).getByRole("button", { name: "Keep declared, flag for review" }).click();
  await dialog(page).getByRole("button", { name: "Add applicant" }).click();
  await expect(dialog(page)).toBeHidden();
  await expectChosen(page.getByLabel("Applicant", { exact: true }), /^APL-W/);

  await page.getByLabel("Amount (pesos)").fill("60000");
  await page.getByLabel("Tenor (months)").fill("12");
  await page.getByLabel("Purpose").fill("Home repairs");
  await page.getByLabel("Credit bureau check").check();
  await page.getByLabel("Data processing under the Data Privacy Act").check();
  await page.getByRole("button", { name: "Submit for decision" }).click();
  await dialog(page).getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page).toHaveURL(/\/cases\/[0-9a-f-]{36}$/);
  await expect(caseHeader(page)).toContainText("Liza Navarro");
  await expect(caseHeader(page)).toContainText("In review");
  // The mismatch itself refers it (Liza, new to the bank, is referred anyway): the income rule
  // fails, read from its screen-reader result label.
  await expect(
    page.getByRole("listitem").filter({ hasText: /Declared and verified income within 15/ }),
  ).toContainText("— Fail");
  await expect(history(page)).toContainText(/Referred/);
});
