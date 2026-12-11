import type { ReactNode } from "react";
import { cx } from "./cx";

/**
 * A number tile (the admin panel, 2026-12-11): a small label, the figure big, and a muted line under it ("7 days 41 ·
 * 30 days 120"). `StatTiles` lays them out in a grid that fills the width: four across on a computer, two on a phone.
 */
export function StatTile({ label, value, sub, tone }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: "warn" }) {
  return (
    <div className={cx("stattile", tone === "warn" && "stattile--warn")}>
      <span className="stattile__label">{label}</span>
      <span className="stattile__value">{value}</span>
      {sub !== undefined && <span className="stattile__sub">{sub}</span>}
    </div>
  );
}

export function StatTiles({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="stattiles" role="group" aria-label={label}>
      {children}
    </div>
  );
}
