"use client";

import { Check } from "@phosphor-icons/react";
import type { MouseEvent, ReactNode } from "react";
import { Anchor } from "./Anchor";
import { cx } from "./cx";

export type StepStatus = "todo" | "done" | "attention";
export type StepItem<T extends string> = { id: T; title: ReactNode; status: StepStatus; href: string };

/**
 * The steps of a task done over days (the Google Play wizard, 2026-11-22): an ordered list of links, one per step, each
 * with its mark (its number while to do, an ink circle with a check once done, the hot dot when it needs a look) and,
 * for done and needs-a-look, the word under its title, so no state is told by colour alone. The open step is
 * `aria-current="step"` on a Field row. A plain click calls `onPick` (the page moves the keyboard to the step); a click
 * with a modifier key, or a middle click, opens the link as links do.
 */
export function StepList<T extends string>({
  label,
  steps,
  current,
  words,
  onPick,
  className,
}: {
  label: string;
  steps: StepItem<T>[];
  current: T | null;
  words: { todo: string; done: string; attention: string; step: (n: number) => string };
  onPick: (id: T) => void;
  className?: string;
}) {
  const pick = (e: MouseEvent<HTMLAnchorElement>, id: T) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onPick(id);
  };
  return (
    <nav className={cx("steplist", className)} aria-label={label}>
      <ol className="steplist__list">
        {steps.map((s, i) => (
          <li key={s.id} className="steplist__item">
            <Anchor href={s.href} className="steplist__link" data-status={s.status} aria-current={s.id === current ? "step" : undefined} onClick={(e) => pick(e, s.id)}>
              <span className="steplist__mark" aria-hidden="true">
                {s.status === "done" ? <Check size={15} weight="bold" /> : s.status === "attention" ? <span className="steplist__dot" /> : <span className="figures">{i + 1}</span>}
              </span>
              <span className="steplist__text">
                <span className="sr-only">{words.step(i + 1)}: </span>
                <span className="steplist__title">{s.title}</span>
                {s.status === "todo" ? <span className="sr-only">, {words.todo}</span> : <span className="steplist__state">{words[s.status]}</span>}
              </span>
            </Anchor>
          </li>
        ))}
      </ol>
    </nav>
  );
}
