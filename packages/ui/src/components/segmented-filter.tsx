import { cn } from "../lib/cn";

export interface SegmentedFilterProps<T extends string> {
  /**
   * A segmented pill control, used as a filter. On the ADR 0024 look the chosen option is the
   * dark filled pill (white on ink-800, 13.5:1), like the active navigation item; the others are
   * mist-600 text on the sunken track (6.4:1 on mist-100). The focus ring keeps its 2px offset,
   * so it shows on the track (gold-700 on mist-100 4.9:1), not on the dark pill; the track's
   * padding leaves room for it inside the scroll box.
   *
   * It is a fieldset (a group named by its legend) of toggle buttons where the chosen one is
   * `aria-pressed`. Not a tablist: it narrows the list below, it does not switch between panels,
   * so each button is reached with Tab like any button.
   */
  label: string;
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (value: T) => void;
}

/**
 * A segmented pill control, used as a filter. On the ADR 0024 look the chosen option is the
 * dark filled pill (white on ink-800, 13.5:1), like the active navigation item; the others are
 * mist-600 text on the sunken track (6.4:1 on mist-100). Its focus ring keeps the 2px offset,
 * so it shows on the track, not on the dark pill. It is a fieldset (a group named by its
 * legend) of toggle buttons where the chosen one is `aria-pressed`. Not a tablist: it narrows the list below,
 * it does not switch between panels, so each button is reached with Tab like any button.
 */
export function SegmentedFilter<T extends string>({
  label,
  value,
  options,
  onChange,
}: SegmentedFilterProps<T>) {
  return (
    <fieldset className="inline-flex max-w-full min-w-0 gap-1 overflow-x-auto rounded-full border border-line-soft bg-mist-100 p-1.5">
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-full px-4 py-1.5 text-sm whitespace-nowrap transition-colors",
            o.value === value
              ? "bg-ink-800 font-bold text-white"
              : "font-medium text-mist-600 hover:bg-surface hover:text-ink-800",
          )}
        >
          {o.label}
          {o.count !== undefined && (
            <span
              className={cn(
                "ml-2 rounded-full px-1.5 text-xs font-bold tabular-nums",
                o.value === value ? "bg-surface text-ink-900" : "bg-mist-200 text-ink-800",
              )}
            >
              {o.count}
            </span>
          )}
        </button>
      ))}
    </fieldset>
  );
}
