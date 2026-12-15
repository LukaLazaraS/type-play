import type { ReactNode } from "react";
import { cx } from "./cx";

export type FaqItem = { q: string; a: ReactNode; wide?: boolean };

/**
 * Questions and answers (/pricing's "Good to know", a comparison page's questions): a grid of paper widgets, each with
 * its question in bold over its answer. An answer is words in a paragraph, or, with `blocks`, the caller's own blocks (a
 * comparison's answer is a list of facts, each with its source). `wide` takes the grid's whole width (an answer that
 * closes the grid, so an odd count never leaves one alone). The page puts the same words in FAQPage JSON-LD if it wants.
 */
export function Faq({ items, blocks = false, className }: { items: readonly FaqItem[]; blocks?: boolean; className?: string }) {
  return (
    <div className={cx("faq", className)}>
      {items.map((f) => (
        <div key={f.q} className={cx("widget", f.wide && "faq__wide")}>
          <b>{f.q}</b>
          {blocks ? f.a : <p>{f.a}</p>}
        </div>
      ))}
    </div>
  );
}
