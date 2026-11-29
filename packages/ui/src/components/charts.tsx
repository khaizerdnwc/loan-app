import { cn } from "../lib/cn";
import { formatNumber, formatRatioPercent } from "../lib/format";
import { EmptyState } from "./empty-state";

/**
 * Small inline-SVG charts for the ADR 0024 dashboard and report cards (no chart library).
 *
 * Rules every chart here follows (UX-1, UX-2):
 * - The SVG is decorative (`aria-hidden`). The visible legend is the text equivalent: it names
 *   every figure the chart draws, through the shared formatters (`formatNumber` for counts by
 *   default, `formatRatioPercent` for shares). Meaning never rides on colour alone.
 * - `value` is a COUNT: the chart scales by it and the donut's legend share is of those counts.
 *   A datum with the API's `share` is sized by that share instead (geometry only); all data
 *   in one chart carry `share` or none do.
 *   Pass `display` for a rate the caller formatted (`formatRatioPercent`). An amount series
 *   (`formatPeso` in `display`) is shown only with a share from the API (`share`), or with
 *   `showShare={false}`: the browser never prints a float-derived share beside a peso figure
 *   (money is exact, ADR 0019).
 * - Labels need not be unique: legend items and shapes are keyed by index and label.
 * - A negative or non-finite value (NaN, Infinity) is drawn and counted as zero.
 * - Colours are token classes (`stroke-ink-800`, `fill-gold-600`…), never literals
 *   (house/no-raw-colour). Every series tone is at least 3:1 against the white card (non-text
 *   contrast): ink-800 13.5, gold-600 3.7, ok-700 6.2, bad-500 4.1, info-700 7.5, mist-500
 *   5.0 :1. gold-500 (2.8:1) is not a series tone.
 * - Empty data shows an EmptyState; data that is all zero draws an empty track and says so in
 *   words; a single slice draws a whole ring.
 */
export type ChartTone = "ink" | "gold" | "ok" | "bad" | "info" | "mist";

const STROKE: Record<ChartTone, string> = {
  ink: "stroke-ink-800",
  gold: "stroke-gold-600",
  ok: "stroke-ok-700",
  bad: "stroke-bad-500",
  info: "stroke-info-700",
  mist: "stroke-mist-500",
};

const FILL: Record<ChartTone, string> = {
  ink: "fill-ink-800",
  gold: "fill-gold-600",
  ok: "fill-ok-700",
  bad: "fill-bad-500",
  info: "fill-info-700",
  mist: "fill-mist-500",
};

const SWATCH: Record<ChartTone, string> = {
  ink: "bg-ink-800",
  gold: "bg-gold-600",
  ok: "bg-ok-700",
  bad: "bg-bad-500",
  info: "bg-info-700",
  mist: "bg-mist-500",
};

/** The default order of tones when a datum names none. */
const SERIES: ChartTone[] = ["ink", "gold", "ok", "info", "bad", "mist"];

export interface ChartDatum {
  label: string;
  /** A count the chart scales by (negative or non-finite is drawn as zero). */
  value: number;
  /** The figure printed in the legend, already formatted; `formatNumber(value)` when absent. */
  display?: string;
  /**
   * The share printed beside the figure, as an API ratio string ("0.4300"), formatted with
   * `formatRatioPercent`. When absent the donut computes it from the counts; pass it (or
   * `showShare={false}`) for any series whose `display` is an amount. Give it on every datum
   * of a chart or on none: the donut sizes a datum with a share by the share and one without by
   * its count, so a mix would draw slices on two different scales.
   */
  share?: string;
  tone?: ChartTone;
}

interface ChartProps {
  /** What the chart shows ("Decisions by outcome, last 30 days"): names the legend list. */
  label: string;
  data: ChartDatum[];
  /** The empty state's line when there is no data at all. */
  empty?: string;
  /** The sentence shown when every value is zero. */
  zeroText?: string;
}

const toneOf = (d: ChartDatum, i: number): ChartTone =>
  d.tone ?? SERIES[i % SERIES.length] ?? "ink";
/**
 * Each datum with its stable key (position and label: labels need not be unique) and its tone,
 * so the shapes and the legend items stay matched.
 */
interface Keyed extends ChartDatum {
  key: string;
  tone: ChartTone;
}
const keyed = (data: ChartDatum[]): Keyed[] =>
  data.map((d, i) => ({ ...d, key: `${i}-${d.label}`, tone: toneOf(d, i) }));

const figureOf = (d: ChartDatum) => d.display ?? formatNumber(d.value);
const positive = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
/**
 * How much of the ring a datum takes: the API's `share` when given (an amount series, whose
 * counts and amounts can be in different proportions), else its count. Geometry only: the
 * printed share is still the API's string through `formatRatioPercent`.
 */
const weightOf = (d: ChartDatum) =>
  d.share !== undefined ? positive(Number(d.share)) : positive(d.value);

/** A share of the total as "56.0%", through the shared formatter (counts, not money). */
function shareOf(d: ChartDatum, total: number): string {
  if (d.share !== undefined) return formatRatioPercent(d.share);
  if (total <= 0) return formatRatioPercent("0");
  return formatRatioPercent((positive(d.value) / total).toFixed(4));
}

const RADIUS = 40;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** The white gap between neighbouring slices, in stroke length. */
const GAP = 1.6;

/**
 * A donut with a legend: each slice's label, figure and share of the counts (or the API's
 * `share`; `showShare={false}` leaves the share out). An optional centre figure (the total, a
 * rate) is printed in the ring and repeated for screen readers in the legend.
 */
export function DonutChart({
  label,
  data,
  empty = "No data for this period",
  zeroText = "Nothing to chart: every figure is zero.",
  centre,
  showShare = true,
}: ChartProps & { centre?: { value: string; label: string }; showShare?: boolean }) {
  if (data.length === 0) return <EmptyState title={empty} />;
  const items = keyed(data);
  // The counts' total, for a share the donut computes; the ring's total, for the geometry.
  const total = data.reduce((sum, d) => sum + positive(d.value), 0);
  const ring = data.reduce((sum, d) => sum + weightOf(d), 0);
  const slices = data.filter((d) => weightOf(d) > 0).length;
  let offset = 0;
  return (
    <figure data-chart="donut" className="flex flex-wrap items-center gap-x-6 gap-y-4">
      <div className="relative size-36 shrink-0">
        <svg
          viewBox="0 0 100 100"
          aria-hidden="true"
          focusable="false"
          className="size-full -rotate-90"
        >
          {ring === 0 ? (
            <circle
              data-track=""
              cx="50"
              cy="50"
              r={RADIUS}
              fill="none"
              strokeWidth="14"
              className="stroke-mist-200"
            />
          ) : (
            items.map((d) => {
              const v = weightOf(d);
              if (v === 0) return null;
              const length = (v / ring) * CIRCUMFERENCE;
              const dash = slices > 1 ? Math.max(length - GAP, 0.5) : CIRCUMFERENCE;
              const circle = (
                <circle
                  key={d.key}
                  data-slice={d.label}
                  cx="50"
                  cy="50"
                  r={RADIUS}
                  fill="none"
                  strokeWidth="14"
                  strokeDasharray={`${dash} ${CIRCUMFERENCE - dash}`}
                  strokeDashoffset={-offset}
                  className={STROKE[d.tone]}
                />
              );
              offset += length;
              return circle;
            })
          )}
        </svg>
        {centre && (
          <div
            aria-hidden="true"
            className="absolute inset-0 grid place-content-center text-center leading-tight"
          >
            <span className="text-lg font-extrabold text-ink-900 tabular-nums">{centre.value}</span>
            <span className="text-2xs font-bold tracking-wider text-mist-500 uppercase">
              {centre.label}
            </span>
          </div>
        )}
      </div>
      {/* At least 12rem beside the ring, or the legend wraps below it: a label never gets a
          zero-width column to break in. */}
      <figcaption className="min-w-48 flex-1">
        <ul aria-label={label} className="flex flex-col gap-1.5">
          {centre && (
            <li className="sr-only">
              {centre.label}: {centre.value}
            </li>
          )}
          {items.map((d) => (
            <li key={d.key} className="flex items-center gap-2.5 text-sm">
              <span
                aria-hidden="true"
                className={cn("size-2.5 shrink-0 rounded-full", SWATCH[d.tone])}
              />
              <span className="min-w-0 flex-1">{d.label}</span>
              <span className="font-semibold whitespace-nowrap text-ink-900 tabular-nums">
                <span className="sr-only">: </span>
                {figureOf(d)}
              </span>
              {showShare && (
                <span className="w-14 text-right whitespace-nowrap text-mist-500 tabular-nums">
                  <span className="sr-only">, </span>
                  {shareOf(d, total)}
                </span>
              )}
            </li>
          ))}
        </ul>
        {ring === 0 && <p className="mt-2 text-xs text-mist-500">{zeroText}</p>}
      </figcaption>
    </figure>
  );
}

/** Height of the bar area in SVG units; a positive value always shows at least a sliver. */
const BAR_AREA = 56;

/**
 * Vertical bars, one per datum, scaled to the largest value, with each label and figure under
 * its bar (an ordered list: the text equivalent). For period totals such as a funnel's stages.
 */
export function MiniBars({
  label,
  data,
  empty = "No data for this period",
  zeroText = "Nothing to chart: every figure is zero.",
}: ChartProps) {
  if (data.length === 0) return <EmptyState title={empty} />;
  const items = keyed(data);
  const top = Math.max(0, ...data.map((d) => positive(d.value)));
  const n = data.length;
  return (
    <figure data-chart="bars" className="flex flex-col gap-2">
      <svg
        viewBox={`0 0 ${n * 10} 60`}
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
        className="h-28 w-full"
      >
        {items.map((d, i) => {
          const v = positive(d.value);
          const h = top > 0 && v > 0 ? Math.max(2, (v / top) * BAR_AREA) : 0;
          return (
            <rect
              key={d.key}
              data-bar={d.label}
              x={i * 10 + 2}
              y={58 - h}
              width="6"
              height={h}
              rx="1"
              className={FILL[d.tone]}
            />
          );
        })}
        <line
          x1="0"
          x2={n * 10}
          y1="58.5"
          y2="58.5"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
          className="stroke-mist-300"
        />
      </svg>
      <figcaption>
        <ol
          aria-label={label}
          className="grid gap-2 text-center"
          style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}
        >
          {items.map((d) => (
            // Read "label: figure"; shown figure over label (column-reverse).
            <li key={d.key} className="flex min-w-0 flex-col-reverse">
              {/* Wraps at word boundaries ("Submitt ed" otherwise); a break forced on a phone-width
                  card gets a hyphen rather than overlapping. */}
              <span className="text-xs text-mist-500 hyphens-auto">{d.label}</span>
              <span className="text-sm font-semibold text-ink-900 tabular-nums">
                <span className="sr-only">: </span>
                {figureOf(d)}
              </span>
            </li>
          ))}
        </ol>
        {top === 0 && <p className="mt-2 text-xs text-mist-500">{zeroText}</p>}
      </figcaption>
    </figure>
  );
}
