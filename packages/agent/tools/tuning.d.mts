// Types for tuning.mjs, so the API (apps/server) reads and saves a game's tuning.json by the same rules as the check.
export const TUNING_FILE: string;
export const TUNING_MAX_BYTES: number;
export const TUNING_MAX_ENTRIES: number;
export const TUNING_NAME: RegExp;
export const TUNING_LABEL_MAX: number;
export const TUNING_UNIT_MAX: number;
export const TUNING_MAX_STOPS: number;
export const TUNE_LABEL_MAX: number;
export interface TunableEntry {
  name: string;
  label: string;
  /** "" when the file gives none. */
  unit: string;
  min: number;
  max: number;
  step: number;
  default: number;
  /** The player's saved number, clamped and snapped; the default when none is saved. */
  value: number;
}
export interface TuneChange {
  name: string;
  label: string;
  from: number;
  to: number;
  default: number;
}
export function clampValue(t: { min: number; max: number; step: number; default: number }, x: unknown): number;
export function formatNumber(x: number): string;
export function parseTuning(text: unknown): { tunables: TunableEntry[]; errors: string[] };
export function applyValues(text: string, values: unknown): { text: string | null; changes: TuneChange[]; tunables: TunableEntry[]; errors: string[] };
export function tuneLabel(changes: TuneChange[]): string;
export function updateNotes(notes: string, tunables: TunableEntry[]): string;
export type ApplyResult =
  | { ok: false; errors: string[] }
  | { ok: true; changed: false; changes: TuneChange[]; tunables: TunableEntry[] }
  | { ok: true; changed: true; changes: TuneChange[]; tunables: TunableEntry[]; label: string; commit: string };
export function applyInFolder(dir: string, values: unknown): ApplyResult;
