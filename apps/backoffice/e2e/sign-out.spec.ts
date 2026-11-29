import { expect, test } from "@playwright/test";
import { forgetSession, signInWithForm, signOutFromMenu } from "./support";

test("after signing out, a staff screen sends the browser back to sign-in", async ({ page }) => {
  await signInWithForm(page, "paolo");
  // Sign out sits in the top bar's user menu (R7).
  await signOutFromMenu(page, "paolo");
  // Signed out: no later journey reuses this session.
  forgetSession("paolo");
  await expect(page).toHaveURL(/\/sign-in/);
  await page.goto("/queue");
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
