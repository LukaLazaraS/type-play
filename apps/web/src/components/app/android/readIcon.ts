import { android } from "@/content/android";

/** The API's own rules for an uploaded app icon (PATCH /projects/:id/android `iconPng`): a square PNG, 512×512 or more,
 * under 1 MB. Checked here first so a refused file is said at once. */
const MAX_BYTES = 1_048_576;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Reads the file once: a square PNG of 512 or more under 1 MB, given back as base64 with a preview address (revoke it
 * when done), or the sentence that says why not. The Android page's identity form and the Play wizard's pictures step. */
export async function readIcon(file: File): Promise<{ base64: string; preview: string } | string> {
  const t = android.identity.icon;
  if (file.size > MAX_BYTES) return t.tooBig;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 24 || PNG_MAGIC.some((b, i) => bytes[i] !== b)) return t.notPng;
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const w = view.getUint32(16);
  const h = view.getUint32(20);
  if (w !== h || w < 512) return t.notSquare;
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { base64: btoa(binary), preview: URL.createObjectURL(file) };
}
