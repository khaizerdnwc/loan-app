import { type ComponentProps, cloneElement, type ReactElement, type ReactNode, useId } from "react";
import { cn } from "../lib/cn";
import { Icon } from "./icon";

export interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  /** One Input, Select or Textarea; the Field wires its id and aria attributes. */
  children: ReactElement<Record<string, unknown>>;
}

/** The one label style: small, uppercase, tracked (the prototype's form label). */
const LABEL = "text-2xs font-bold tracking-wider text-mist-500 uppercase";

/** A labelled form control with its hint and inline error, linked for assistive tech. */
export function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      {cloneElement(children, {
        id,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
      })}
      {hint && !error && (
        <p id={hintId} className="text-xs text-mist-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-xs font-semibold text-bad-700">
          {error}
        </p>
      )}
    </div>
  );
}

/*
 * The one look of every form control: same border, radius, height, padding, 14px text, focus
 * and invalid styles. Focus is one solid gold-700 edge: the 1px border turns gold-700 and a
 * 1px inset ring of the same colour sits inside it, so the edge reads as a single 2px gold
 * border (gold-700 on white 5.7:1, above the 3:1 non-text minimum). Fields drop the app's
 * offset outline ring, which drew a second line 2px outside the border and read as a double
 * border; buttons and other controls keep that ring (a dark fill needs it). The app's global
 * `:focus-visible` outline is unlayered CSS, which beats any utility, so globals.css also
 * turns it off for `[data-field]`. An invalid field's red border turns gold too while it has
 * focus, so the edge never shows two colours (the error text stays). Placeholders are mist-500 (4.96:1 on white, mist-400 was
 * 2.8:1). The classes stay private to this file and the controls take no className, so a
 * screen cannot drift from it.
 *
 * Heights at the 14px root (Tailwind spacing is 0.875× its 16px-root values):
 *   h-11     38.5px  Input and Select, the same as Button's min-h-11
 *   min-h-24 84px    Textarea, about three lines
 */
const CONTROL =
  "w-full rounded-btn border border-line-strong bg-surface px-3.5 text-base text-ink-900 " +
  "transition-colors placeholder:text-mist-500 hover:border-mist-400 " +
  "focus:outline-none focus-visible:outline-none focus:border-gold-700 " +
  "focus:ring-1 focus:ring-inset focus:ring-gold-700 " +
  "aria-[invalid=true]:border-bad-500 aria-[invalid=true]:focus:border-gold-700 " +
  "disabled:cursor-not-allowed disabled:bg-mist-050 " +
  "disabled:text-mist-500";

const INPUT = cn(CONTROL, "h-11");
/*
 * The Select trigger is the Input's box exactly (radius, height, padding, border). The
 * browser's own arrow is removed (`appearance-none`, so Safari's native rounded button never
 * shows) and a chevron icon drawn in its place, with room on the right for it. The open list
 * is the browser's: where the customizable select is supported (`appearance: base-select`,
 * Chromium today) globals.css styles it as a panel; Safari and Firefox keep the native menu.
 * It stays a native <select>, so the keyboard, screen readers and Playwright's selectOption
 * work as before.
 */
const SELECT = cn(CONTROL, "h-11 cursor-pointer appearance-none pr-10");
const TEXTAREA = cn(CONTROL, "min-h-24 resize-y py-2.5");

export function Input(props: Omit<ComponentProps<"input">, "className">) {
  return <input className={INPUT} data-field="" {...props} />;
}

export function Select(props: Omit<ComponentProps<"select">, "className">) {
  return (
    <span className="relative block w-full">
      <select className={SELECT} data-field="" data-select="" {...props} />
      <Icon
        name="chevronDown"
        className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-mist-500"
      />
    </span>
  );
}

export function Textarea(props: Omit<ComponentProps<"textarea">, "className">) {
  return <textarea className={TEXTAREA} data-field="" {...props} />;
}

/**
 * A labelled checkbox: the box and its sentence in one click target. Takes no className, like
 * the other controls; `invalid` marks it for assistive tech when a required box is unticked.
 */
export function Checkbox({
  label,
  invalid,
  ...props
}: Omit<ComponentProps<"input">, "className" | "type"> & { label: ReactNode; invalid?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-base text-ink-800">
      <input
        type="checkbox"
        aria-invalid={invalid ? true : undefined}
        className="mt-0.5 size-4 shrink-0 cursor-pointer rounded-sm accent-ink-800 aria-[invalid=true]:outline-2 aria-[invalid=true]:outline-bad-500"
        {...props}
      />
      <span>{label}</span>
    </label>
  );
}

/** Fields side by side from the small breakpoint up, stacked on a phone; one gap everywhere. */
export function FormGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
}

/** Fields stacked with the standard gap. */
export function FormStack({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-4">{children}</div>;
}
