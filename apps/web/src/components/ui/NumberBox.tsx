"use client";

import { useState, type CSSProperties } from "react";
import { cx } from "./cx";

/**
 * A number typed in (beside a slider in the Tune panel, 2026-11-22; apps/web/README.md "The Tune panel"): a small box
 * of its own number's width, ink on Ink Recess, 17px figures (a phone doesn't zoom in) and the unit after them, 44px tall. What is typed is
 * kept on Enter or when the box is left; Escape puts the number back; the up and down arrows step it. `chars`: the room
 * the longest number takes. A number is only ever handed on as typed: the parent clamps it to its range and step, and
 * the box then shows what it kept. The whole box is its label: a tap anywhere in its 44px goes into the number.
 */
export function NumberBox({
  id,
  value,
  format,
  unit,
  chars,
  step,
  label,
  describedBy,
  disabled,
  signed,
  onCommit,
  className,
}: {
  id: string;
  value: number;
  /** The number as the box shows it ("1.2", "2600"). */
  format: (x: number) => string;
  unit?: string;
  chars: number;
  step: number;
  /** Its name for screen readers ("Gravity, the number"). */
  label: string;
  describedBy?: string;
  disabled?: boolean;
  /** Its range goes below 0: a phone's keyboard with a minus sign (iOS's decimal pad has none). */
  signed?: boolean;
  onCommit: (value: number) => void;
  className?: string;
}) {
  // While the keyboard is in the box: the words as typed; otherwise the number it holds.
  const [typed, setTyped] = useState<string | null>(null);
  const shown = typed ?? format(value);
  const keep = () => {
    if (typed === null) return;
    const n = Number(typed.trim().replace(",", "."));
    setTyped(null);
    if (typed.trim() !== "" && Number.isFinite(n) && n !== value) onCommit(n);
  };
  return (
    <label className={cx("numberbox", className)} style={{ "--chars": chars } as CSSProperties} data-disabled={disabled || undefined}>
      <input
        id={id}
        type="text"
        inputMode={signed ? "text" : "decimal"}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        value={shown}
        disabled={disabled}
        aria-label={label}
        aria-describedby={describedBy}
        onFocus={(e) => {
          setTyped(format(value));
          e.currentTarget.select();
        }}
        onChange={(e) => setTyped(e.currentTarget.value)}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            keep();
            // Still in the box, ready for another number: it shows the kept one, selected.
            const box = e.currentTarget;
            requestAnimationFrame(() => document.activeElement === box && box.select());
          } else if (e.key === "Escape" && typed !== null && typed !== format(value)) {
            e.preventDefault();
            e.stopPropagation(); // the first Escape puts the number back; the next one may close what the box is in
            setTyped(format(value));
          } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const from = Number((typed ?? "").trim().replace(",", "."));
            onCommit((Number.isFinite(from) && typed?.trim() ? from : value) + (e.key === "ArrowUp" ? step : -step));
            setTyped(null);
          }
        }}
      />
      {unit && (
        <span className="numberbox__unit" aria-hidden="true">
          {unit}
        </span>
      )}
    </label>
  );
}
