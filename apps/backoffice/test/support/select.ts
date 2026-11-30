/**
 * Helpers for the shared Select (packages/ui select.tsx, R8a): a custom select-only combobox,
 * so userEvent.selectOptions no longer applies. Choose the way a user does: open it, click the
 * option.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/** The listbox a combobox controls (present but hidden while closed). */
export function listboxOf(combobox: HTMLElement): HTMLElement {
  const id = combobox.getAttribute("aria-controls");
  const list = id ? document.getElementById(id) : null;
  if (!list) throw new Error("This element controls no listbox; is it the Select's combobox?");
  return list;
}

/**
 * Open the Select and click one option, found by its value (`data-value`) or, failing that, by
 * its visible text. `select` is the combobox element or its label text.
 */
export async function chooseOption(select: HTMLElement | string, option: string): Promise<void> {
  const combobox =
    typeof select === "string" ? screen.getByRole("combobox", { name: select }) : select;
  if (combobox.getAttribute("aria-expanded") !== "true") await userEvent.click(combobox);
  const list = listboxOf(combobox);
  const byValue = Array.from(list.querySelectorAll<HTMLElement>('[role="option"]')).find(
    (o) => o.dataset.value === option,
  );
  await userEvent.click(byValue ?? within(list).getByRole("option", { name: option }));
}

/** The options of a Select as their text, read from the listbox even while it is closed. */
export function optionTexts(combobox: HTMLElement): string[] {
  return within(listboxOf(combobox))
    .getAllByRole("option", { hidden: true })
    .map((o) => o.textContent ?? "");
}

/** The value a Select holds. */
export function selectedValue(combobox: HTMLElement): string | null {
  return combobox.getAttribute("data-value");
}
