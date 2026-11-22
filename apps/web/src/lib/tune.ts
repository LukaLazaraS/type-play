// The Tune panel's numbers (2026-11-22). The API is the authority (it clamps and snaps every kept number by
// packages/agent/tools/tuning.mjs); the panel does the same so what it shows and plays is what will be kept.
import type { Tunable } from "@typeplay/shared";

const decimalsOf = (x: number) => {
  const s = String(x);
  if (s.includes("e-")) return Number(s.split("e-")[1]) || 0;
  return s.includes(".") ? s.split(".")[1].length : 0;
};

/** The places a tunable's numbers have: its step's (or its min's, when that has more). */
export const placesOf = (t: Pick<Tunable, "min" | "step">) => Math.min(10, Math.max(decimalsOf(t.step), decimalsOf(t.min)));

/** x clamped to [min, max] and snapped to the nearest step from min: tuning.mjs `clampValue`, number for number. */
export function clampValue(t: Pick<Tunable, "min" | "max" | "step" | "default">, x: number): number {
  if (!Number.isFinite(x)) return t.default;
  const places = placesOf(t);
  const stops = Math.round(Number(((Math.min(t.max, Math.max(t.min, x)) - t.min) / t.step).toFixed(9)));
  let v = Number((t.min + stops * t.step).toFixed(places));
  if (v > t.max) v = Number((v - t.step).toFixed(places));
  return Math.min(t.max, Math.max(t.min, v));
}

/** The number as the panel writes it: the step's places, no more ("1.20" for a 0.05 step reads "1.20"; 2600 stays 2600). */
export const formatValue = (t: Pick<Tunable, "min" | "step">, x: number) => x.toFixed(placesOf(t));

/** Words for a number in a sentence: no trailing zeros, thousands grouped (2,600; 0.5). */
export const sayNumber = (x: number) => Number(x.toFixed(6)).toLocaleString("en-US", { maximumFractionDigits: 6 });

/** A unit that sits on the number ("1.2×", "50%", "90°") or after a space ("3 lives", "0.5 s"). */
const tight = (unit: string) => /^[×%°]/.test(unit);

/** The number with its unit, as said or shown in a line: "1.2×", "3 lives", "2,600". */
export const withUnit = (t: Pick<Tunable, "unit">, x: string) => (t.unit ? (tight(t.unit) ? `${x}${t.unit}` : `${x} ${t.unit}`) : x);

/** What a screen reader says for a slider's value: the number in words and its unit, "×" as "times". */
export const valueText = (t: Pick<Tunable, "unit">, x: number) => {
  const n = sayNumber(x);
  if (!t.unit) return n;
  if (t.unit === "×") return `${n} times`;
  if (t.unit === "%") return `${n} percent`;
  return withUnit(t, n);
};

/** The unit as words, for a screen reader ("×": "times"). */
export const unitWords = (t: Pick<Tunable, "unit">) => (t.unit === "×" ? "times" : t.unit === "%" ? "percent" : t.unit === "°" ? "degrees" : t.unit);

/** The room the box needs: the longest of its numbers as the box writes them. */
export const charsOf = (t: Pick<Tunable, "min" | "max" | "step">) => Math.max(formatValue(t, t.min).length, formatValue(t, t.max).length, 2);

/** The numbers being tried, for the game frame's `tune` (play.html): only the ones that differ from what the game plays. */
export const tuneParam = (values: Record<string, number>) => (Object.keys(values).length ? JSON.stringify(values) : undefined);
