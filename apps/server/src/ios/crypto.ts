// iOS secrets at rest (docs/ios-export-design.md §11): the Android scheme (android/crypto.ts: AES-256-GCM, one key id
// byte in front, the current master key and any previous one tried by GCM's tag) with a JSON payload and a string AAD
// that binds each blob to its row: "ios:asc:<userId>", "ios:codemagic:<userId>", "ios:cert:<userId>:<teamId>". A blob
// copied onto another user, kind or team does not open. The master is IOS_KEY_MASTER (+ IOS_KEY_MASTER_PREV during a
// rotation), never Android's.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { MasterKeys } from "../android/crypto.js";
import { parseMasterKey } from "../android/crypto.js";
import { config } from "../env.js";

const NONCE = 12;
const TAG = 16;

export const aadAsc = (userId: string) => `ios:asc:${userId}`;
export const aadCodemagic = (userId: string) => `ios:codemagic:${userId}`;
export const aadCert = (userId: string, teamId: string) => `ios:cert:${userId}:${teamId}`;

/** The iOS master keys from the config, or null when the feature has none (off). */
export function iosMasterKeys(): MasterKeys | null {
  const current = parseMasterKey(config.ios.masterKey);
  if (!current) return null;
  const prev = parseMasterKey(config.ios.masterKeyPrev);
  return { current: { id: 1, key: current }, previous: prev ? [{ id: 0, key: prev }] : [] };
}

export function sealJson(keys: MasterKeys, aad: string, value: unknown): Uint8Array<ArrayBuffer> {
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv("aes-256-gcm", keys.current.key, nonce);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const body = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(value), "utf8")), cipher.final()]);
  return new Uint8Array(Buffer.concat([Buffer.from([keys.current.id]), nonce, cipher.getAuthTag(), body]));
}

/** Throws on a wrong key, a wrong AAD (another user, kind or team) or a flipped byte. `current`: the current key opened it. */
export function openJson<T>(keys: MasterKeys, aad: string, blob: Buffer): { value: T; current: boolean } {
  if (blob.length < 1 + NONCE + TAG + 1) throw new Error("secret blob too short");
  const all = [keys.current, ...keys.previous];
  const tried = [...all.filter((k) => k.id === blob[0]), ...all.filter((k) => k.id !== blob[0])];
  for (const k of tried) {
    try {
      const d = createDecipheriv("aes-256-gcm", k.key, blob.subarray(1, 1 + NONCE));
      d.setAAD(Buffer.from(aad, "utf8"));
      d.setAuthTag(blob.subarray(1 + NONCE, 1 + NONCE + TAG));
      const plain = Buffer.concat([d.update(blob.subarray(1 + NONCE + TAG)), d.final()]);
      return { value: JSON.parse(plain.toString("utf8")) as T, current: k === keys.current };
    } catch {
      // not this key: the next one
    }
  }
  throw new Error(`no iOS master key on this server opens the secret (key id ${blob[0]}, ${all.length} key(s) tried)`);
}

/** A short fingerprint of secrets (what was last written to a Codemagic group), never the secrets themselves. */
export const secretsHash = (...parts: string[]) => createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 32);

/**
 * Masks secrets in any text that may reach a log, a row or an answer: each given value (key id, issuer id, token, PEM
 * body: each of its lines whole, then any 40 characters of it), every PEM block, and any line that starts a PEM. Values
 * shorter than 4 characters are left (they would mask ordinary words).
 */
export function maskSecrets(text: string, values: (string | null | undefined)[] = []): string {
  let out = text.replace(/-----BEGIN [A-Z ]+-----[\s\S]*?(-----END [A-Z ]+-----|$)/g, "[hidden]");
  for (const v of values) {
    if (!v || v.length < 4) continue;
    out = out.split(v).join("[hidden]");
    for (const line of v.split(/\r?\n/).map((l) => l.trim())) if (line.length >= 16 && !line.startsWith("-----")) out = out.split(line).join("[hidden]");
    const body = v.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
    if (body.length >= 40) for (let i = 0; i + 40 <= body.length; i += 20) out = out.split(body.slice(i, i + 40)).join("[hidden]");
  }
  return out;
}
