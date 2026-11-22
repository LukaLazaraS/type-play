"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { cx } from "./cx";

/** Where a number sits between min and max, 0 to 1. */
const share = (x: number, min: number, max: number) => (max > min ? Math.min(1, Math.max(0, (x - min) / (max - min))) : 0);

/**
 * A slider for a number (the Tune panel, 2026-11-22; apps/web/README.md "The Tune panel"): a native
 * `<input type="range">` with its own look, so the keyboard (arrows, Page Up/Down, Home, End) and screen readers work as everywhere. On ink: an ink track, the
 * part up to the thumb paper, a 28px paper thumb inside a 44px row (a finger's target), the two-tone focus ring round the
 * thumb. `mark` draws a short tick at a number on the track (the Tune panel: the AI's number). The fill is a box behind
 * the transparent input, not a gradient (the Overlap Rule).
 * `onInput` follows every move (the number beside it); `onCommit` comes once a move ends: the finger or mouse let go, or a
 * key pressed (the browser's own `change`).
 */
export function Slider({
  id,
  value,
  min,
  max,
  step,
  valueText,
  mark,
  disabled,
  labelledBy,
  describedBy,
  onInput,
  onCommit,
  className,
}: {
  id: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** What a screen reader says for the value, with its unit ("1.2 times", "3 lives"). */
  valueText: string;
  mark?: number;
  disabled?: boolean;
  labelledBy: string;
  describedBy?: string;
  onInput: (value: number) => void;
  onCommit: (value: number) => void;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const commit = useRef(onCommit);
  useEffect(() => {
    commit.current = onCommit;
  });
  // React's onChange is the browser's `input` event (every move); the release is its own `change` event.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const onChange = () => commit.current(Number(el.value));
    el.addEventListener("change", onChange);
    return () => el.removeEventListener("change", onChange);
  }, []);
  const style = { "--p": share(value, min, max), ...(mark !== undefined ? { "--m": share(mark, min, max) } : {}) } as CSSProperties;
  return (
    <div className={cx("slider", className)} style={style} data-disabled={disabled || undefined}>
      <span className="slider__track" aria-hidden="true">
        <span className="slider__fill" />
        {mark !== undefined && <span className="slider__mark" />}
      </span>
      <input
        ref={input}
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        aria-valuetext={valueText}
        onChange={(e) => onInput(Number(e.currentTarget.value))}
      />
    </div>
  );
}
