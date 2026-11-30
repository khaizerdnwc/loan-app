"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "../lib/cn";

export interface SegmentedFilterProps<T extends string> {
  /**
   * A segmented pill control, used as a filter. On the ADR 0024 look the chosen option sits on
   * the dark pill (white on ink-800, 13.5:1), like the active navigation item; the others are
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

/** Where the dark pill sits under the chosen button, in px from the track's left edge. */
interface Indicator {
  x: number;
  width: number;
}

/**
 * A segmented pill control, used as a filter (R8b: the dark pill slides to the chosen option).
 *
 * - The dark pill is one absolutely positioned indicator under the buttons, measured from the
 *   chosen button's offset and width (in a layout effect, before paint, and again whenever the
 *   track or a button resizes), and moved with a CSS transform and a width transition, 200ms
 *   ease-out. Under `prefers-reduced-motion: reduce` it moves without the transition.
 * - The chosen label turns white (on ink-800, 13.5:1) in the second half of the slide (a
 *   100ms delay, then 100ms), so it changes as the pill arrives under it; the others are
 *   mist-600 on the track (6.4:1 on mist-100). Only the chosen state carries the delay, so an
 *   unchosen button's hover tint is immediate. Under reduced motion nothing animates.
 * - Until the indicator is measured (server render, or a layout without sizes), the chosen
 *   button carries the dark fill itself, so the choice is never unmarked.
 * - Layers (R9, UX-14), bottom to top inside the track (an `isolate` stacking context): an
 *   unchosen button's hover tint (its `before:` layer, z-0), the dark indicator (`z-[1]`), then
 *   every label (`relative z-[2]`). The chosen button carries no hover tint at all, so nothing
 *   ever paints over its dark fill and its label stays white on ink-800.
 * - The focus ring keeps its 2px offset, so it shows on the track, not on the dark pill. A
 *   focused button rises to `z-[3]`, so the indicator never covers its ring.
 * - A fieldset (a group named by its legend) of toggle buttons where the chosen one is
 *   `aria-pressed`. Not a tablist: it narrows the list below, it does not switch between
 *   panels, so each button is reached with Tab like any button.
 */
export function SegmentedFilter<T extends string>({
  label,
  value,
  options,
  onChange,
}: SegmentedFilterProps<T>) {
  const trackRef = useRef<HTMLFieldSetElement>(null);
  const [indicator, setIndicator] = useState<Indicator | null>(null);
  // Re-measure when the choice or the options' text (labels, counts) changes.
  const layoutKey = `${value}|${options.map((o) => `${o.value}:${o.label}:${o.count ?? ""}`).join(",")}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever the choice or an option's text changes (the effect reads them from the DOM)
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const measure = () => {
      const chosen = track.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      const next =
        chosen && chosen.offsetWidth > 0
          ? { x: chosen.offsetLeft, width: chosen.offsetWidth }
          : null;
      // Only a real move re-renders (an equal object would loop through the effect).
      setIndicator((prev) => (prev?.x === next?.x && prev?.width === next?.width ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    for (const button of track.querySelectorAll("button")) observer.observe(button);
    return () => observer.disconnect();
  }, [layoutKey]);

  const placed = indicator !== null;
  return (
    <fieldset
      ref={trackRef}
      className="relative isolate inline-flex max-w-full min-w-0 gap-1 overflow-x-auto rounded-full border border-line-soft bg-mist-100 p-1.5"
    >
      <legend className="sr-only">{label}</legend>
      {placed && (
        <span
          aria-hidden="true"
          data-segment-indicator=""
          className="pointer-events-none absolute top-1.5 bottom-1.5 left-0 z-[1] rounded-full bg-ink-800 transition-[transform,width] duration-200 ease-out motion-reduce:transition-none"
          style={{ transform: `translateX(${indicator.x}px)`, width: indicator.width }}
        />
      )}
      {options.map((o) => {
        const chosen = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={chosen}
            onClick={() => onChange(o.value)}
            className={cn(
              // No z-index of its own (so its layers join the track's) until it has focus.
              "relative rounded-full px-4 py-1.5 text-sm whitespace-nowrap transition-colors duration-100 ease-out focus-visible:z-[3] motion-reduce:transition-none",
              chosen
                ? cn("font-bold text-white delay-100", !placed && "bg-ink-800")
                : // The hover tint is a layer under the indicator, never the button's own fill.
                  "font-medium text-mist-600 before:absolute before:inset-0 before:z-0 before:rounded-full before:transition-colors before:duration-100 before:ease-out hover:text-ink-800 hover:before:bg-surface motion-reduce:before:transition-none",
            )}
          >
            <span data-segment-label="" className="relative z-[2]">
              {o.label}
              {o.count !== undefined && (
                <span
                  className={cn(
                    "ml-2 rounded-full px-1.5 text-xs font-bold tabular-nums",
                    chosen ? "bg-surface text-ink-900" : "bg-mist-200 text-ink-800",
                  )}
                >
                  {o.count}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}
