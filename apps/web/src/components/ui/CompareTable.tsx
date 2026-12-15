import type { ReactNode } from "react";
import { Address } from "./Address";
import { TextLink } from "./TextLink";
import { cx } from "./cx";

/** Where a cell's fact comes from: a page (ours by its path, a rival's by its full address) and, for a rival's, the day
 * it was read there ("15 December 2026"). */
export type CompareSource = { href: string; label: string; read?: string };
export type CompareCell = { text: ReactNode; source?: CompareSource };
export type CompareRow = { id: string; name: string; cells: readonly [CompareCell, CompareCell] };

/**
 * Two products side by side (the comparison pages, /alternatives/<rival>): a real table, a topic a row, the two products
 * across, each fact with the page it comes from under it ("Checked 15 December 2026 on rosebud.ai/pricing"). A screen reader
 * names the topic and the product for every cell. Wide, three columns; once the widget is narrower than 34em (a phone,
 * or large text on a tablet) each row's topic takes the full width over its two facts, and each fact shows its product's
 * name above it (globals.css "Compare table"); the header row stays for screen readers, out of sight.
 */
export function CompareTable({ id, caption, columns, rows, className }: { id: string; caption: string; columns: readonly [string, string]; rows: readonly CompareRow[]; className?: string }) {
  return (
    <div className={cx("widget", "compare", className)}>
      {/* Named by its caption through aria-labelledby too: rows laid out as blocks (a phone) can lose the caption's name. */}
      <table className="compare__table" role="table" aria-labelledby={`${id}-caption`}>
        <caption id={`${id}-caption`} className="sr-only">
          {caption}
        </caption>
        <thead role="rowgroup">
          <tr className="compare__head" role="row">
            <td className="compare__corner" role="cell" />
            {columns.map((c) => (
              <th key={c} scope="col" role="columnheader" className="compare__col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => (
            <tr key={row.id} className="compare__row" role="row">
              <th scope="row" role="rowheader" className="compare__topic">
                {row.name}
              </th>
              {row.cells.map((cell, i) => (
                <td key={i} role="cell" className="compare__cell">
                  {/* Its product's name, shown only when the row reads down; screen readers have it from the header. */}
                  <span className="compare__who" aria-hidden="true">
                    {columns[i]}
                  </span>
                  <span className="compare__text">{cell.text}</span>
                  {cell.source && <SourceLine source={cell.source} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "Checked 15 December 2026 on rosebud.ai/pricing" (a rival's) or "From typeplay.app/pricing" (ours) under a fact. The
 * address comes last, so no comma can start a line after it, and breaks only at its own places. */
export function SourceLine({ source, className }: { source: CompareSource; className?: string }) {
  const external = !source.href.startsWith("/");
  return (
    <span className={cx("compare__source", className)}>
      {source.read ? <>Checked {source.read} on </> : <>From </>}
      <TextLink href={source.href} newTab={external} rel={external ? "noopener nofollow" : undefined}>
        <Address value={source.label} />
        {external && <span className="sr-only"> (opens in a new tab)</span>}
      </TextLink>
    </span>
  );
}

/** A list of facts, each with its source under it ("Where Rosebud AI is ahead"); `ordered`: steps, numbered ("Moving
 * from Rosebud AI"). */
export function FactList({ items, ordered = false }: { items: readonly { text: ReactNode; source?: CompareSource }[]; ordered?: boolean }) {
  const List = ordered ? "ol" : "ul";
  return (
    <List className={cx("factlist", ordered && "factlist--ordered")}>
      {items.map((item, i) => (
        <li key={i}>
          <span>{item.text}</span>
          {item.source && <SourceLine source={item.source} />}
        </li>
      ))}
    </List>
  );
}
