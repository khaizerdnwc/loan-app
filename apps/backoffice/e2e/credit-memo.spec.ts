import { expect, type Page, test } from "@playwright/test";
import { caseHeader, dialog, history, openCase, submitApplication } from "./support";

/**
 * CM-1..CM-4 in the browser (PRD WF-008): the loan officer starts the credit memo from the draft
 * pre-filled from the case, saves two versions, recommends, and the approver reads the memo
 * read-only. Its own journey, so the F2 demo flow stays as it is. Uses Imelda (Joel's thin-file
 * profile), whom no other journey uses.
 */
const memo = (page: Page) => page.getByRole("region", { name: "Credit memo" });

test("CM-1..CM-4 write the credit memo in review, then the approver reads it read-only", async ({
  page,
}) => {
  const path = await submitApplication(page, "APL-IMELDA", "200000", "36");
  await expect(page.getByText("Referred to human review.")).toBeVisible();

  // BU-1: the bureau facts this decision used, in the decision summary, named by decision.
  const bureau = page
    .getByRole("region", { name: "Decision summary" })
    .getByRole("region", { name: "Credit bureau" });
  await expect(bureau).toContainText("Credit bureau (simulated)");
  await expect(bureau).toContainText("Credit lines on file");
  await expect(bureau).toContainText(/as stored with it/);

  // The draft: the summary pre-filled from the case, the judgement sections for the officer.
  await expect(memo(page)).toContainText("Optional");
  await expect(memo(page).getByLabel("Summary")).toHaveValue(/Personal loan: PHP 200000.00/);
  await expect(memo(page).getByLabel("Summary")).not.toHaveValue(/screening|AML|sanction/i);
  await memo(page).getByLabel("Strengths").fill("Forty months with the same employer.");
  await memo(page).getByLabel("Risks").fill("Thin bureau file: one trade line.");
  await memo(page).getByLabel("Recommendation").fill("Counter-offer at ₱120,000.");
  await memo(page).getByRole("button", { name: "Save version 1" }).click();
  await expect(page.getByText("Credit memo version 1 saved.")).toBeVisible();
  await expect(memo(page)).toContainText("Version 1");

  // A second version on top of the first; both are kept.
  await expect(memo(page).getByRole("button", { name: "Save version 2" })).toBeDisabled();
  await memo(page).getByLabel("Mitigants").fill("Salary credited to a WhiteBank account.");
  await memo(page).getByRole("button", { name: "Save version 2" }).click();
  await expect(page.getByText("Credit memo version 2 saved.")).toBeVisible();
  await expect(
    memo(page).getByRole("list", { name: "Saved versions" }).getByRole("listitem"),
  ).toHaveCount(2);
  await expect(history(page)).toContainText("Saved credit memo version 2.");

  // Recommending does not need the memo, and makes it read-only.
  await page.getByRole("button", { name: "Recommend a decision" }).click();
  const recommend = dialog(page);
  await recommend.getByLabel("Recommendation").selectOption("COUNTER_OFFER");
  await recommend.getByLabel("Amount (pesos)").fill("120000");
  await recommend.getByLabel("Tenor (months)").fill("36");
  await recommend.getByLabel(/Reason code/).selectOption("OV04");
  await recommend.getByLabel("Rationale").fill("Thin file: see the credit memo.");
  await recommend.getByRole("button", { name: "Send to approver" }).click();
  await expect(recommend).toBeHidden();
  await expect(caseHeader(page)).toContainText("Awaiting approval");
  await expect(memo(page)).toContainText("read-only once the case has left review");
  await expect(memo(page).getByRole("textbox")).toHaveCount(0);

  // The approver reads the latest version, read-only.
  await openCase(page, "rina", path);
  await expect(memo(page)).toContainText("Version 2, saved by Paolo Tan");
  await expect(memo(page)).toContainText("Salary credited to a WhiteBank account.");
  await expect(memo(page)).toContainText("Only a loan officer writes the credit memo.");
  await expect(memo(page).getByRole("button", { name: /Save/ })).toHaveCount(0);
});
