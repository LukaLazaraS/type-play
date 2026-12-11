import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "./cx";

export type DataColumn = { label: string; /** Figures: right-aligned, tabular. */ num?: boolean; /** Gets the room left over. */ wide?: boolean };
export type DataRow = { key: string; href?: string; cells: ReactNode[]; actions?: ReactNode };

/**
 * A plain table as rows (the admin panel, 2026-12-11): a header line, then one row per item; a row with `href` is one
 * link, so the whole row opens it (keyboard: Tab, Enter). `actions` sit at the row's end, outside the link. On a phone
 * (under 700px) each row stacks: the first cell as its title, the others as "label value" pairs that wrap. An empty list
 * shows `empty` instead.
 */
export function DataRows({ columns, rows, empty, label, className }: { columns: DataColumn[]; rows: DataRow[]; empty: ReactNode; label: string; className?: string }) {
  if (!rows.length) return <p className="datarows__empty">{empty}</p>;
  const template = columns.map((c) => (c.wide ? "minmax(180px, 3fr)" : c.num ? "minmax(64px, 1fr)" : "minmax(90px, 1.4fr)")).join(" ");
  const cells = (r: DataRow) =>
    r.cells.map((cell, i) => (
      <span key={i} className={cx("datarows__cell", columns[i]?.num && "datarows__cell--num", i === 0 && "datarows__cell--first")} data-label={columns[i]?.label}>
        {cell}
      </span>
    ));
  return (
    <div className={cx("datarows", className)} role="list" aria-label={label} style={{ ["--cols" as string]: template }}>
      <div className="datarows__head" aria-hidden="true">
        {columns.map((c) => (
          <span key={c.label} className={cx("datarows__cell", c.num && "datarows__cell--num")}>
            {c.label}
          </span>
        ))}
      </div>
      {rows.map((r) => (
        <div key={r.key} className={cx("datarows__row", r.actions !== undefined && "datarows__row--actions")} role="listitem">
          {r.href ? (
            <Link href={r.href} className="datarows__link">
              {cells(r)}
            </Link>
          ) : (
            <span className="datarows__link">{cells(r)}</span>
          )}
          {r.actions !== undefined && <span className="datarows__actions">{r.actions}</span>}
        </div>
      ))}
    </div>
  );
}
