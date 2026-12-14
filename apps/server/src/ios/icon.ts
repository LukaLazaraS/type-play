// The App Store icon: 1024×1024, PNG, no alpha channel (Apple refuses an upload whose large icon has one, ITMS-90717).
// Cut from the same picture as the Android store icon (play/pictures.ts makeStoreIcon: centre square on its own edge
// colour), then flattened to RGB.
import { createHash } from "node:crypto";
import { library } from "../attachments/images.js";

export const IOS_ICON = 1024;
const MAX_PIXELS = 40_000_000;

async function make(source: Buffer): Promise<Buffer> {
  const sharp = await library();
  const meta = await sharp(source, { limitInputPixels: MAX_PIXELS }).metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (!w || !h) throw new Error("not a picture");
  const side = Math.min(w, h);
  const crop = { left: Math.floor((w - side) / 2), top: Math.floor((h - side) / 2), width: side, height: side };
  const square = await sharp(source, { limitInputPixels: MAX_PIXELS }).extract(crop).ensureAlpha().resize(IOS_ICON, IOS_ICON, { kernel: "lanczos3", fit: "fill" }).raw().toBuffer();
  // The ground is the mean colour of the outer ring, so a transparent corner becomes the icon's own edge colour.
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < IOS_ICON; i += 16) {
    for (const [x, y] of [[i, 0], [i, IOS_ICON - 1], [0, i], [IOS_ICON - 1, i]]) {
      const o = (y * IOS_ICON + x) * 4;
      r += square[o];
      g += square[o + 1];
      b += square[o + 2];
      n++;
    }
  }
  return sharp(square, { raw: { width: IOS_ICON, height: IOS_ICON, channels: 4 } })
    .flatten({ background: { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) } })
    .removeAlpha()
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();
}

/** A game with no picture yet: a plain 1024 RGB square in TypePlay's dark blue (Apple needs an icon to accept a build). */
export async function iosPlaceholderIcon(): Promise<Buffer> {
  const sharp = await library();
  return sharp({ create: { width: IOS_ICON, height: IOS_ICON, channels: 3, background: { r: 24, g: 32, b: 64 } } }).png().toBuffer();
}

const cache = new Map<string, Buffer>();
/** The 1024 RGB icon of one source picture, kept by the source's hash. Throws when the bytes aren't a picture. */
export async function iosIcon(source: Buffer): Promise<Buffer> {
  const hash = createHash("sha256").update(source).digest("hex");
  const hit = cache.get(hash);
  if (hit) return hit;
  const png = await make(source);
  cache.set(hash, png);
  while (cache.size > 32) cache.delete(cache.keys().next().value!);
  return png;
}
