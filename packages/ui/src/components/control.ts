/*
 * The one look of every form control (Input, Textarea in field.tsx; the Select's trigger in
 * select.tsx): same border, radius, height, padding, 14px text, focus and invalid styles.
 * Focus is one solid gold-700 edge: the 1px border turns gold-700 and a 1px inset ring of the
 * same colour sits inside it, so the edge reads as a single 2px gold border (gold-700 on white
 * 5.7:1, above the 3:1 non-text minimum). Fields drop the app's offset outline ring, which drew
 * a second line 2px outside the border and read as a double border; buttons and other controls
 * keep that ring (a dark fill needs it). The app's global `:focus-visible` outline is unlayered
 * CSS, which beats any utility, so globals.css also turns it off for `[data-field]`. An invalid
 * field's red border turns gold too while it has focus, so the edge never shows two colours
 * (the error text stays). Placeholders are mist-500 (4.96:1 on white, mist-400 was 2.8:1). The
 * classes are not exported from the package and the controls take no className, so a screen
 * cannot drift from them.
 *
 * Disabled has two spellings: `disabled:` for the native input and textarea, `aria-disabled:`
 * for the Select's trigger (a focusable element with role="combobox", which has no disabled
 * attribute). Both draw the same sunken look.
 *
 * Heights at the 14px root (Tailwind spacing is 0.875× its 16px-root values):
 *   h-11     38.5px  Input and the Select trigger, the same as Button's min-h-11
 *   min-h-24 84px    Textarea, about three lines
 */
export const CONTROL =
  "w-full rounded-btn border border-line-strong bg-surface px-3.5 text-base text-ink-900 " +
  "transition-colors placeholder:text-mist-500 hover:border-mist-400 " +
  "focus:outline-none focus-visible:outline-none focus:border-gold-700 " +
  "focus:ring-1 focus:ring-inset focus:ring-gold-700 " +
  "aria-[invalid=true]:border-bad-500 aria-[invalid=true]:focus:border-gold-700 " +
  "disabled:cursor-not-allowed disabled:bg-mist-050 " +
  "disabled:text-mist-500";

/** The disabled look for a control that is not a native form element (the Select trigger). */
export const CONTROL_ARIA_DISABLED =
  "aria-disabled:cursor-not-allowed aria-disabled:bg-mist-050 aria-disabled:text-mist-500 " +
  "aria-disabled:hover:border-line-strong";
