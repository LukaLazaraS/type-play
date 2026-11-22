// The Play wizard's picture work with sharp (decision 4): the store icon cut from the launcher icon's own picture, what a
// captured file really is (format, size, alpha), the feature graphic's tone, and the fake capture's pictures
// (ANDROID_FAKE=1). sharp is loaded at the first picture (attachments/images.ts `library`).
import { createHash } from "node:crypto";
import { library } from "../attachments/images.js";
import { ICON_MAX_BYTES, ICON_SIZE, type PictureFacts } from "./logic.js";

/** Pictures bigger than this many pixels are refused before decoding (a 1 MB PNG can claim a huge canvas). */
const MAX_PIXELS = 40_000_000;

/** The edge colour of an RGBA picture: the mean of its outer rows and columns, opaque (runner/android-icons.gd `_edge_colour`). */
function edgeColour(raw: Buffer, w: number, h: number): { r: number; g: number; b: number } {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const step = Math.max(1, Math.floor(w / 64));
  const at = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    r += raw[i];
    g += raw[i + 1];
    b += raw[i + 2];
    n++;
  };
  for (let x = 0; x < w; x += step) for (const y of [0, h - 1]) at(x, y);
  for (let y = 0; y < h; y += step) for (const x of [0, w - 1]) at(x, y);
  return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) };
}

/** An RGBA picture as a 32-bit PNG (colour type 6, 8 bits a channel), smallest first. */
async function rgbaPng(raw: Buffer, w: number, h: number): Promise<Buffer> {
  const sharp = await library();
  return sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
}

/**
 * The store icon (R14: 512×512, 32-bit PNG with alpha, at most 1024 KB) from the launcher icon's own picture, cut the way
 * runner/android-icons.gd cuts the launcher icon: the centre square, Lanczos to the size, laid on the colour of its own
 * edge (a launcher icon is opaque), written with its alpha channel. A picture whose PNG would pass 1024 KB (photo noise) is
 * brought to 256 colours first and written as 32-bit again. Throws when the bytes aren't a picture.
 */
export async function makeStoreIcon(source: Buffer): Promise<Buffer> {
  const sharp = await library();
  const meta = await sharp(source, { limitInputPixels: MAX_PIXELS }).metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (!w || !h) throw new Error("not a picture");
  const side = Math.min(w, h);
  const crop = { left: Math.floor((w - side) / 2), top: Math.floor((h - side) / 2), width: side, height: side };
  const { data } = await sharp(source, { limitInputPixels: MAX_PIXELS })
    .extract(crop)
    .ensureAlpha()
    .resize(ICON_SIZE, ICON_SIZE, { kernel: "lanczos3", fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ground = edgeColour(data, ICON_SIZE, ICON_SIZE);
  const flat = await sharp({ create: { width: ICON_SIZE, height: ICON_SIZE, channels: 4, background: { ...ground, alpha: 1 } } })
    .composite([{ input: data, raw: { width: ICON_SIZE, height: ICON_SIZE, channels: 4 } }])
    .raw()
    .toBuffer();
  let png = await rgbaPng(flat, ICON_SIZE, ICON_SIZE);
  for (const colours of [256, 64]) {
    if (png.length <= ICON_MAX_BYTES) break;
    const fewer = await sharp(await sharp(flat, { raw: { width: ICON_SIZE, height: ICON_SIZE, channels: 4 } }).png({ palette: true, colours, dither: 0.5 }).toBuffer())
      .ensureAlpha()
      .raw()
      .toBuffer();
    png = await rgbaPng(fewer, ICON_SIZE, ICON_SIZE);
  }
  return png;
}

/** The store icon made from one source picture, kept by the source's hash (the same picture is cut once). */
const iconCache = new Map<string, Buffer>();
const ICON_CACHE_MAX = 64;
export async function storeIconFor(source: Buffer): Promise<Buffer> {
  const hash = createHash("sha256").update(source).digest("hex");
  const hit = iconCache.get(hash);
  if (hit) {
    iconCache.delete(hash);
    iconCache.set(hash, hit);
    return hit;
  }
  const png = await makeStoreIcon(source);
  iconCache.set(hash, png);
  while (iconCache.size > ICON_CACHE_MAX) iconCache.delete(iconCache.keys().next().value!);
  return png;
}

/** What a file's own bytes say it is: decoded by sharp, never trusted from a name. Throws when it isn't a picture. */
export async function pictureFacts(data: Buffer): Promise<PictureFacts> {
  const sharp = await library();
  const m = await sharp(data, { limitInputPixels: MAX_PIXELS }).metadata();
  if (!m.width || !m.height || !m.format) throw new Error("not a picture");
  // A PNG's alpha is its colour type (4 or 6) or a tRNS chunk; sharp reports both as hasAlpha.
  return { format: m.format, width: m.width, height: m.height, alpha: !!m.hasAlpha, bytes: data.length };
}

/** A picture's mean lightness and colourfulness, 0-255 each (R15: the feature graphic should be vibrant, not white, black or grey). */
export async function pictureTone(data: Buffer): Promise<{ luma: number; chroma: number }> {
  const sharp = await library();
  const { data: raw } = await sharp(data, { limitInputPixels: MAX_PIXELS }).removeAlpha().resize(64, 32, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  let luma = 0;
  let chroma = 0;
  const n = raw.length / 3;
  for (let i = 0; i < raw.length; i += 3) {
    const [r, g, b] = [raw[i], raw[i + 1], raw[i + 2]];
    luma += 0.299 * r + 0.587 * g + 0.114 * b;
    chroma += Math.max(r, g, b) - Math.min(r, g, b);
  }
  return { luma: Math.round(luma / n), chroma: Math.round(chroma / n) };
}

/** ANDROID_FAKE=1: a picture of an exact size with a colour band, opaque (PNG with no alpha, or JPEG). */
export async function fakePicture(width: number, height: number, format: "png" | "jpeg", hue: number): Promise<Buffer> {
  const sharp = await library();
  const c = (k: number) => Math.round(127 + 100 * Math.sin(hue + k));
  const band = await sharp({ create: { width, height: Math.max(1, Math.floor(height / 5)), channels: 3, background: { r: 250, g: 220, b: 60 } } }).png().toBuffer();
  const laid = await sharp({ create: { width, height, channels: 3, background: { r: c(0), g: c(2), b: c(4) } } })
    .composite([{ input: band, top: Math.floor(height / 2), left: 0 }])
    .png()
    .toBuffer();
  // A composite comes out with an alpha channel: taken off again, as the capture's pictures have none.
  const img = sharp(laid).removeAlpha();
  return format === "png" ? img.png().toBuffer() : img.jpeg({ quality: 88 }).toBuffer();
}
