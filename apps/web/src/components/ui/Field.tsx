"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithRef, type ReactNode } from "react";
import { cx } from "./cx";
import { ErrorLine } from "./ErrorLine";

type FieldProps = {
  id: string;
  /** The field's name above it (600 15px); `labelHidden` keeps it for screen readers only. Without one, give aria-label. */
  label?: ReactNode;
  labelHidden?: boolean;
  /** "Optional", muted, after the label. */
  optional?: boolean;
  /** A muted line under the box, read with the field. */
  hint?: ReactNode;
  /** What is wrong, in the hint's place: ink 600 after the hot dot, announced, and the field marked invalid. */
  error?: ReactNode;
  /** More lines that describe the field, by id. */
  describedBy?: string;
  /** The Field box's look: a one-line box (2px 16px, for an input) or the roomy one (6px 20px, for words); on a Field
   * panel the box is paper; on ink it is Ink Recess with white words (the game's name in its bar). `dim`: muted words. */
  line?: boolean;
  tone?: "field" | "paper" | "ink";
  dim?: boolean;
  /** The box's own extras (its fonts, its flex). */
  boxClassName?: string;
  /** The box wears the keyboard's ring without the keyboard in it: something dragged over it can be dropped there
   * (pictures over the idea box or the composer, 2026-11-04). */
  ringed?: boolean;
};

const boxClass = ({ line, tone, dim, ringed, boxClassName }: Pick<FieldProps, "line" | "tone" | "dim" | "ringed" | "boxClassName">) =>
  cx("field", line && "field--line", tone === "paper" && "field--paper", tone === "ink" && "field--ink", dim && "field--dim", ringed && "field--ringed", boxClassName);

/** The field's name, for a box laid out apart from it (the beta code's label over its row). */
export function FieldLabel({ htmlFor, optional, hidden, children }: { htmlFor: string; optional?: boolean; hidden?: boolean; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className={hidden ? "sr-only" : "field-label"}>
      {children}
      {optional && (
        <>
          {" "}
          <span className="field-optional">Optional</span>
        </>
      )}
    </label>
  );
}

/** The ids the control is described by: the error or the hint, then any others. */
const describe = (id: string, { hint, error, describedBy }: Pick<FieldProps, "hint" | "error" | "describedBy">, more?: string) =>
  [error ? `${id}-error` : hint ? `${id}-hint` : null, more, describedBy].filter(Boolean).join(" ") || undefined;

function Below({ id, hint, error }: Pick<FieldProps, "id" | "hint" | "error">) {
  if (error) return <ErrorLine id={`${id}-error`}>{error}</ErrorLine>;
  if (hint !== undefined && hint !== null && hint !== false)
    return (
      <p id={`${id}-hint`} className="field-hint">
        {hint}
      </p>
    );
  return null;
}

/**
 * A one-line text box (DESIGN.md: the Field box): its label, the box (Field, the field radius, the amber ring while the
 * keyboard is in it, the hot caret, 17px words so a phone doesn't zoom in), then a hint or the error. No wrapper of its
 * own: the parts go where its parent lays them out.
 */
export function TextField({ id, label, labelHidden, optional, hint, error, describedBy, line = true, tone, dim, boxClassName, count, ...input }: FieldProps & Omit<ComponentPropsWithRef<"input">, "id"> & { count?: Count }) {
  const left = lettersLeft(count, String(input.value ?? ""));
  const countId = left !== null ? `${id}-count` : undefined;
  return (
    <>
      {label !== undefined && (
        <FieldLabel htmlFor={id} optional={optional} hidden={labelHidden}>
          {label}
        </FieldLabel>
      )}
      <div className={boxClass({ line, tone, dim, boxClassName })}>
        <input {...input} id={id} aria-describedby={describe(id, { hint, error, describedBy }, countId)} aria-invalid={error ? true : input["aria-invalid"]} />
      </div>
      {left !== null && <CountLine id={countId!} left={left} full={count!.full} unit={count!.unit} />}
      <Below id={id} hint={hint} error={error} />
    </>
  );
}

/** A choice from a list, in the Field box (an Android build's version). */
export function Select({ id, label, labelHidden, optional, hint, error, describedBy, tone, dim, boxClassName, children, ...select }: FieldProps & Omit<ComponentPropsWithRef<"select">, "id">) {
  return (
    <>
      {label !== undefined && (
        <FieldLabel htmlFor={id} optional={optional} hidden={labelHidden}>
          {label}
        </FieldLabel>
      )}
      <div className={boxClass({ line: true, tone, dim, boxClassName })}>
        <select {...select} id={id} aria-describedby={describe(id, { hint, error, describedBy })}>
          {children}
        </select>
      </div>
      <Below id={id} hint={hint} error={error} />
    </>
  );
}

/**
 * Letters left, from `from` letters on; at the limit a sentence instead. `of` counts the letters when the limit is the
 * API's in letters (code points: an emoji is one) rather than the box's `maxLength` (UTF-16 units: an emoji is two).
 * `unit` names what is counted when it isn't letters (the App Store's keywords count bytes: "12 bytes left").
 */
export type Count = { from: number; max: number; full: ReactNode; of?: (value: string) => number; unit?: { one: string; many: string } };

/** The letters left once the count shows (null before `from`). */
function lettersLeft(count: Count | undefined, value: string): number | null {
  if (!count) return null;
  const length = count.of ? count.of(value) : value.length;
  return length >= count.from ? count.max - length : null;
}

/** "28 letters left" in figures, or the sentence at the limit (TextField and TextArea, `count`). */
function CountLine({ id, left, full, unit = { one: "letter", many: "letters" } }: { id: string; left: number; full: ReactNode; unit?: Count["unit"] }) {
  return left <= 0 ? (
    <p id={id} className="field-hint">
      {full}
    </p>
  ) : (
    <p id={id} className="figures field-count">
      {left.toLocaleString("en-US")} {left === 1 ? unit!.one : unit!.many} left
    </p>
  );
}

/** A growing textarea's height: its words' height, up to `grow`, then it scrolls. */
function fitHeight(el: HTMLTextAreaElement, grow: number) {
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, grow)}px`;
}

/**
 * Words over more than one line (the idea, a change, a note): the Field box with a textarea that grows with its words up
 * to `grow` pixels, then scrolls. `count` shows the letters left near the limit; `action` sits in the box after the
 * words (the home page's Make my game, Add pictures); `before` in the box before them (the pictures to send). `cut`:
 * said in the hint's place after a paste that `maxLength` cut, until the next change.
 */
export function TextArea({
  id,
  label,
  labelHidden,
  optional,
  hint,
  error,
  describedBy,
  line,
  tone,
  dim,
  boxClassName,
  ringed,
  grow,
  count,
  action,
  before,
  cut,
  value,
  ref,
  onPaste,
  onChange,
  ...area
}: FieldProps & Omit<ComponentPropsWithRef<"textarea">, "id" | "value"> & { value: string; grow?: number; count?: Count; action?: ReactNode; before?: ReactNode; cut?: string }) {
  const own = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const el = own.current;
    if (el && grow) fitHeight(el, grow);
  }, [value, grow]);
  // The words' height changes with the box's width too (a phone turned upright, a narrower window, a page that moves
  // its columns), with the window (a zoom, a larger text setting, which may leave a capped box as wide) and when the web
  // font arrives: measured again then, once a frame, or the last lines hide behind a stale height. Only a change of the
  // box's width counts for the observer, so setting the height doesn't call it again.
  useEffect(() => {
    const el = own.current;
    if (!el || !grow) return;
    let frame = 0;
    let live = true;
    const refit = () => {
      if (!live) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fitHeight(el, grow));
    };
    let width = el.clientWidth;
    const ro =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            if (el.clientWidth === width) return;
            width = el.clientWidth;
            refit();
          });
    ro?.observe(el);
    addEventListener("resize", refit);
    void document.fonts?.ready.then(refit);
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      ro?.disconnect();
      removeEventListener("resize", refit);
    };
  }, [grow]);
  const left = lettersLeft(count, value);
  const countId = left !== null ? `${id}-count` : undefined;
  // The browser cuts a paste at maxLength without a word. The change it makes comes right after the paste event (none at
  // all in a full box), so the change that belongs to it keeps the line and the next one takes it away.
  const [wasCut, setWasCut] = useState(false);
  const pasting = useRef(false);
  return (
    <>
      {label !== undefined && (
        <FieldLabel htmlFor={id} optional={optional} hidden={labelHidden}>
          {label}
        </FieldLabel>
      )}
      <div className={boxClass({ line, tone, dim, ringed, boxClassName })}>
        {before}
        <textarea
          {...area}
          ref={(el) => {
            own.current = el;
            if (typeof ref === "function") ref(el);
            else if (ref) (ref as { current: HTMLTextAreaElement | null }).current = el;
          }}
          id={id}
          value={value}
          onPaste={(e) => {
            onPaste?.(e);
            if (!cut || !area.maxLength || e.defaultPrevented) return;
            const { selectionStart, selectionEnd } = e.currentTarget;
            const pasted = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
            setWasCut(value.length - (selectionEnd - selectionStart) + pasted.length > area.maxLength);
            pasting.current = true;
            setTimeout(() => (pasting.current = false));
          }}
          onChange={(e) => {
            if (!pasting.current) setWasCut(false);
            onChange?.(e);
          }}
          aria-describedby={describe(id, { hint: hint || wasCut, error, describedBy }, countId)}
          aria-invalid={error ? true : area["aria-invalid"]}
        />
        {action}
      </div>
      {left !== null && <CountLine id={countId!} left={left} full={count!.full} unit={count!.unit} />}
      {wasCut && !error ? <ErrorLine id={`${id}-hint`}>{cut}</ErrorLine> : <Below id={id} hint={hint} error={error} />}
    </>
  );
}
