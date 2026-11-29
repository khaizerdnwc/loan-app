import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon";

/**
 * The ADR 0024 KPI card: an optional icon tile, a muted label, a large figure and an optional
 * note, on the soft card surface. The icon is decorative (the label names the figure); the
 * tile is the gold tint with gold-700 line art (5.3:1 on gold-050). No change chip: no
 * endpoint gives a prior-period figure, and the browser derives none (docs/ROADMAP.md).
 */
export function StatCard({
  label,
  value,
  note,
  icon,
}: {
  label: string;
  value: ReactNode;
  note?: string;
  icon?: IconName;
}) {
  return (
    <div className="flex h-full items-start gap-3.5 rounded-card border border-line-soft bg-surface px-5 py-4 shadow-card">
      {icon && (
        <span
          data-stat-icon={icon}
          className="grid size-11 shrink-0 place-items-center rounded-tile bg-gold-050 text-gold-700"
        >
          <Icon name={icon} />
        </span>
      )}
      <div className="min-w-0">
        <p className="text-sm font-medium text-mist-500">{label}</p>
        <p className="mt-1 text-stat leading-tight font-extrabold text-ink-900 tabular-nums">
          {value}
        </p>
        {note && <p className="text-xs text-mist-500">{note}</p>}
      </div>
    </div>
  );
}
