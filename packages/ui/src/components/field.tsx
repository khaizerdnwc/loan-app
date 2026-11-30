import { type ComponentProps, cloneElement, type ReactElement, type ReactNode, useId } from "react";
import { cn } from "../lib/cn";
import { CONTROL } from "./control";

export interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  /** One Input, Select or Textarea; the Field wires its id and aria attributes. */
  children: ReactElement<Record<string, unknown>>;
}

/** The one label style: small, uppercase, tracked (the prototype's form label). */
const LABEL = "text-2xs font-bold tracking-wider text-mist-500 uppercase";

/**
 * Whether the Field's child is a Select: the element's type carries the `isSelect` flag
 * (`Select.isSelect`). A component that wraps a Select and passes its props through sets the
 * same flag, so it is labelled the same way.
 */
function isSelectElement(child: ReactElement): boolean {
  const type = child.type as { isSelect?: unknown } | string;
  return typeof type !== "string" && type.isSelect === true;
}

/** A labelled form control with its hint and inline error, linked for assistive tech. */
export function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  const labelId = `${id}-label`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined;
  const select = isSelectElement(children);
  return (
    <div className="flex flex-col gap-1.5">
      {/* A Select's trigger is a combobox, not a labelable element, so the label carries no
          `for` there: it names the trigger through aria-labelledby instead (getByLabel and
          getByLabelText find it that way), and the Select focuses it on a label click. */}
      <label id={labelId} htmlFor={select ? undefined : id} className={LABEL}>
        {label}
      </label>
      {cloneElement(children, {
        id,
        ...(select ? { "aria-labelledby": labelId } : {}),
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
 * The one look of every form control is control.ts (border, radius, height, the one gold 2px
 * focus edge); the Select (select.tsx) builds its trigger from the same classes.
 */
const INPUT = cn(CONTROL, "h-11");
const TEXTAREA = cn(CONTROL, "min-h-24 resize-y py-2.5");

export function Input(props: Omit<ComponentProps<"input">, "className">) {
  return <input className={INPUT} data-field="" {...props} />;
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
