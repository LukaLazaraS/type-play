// The game's icon (2026-12-04; packages/agent/tools/icon.mjs, apps/server/README.md "The game's icon"): one square app
// icon per game. The build's own is meta/ICON.png in the game folder (rendered from the game's icon scene, committed with
// the build) and is published with the build as builds/<buildId>/icon.png; the owner's own (an upload) is published as
// builds/icons/<projectId>-<hash>.png and wins. One path, on the games origin, feeds the home tile, the gallery card, the
// share page, the Android launcher icon and the Play store icon.
import sharp, { type Metadata } from "sharp";
import { badRequest } from "../common/api-error.js";
import { readGameFile } from "./files.js";

/** The build's icon in the game folder (run.mjs writes it; meta/ has a .gdignore so Godot never imports it). */
export const ICON_FILE = "meta/ICON.png";
export const ICON_SIZE = 1024;
/** Largest icon kept from a folder (a code-drawn 1024 picture is ~0.02-0.8 MB). */
export const ICON_MAX_BYTES = 2 << 20;
/** Largest picture an owner may upload (before it is made 1024x1024). */
export const UPLOAD_MAX_BYTES = 8 << 20;
/** The owner's icon as kept: at most 1 MB, so the Android and Play icons can use it (AndroidService.iconFor). */
export const OWNER_ICON_MAX_BYTES = 1 << 20;
/** An owner icon's path on the games origin. */
export const OWNER_ICON_PATH = /^builds\/icons\/[a-z0-9]{4,40}-[0-9a-f]{12}\.png$/;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Width and height from a PNG's header, or null. */
export function pngSize(png: Buffer): { width: number; height: number } | null {
  if (png.length < 24 || !png.subarray(0, 8).equals(PNG) || png.toString("latin1", 12, 16) !== "IHDR") return null;
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** An icon is a 1024x1024 PNG of at most 2 MB. */
export function isIconPng(png: Buffer | null | undefined): png is Buffer {
  if (!png || png.length > ICON_MAX_BYTES) return false;
  const s = pngSize(png);
  return !!s && s.width === ICON_SIZE && s.height === ICON_SIZE;
}

/** The folder's meta/ICON.png when it is a plain file holding a real icon (the game agent writes in the folder), else null. */
export function folderIcon(dir: string): Buffer | null {
  try {
    const png = readGameFile(dir, ICON_FILE, ICON_MAX_BYTES);
    return isIconPng(png) ? png : null;
  } catch {
    return null;
  }
}

/** The icon a game shows, as a path on the games origin: the owner's own, else the playing build's; null: none (the site
 * falls back to its picture as before). */
export const iconPath = (ownerIcon: string | null | undefined, v: { buildId: string; icon: boolean } | null | undefined): string | null =>
  ownerIcon ?? (v?.icon ? `builds/${v.buildId}/icon.png` : null);

/**
 * The owner's upload (PUT /projects/:id/icon: the picture's bytes as they are, or JSON { png } in base64, a data: URL
 * allowed, which the 1.5 MB JSON limit keeps to small pictures): a PNG, JPEG or WebP of at least 256 px
 * and at most 8 MB, made a 1024x1024 PNG: turned upright, the square with the most going on kept (sharp's attention crop),
 * every metadata block dropped (sharp writes none unless asked). Throws 400 with a sentence for the Share menu.
 */
export async function cleanOwnerIcon(raw: unknown): Promise<Buffer> {
  let buf: Buffer;
  if (Buffer.isBuffer(raw) && raw.length) {
    if (raw.length > UPLOAD_MAX_BYTES) throw badRequest("That picture is too big: 8 MB at most.");
    buf = raw;
  } else {
    if (typeof raw !== "string" || !raw) throw badRequest("Send the picture as a PNG, JPEG or WebP.");
    const b64 = raw.replace(/^data:image\/[a-z+.-]+;base64,/i, "");
    if (b64.length > Math.ceil(UPLOAD_MAX_BYTES / 3) * 4 + 4) throw badRequest("That picture is too big: 8 MB at most.");
    buf = Buffer.from(b64, "base64");
  }
  let meta: Metadata;
  try {
    meta = await sharp(buf, { limitInputPixels: 64_000_000 }).metadata();
  } catch {
    throw badRequest("That isn't a picture we can read: use a PNG, JPEG or WebP.");
  }
  if (!["png", "jpeg", "webp"].includes(meta.format ?? "")) throw badRequest("Use a PNG, JPEG or WebP picture.");
  if ((meta.width ?? 0) < 256 || (meta.height ?? 0) < 256) throw badRequest("That picture is too small: at least 256 × 256 pixels.");
  try {
    const square = sharp(buf, { limitInputPixels: 64_000_000 })
      .rotate()
      .resize(ICON_SIZE, ICON_SIZE, { fit: "cover", position: sharp.strategy.attention });
    const full = await square.clone().png({ compressionLevel: 9 }).toBuffer();
    if (full.length <= OWNER_ICON_MAX_BYTES) return full;
    // A photo's 1024 PNG is often over 1 MB (two of three test photos: 1.27 and 1.45 MB), which the Android and Play icons
    // skip (AndroidService.iconFor takes a game icon of at most 1 MB) and every gallery card would load: 256 colours,
    // dithered, which a phone's icon sizes never show.
    for (const quality of [100, 80, 60]) {
      const small = await square.clone().png({ compressionLevel: 9, palette: true, quality, dither: 1, effort: 10 }).toBuffer();
      if (small.length <= OWNER_ICON_MAX_BYTES) return small;
    }
  } catch {
    throw badRequest("That isn't a picture we can read: use a PNG, JPEG or WebP.");
  }
  throw badRequest("That picture has too much fine detail to make an icon of: try a simpler one.");
}
