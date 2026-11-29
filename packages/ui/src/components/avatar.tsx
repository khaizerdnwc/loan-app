import { cn } from "../lib/cn";

/** Up to two initials: the first letter of the first two words ("Joel Reyes" → "JR"). */
export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");
}

/**
 * The initials avatar: a 28px circle (R7; the prototype's was a radius-8 tile), lavender with
 * ink text, 800 weight at 11px. Decorative next to the person's name, so hidden from screen
 * readers.
 */
export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid size-7 shrink-0 place-items-center rounded-full bg-lav text-2xs font-extrabold text-ink-800",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
