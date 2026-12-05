// The game's icon, owner's side (2026-12-05): the words the "New icon" action sends, the chat line that sets a picture as
// the icon, and the picture checks made here before an upload so a refused file is said at once (the API checks again:
// apps/server src/games/icon.ts cleanOwnerIcon).
import { gameIcon as t } from "@/content/app";

/** What the "New icon" action sends as a chat message: packages/agent/tools/icon.mjs NEW_ICON_MESSAGE, which the runner
 * turns into an icon-only run (the icon step is the run; charged by what it cost, like a small change). */
export const NEW_ICON_MESSAGE = "Make a new icon for this game.";

/** The API's rules for the owner's icon: PNG, JPEG or WebP, 8 MB at most, 256 × 256 or more. */
export const ICON_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const ICON_ACCEPT = "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp";
export const ICON_MAX_BYTES = 8 * 1024 * 1024;
export const ICON_MIN_SIDE = 256;

/**
 * A chat message asking to use the attached picture as the game's icon ("use this picture as the icon", "make this the
 * app icon", "set it as my game's icon"): short, one request, naming the icon and the picture (this, it, the picture...).
 * A message asking for a new or changed icon ("make a new icon", "make the icon blue") is not one: that is the AI's.
 */
export function picturesAsIcon(text: string): boolean {
  const p = text.trim().toLowerCase().replace(/[.!\s]+$/, "");
  if (p.length > 80 || !/\bicon\b/.test(p) || /\b(new|another|different)\b/.test(p)) return false;
  // The picture is named before "icon" ("make icon for this game" asks the AI for one).
  if (!/\b(this|that|it|picture|image|photo|pic|drawing|attached)\b/.test(p.split(/\bicon\b/)[0])) return false;
  return /^(please\s+)?((can|could) you\s+)?(please\s+)?(use|set|make|put|take)\s+(this|that|it|the|my|our)?\s*(attached\s+)?(picture|image|photo|pic|drawing|one|this|that|it)?\s*(as|for|to be|be)?\s*(the|my|our|its|this)?\s*(game'?s?\s+|app\s+)?icon(\s+(for|of)\s+(this|the|my)\s+game)?(\s+please)?$/.test(p);
}

/** Reads a picture's size in the browser; null when it can't be decoded here (the API then says what it thinks). */
async function sideOf(file: File): Promise<{ width: number; height: number } | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

/** The sentence that says why this file can't be the icon, or null when it may go to the API. */
export async function iconFileProblem(file: File): Promise<string | null> {
  const typed = (ICON_TYPES as readonly string[]).includes(file.type) || (!file.type && /\.(png|jpe?g|webp)$/i.test(file.name));
  if (!typed) return t.wrongType;
  if (file.size > ICON_MAX_BYTES) return t.tooBig;
  const side = await sideOf(file);
  if (side && (side.width < ICON_MIN_SIDE || side.height < ICON_MIN_SIDE)) return t.tooSmall;
  return null;
}
