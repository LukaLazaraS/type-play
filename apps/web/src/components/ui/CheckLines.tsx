import { Check, CircleDashed, Eye } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { cx } from "./cx";

export type CheckStatus = "ok" | "fail" | "warn" | "todo";
export type CheckLine = { id: string; status: CheckStatus; text: ReactNode; action?: ReactNode };

const SAID: Record<CheckStatus, string> = { ok: "", fail: "Problem: ", warn: "Worth a look: ", todo: "Not checked yet: " };

/**
 * A list of checks, one sentence each (an Android build's checks; the Play wizard's pre-upload check, 2026-11-22): a bold
 * tick when fine, the hot dot with the sentence in 600 for a problem, an eye in ink with the sentence in 600 for one worth
 * a look, a dashed circle with muted words for one not checked yet. No green, no red; each state is also said to a
 * screen reader. `action` follows the sentence (the wizard's "Fix it in step 3").
 */
export function CheckLines({ lines, className }: { lines: CheckLine[]; className?: string }) {
  return (
    <ul className={cx("checks", className)}>
      {lines.map((c) => (
        <li key={c.id} className="checks__item" data-status={c.status} data-ok={c.status === "ok" || undefined}>
          {c.status === "ok" ? (
            <Check size={16} weight="bold" aria-hidden="true" />
          ) : c.status === "fail" ? (
            <span className="checks__dot" aria-hidden="true" />
          ) : c.status === "warn" ? (
            <Eye size={16} weight="bold" aria-hidden="true" />
          ) : (
            <CircleDashed size={16} weight="bold" aria-hidden="true" />
          )}
          <span>
            {SAID[c.status] && <span className="sr-only">{SAID[c.status]}</span>}
            {c.text}
            {c.action && <span className="checks__action"> {c.action}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
