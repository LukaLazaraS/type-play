// Where signed Android builds live (docs/android-export-design.md §8, §15): ANDROID_STORE=folder
// keeps them in data/android/<projectId>/<buildId>.<ext> and the API streams them (the download
// route and the 10-minute phone link); ANDROID_STORE=r2 puts them in the private typeplay-exports
// bucket (the phone link is still the short /android/dl/<token>, which redirects to a presigned GET
// made at that moment; a 30-day lifecycle rule on the bucket is the backstop for the hourly sweep:
// deploy.mjs api-setup). Files expire 30 days after a build is done either way.
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Readable } from "node:stream";
import { Readable as NodeReadable } from "node:stream";
import { config } from "../env.js";
import { r2Delete, r2Get, r2PresignGet, r2Put } from "../games/r2.js";

export interface Stored {
  /** "data/android/<projectId>/<buildId>.<ext>" (folder) or "android/<projectId>/<buildId>.<ext>" (R2). */
  path: string;
  bytes: number;
  sha256: string;
}

const PROJECT_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const BUILD_ID = /^[a-z0-9][a-z0-9-]{0,80}$/;
export const MIME: Record<"apk" | "aab", string> = { apk: "application/vnd.android.package-archive", aab: "application/octet-stream" };

/** The folder store's root: data/android (next to data/projects). */
export const androidDataDir = () => join(config.dataDir, "android");

/**
 * ANDROID_FAKE=1 with ANDROID_STORE=r2 (dev and the e2e; ANDROID_FAKE is refused in production): the bucket is a
 * folder, data/android/_r2/<bucket>/<key>, so the R2 paths run without touching R2: the stored key, the redirect
 * behind the phone link and its presigned URL, which is computed here and never fetched.
 */
const fakeBucket = () => config.android.fake && config.android.store === "r2";

/** A fake bucket's file for an R2 key ("android/<projectId>/<buildId>.<ext>"), refusing anything else. */
function fakeObject(key: string): string {
  const m = /^android\/([a-z0-9_-]+)\/([a-z0-9-]+)\.(apk|aab)$/.exec(key);
  if (!m) throw new Error(`not an R2 build key: ${key}`);
  return join(androidDataDir(), "_r2", config.android.r2Bucket, "android", m[1], `${m[2]}.${m[3]}`);
}

/** One R2 object removed (a missing one is fine), in the real bucket or the fake one. */
async function deleteObject(key: string): Promise<void> {
  if (fakeBucket()) return rmSync(fakeObject(key), { force: true });
  return r2Delete(key, config.android.r2Bucket);
}

function check(projectId: string, buildId: string, ext: string) {
  if (!PROJECT_ID.test(projectId) || !BUILD_ID.test(buildId) || (ext !== "apk" && ext !== "aab")) throw new Error(`bad build path ${projectId}/${buildId}.${ext}`);
}

/** A stored path back to its folder file, refusing anything outside data/android. */
function localFile(path: string): string {
  const m = /^data\/android\/([a-z0-9_-]+)\/([a-z0-9-]+)\.(apk|aab)$/.exec(path);
  if (!m) throw new Error(`not a folder-store path: ${path}`);
  const file = resolve(androidDataDir(), m[1], `${m[2]}.${m[3]}`);
  if (!file.startsWith(resolve(androidDataDir()))) throw new Error(`path escapes the store: ${path}`);
  return file;
}

export async function putBuild(projectId: string, buildId: string, ext: "apk" | "aab", data: Buffer): Promise<Stored> {
  check(projectId, buildId, ext);
  const sha256 = createHash("sha256").update(data).digest("hex");
  if (config.android.store === "r2") {
    const key = `android/${projectId}/${buildId}.${ext}`;
    if (fakeBucket()) {
      const file = fakeObject(key);
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, data, { mode: 0o600 });
    } else await r2Put(key, data, MIME[ext], "private, no-store", config.android.r2Bucket);
    return { path: key, bytes: data.length, sha256 };
  }
  const dir = join(androidDataDir(), projectId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, `${buildId}.${ext}`), data, { mode: 0o600 });
  return { path: `data/android/${projectId}/${buildId}.${ext}`, bytes: data.length, sha256 };
}

/** The file to stream to a browser, or null when it is gone. */
export async function openBuild(path: string): Promise<{ stream: Readable; bytes: number } | null> {
  if (path.startsWith("android/")) {
    if (fakeBucket()) {
      const file = fakeObject(path);
      return existsSync(file) ? { stream: createReadStream(file), bytes: statSync(file).size } : null;
    }
    const res = await r2Get(path, config.android.r2Bucket);
    if (!res?.body) return null;
    return { stream: NodeReadable.fromWeb(res.body as import("node:stream/web").ReadableStream), bytes: Number(res.headers.get("content-length") ?? 0) };
  }
  const file = localFile(path);
  if (!existsSync(file)) return null;
  return { stream: createReadStream(file), bytes: statSync(file).size };
}

export async function deleteBuild(path: string): Promise<void> {
  if (path.startsWith("android/")) return deleteObject(path);
  rmSync(localFile(path), { force: true });
}

/**
 * A link straight to the object, made now (R2 only; null for a folder-store file, which the API streams): the
 * phone link's redirect points at it, for `expiresSec` seconds (links.ts `presignSeconds`).
 */
export function presignBuild(path: string, filename: string, expiresSec: number): string | null {
  if (!path.startsWith("android/")) return null;
  return r2PresignGet(path, { bucket: config.android.r2Bucket, expiresSec, filename });
}

/** A deleted game's files (the rows know the R2 keys; the folder goes as a whole). */
export async function removeProjectBuilds(projectId: string, paths: string[]): Promise<void> {
  for (const p of paths) if (p.startsWith("android/")) await deleteObject(p).catch(() => {});
  if (PROJECT_ID.test(projectId)) {
    rmSync(join(androidDataDir(), projectId), { recursive: true, force: true });
    if (fakeBucket()) rmSync(join(androidDataDir(), "_r2", config.android.r2Bucket, "android", projectId), { recursive: true, force: true });
  }
}

// ---- The Play wizard's store pictures (2026-11-22): the same store and the same privacy as the builds --------------
// ANDROID_STORE=folder: data/play/<projectId>/<setId>/<name> (0700 folders, 0600 files, served only by the API to the
// owner); r2: the private typeplay-exports bucket under play/<projectId>/<setId>/<name> (never public, read back by the
// API; the bucket's 30-day lifecycle rule covers android/ only, deploy.mjs). Kept until the next set replaces them or
// the game is deleted.

const SET_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
const PLAY_NAME = /^(icon\.png|feature\.(jpg|png)|shot-[1-8]\.png)$/;
const PLAY_MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg" };
/** The folder store's root for the pictures: data/play (next to data/android). */
export const playDataDir = () => join(config.dataDir, "play");
export const playMime = (name: string) => PLAY_MIME[name.split(".").pop() ?? ""] ?? "application/octet-stream";

function playParts(path: string, prefix: "data/play/" | "play/"): { projectId: string; setId: string; name: string } {
  if (!path.startsWith(prefix)) throw new Error(`not a ${prefix} path: ${path}`);
  const [projectId, setId, name, ...rest] = path.slice(prefix.length).split("/");
  if (rest.length || !PROJECT_ID.test(projectId ?? "") || !SET_ID.test(setId ?? "") || !PLAY_NAME.test(name ?? "")) throw new Error(`bad picture path ${path}`);
  return { projectId, setId, name };
}
const fakePlayObject = (key: string) => {
  const p = playParts(key, "play/");
  return join(androidDataDir(), "_r2", config.android.r2Bucket, "play", p.projectId, p.setId, p.name);
};
function localPlayFile(path: string): string {
  const p = playParts(path, "data/play/");
  const file = resolve(playDataDir(), p.projectId, p.setId, p.name);
  if (!file.startsWith(resolve(playDataDir()))) throw new Error(`path escapes the store: ${path}`);
  return file;
}

/** Stores one picture of a set; its path for the row. */
export async function putPlayFile(projectId: string, setId: string, name: string, data: Buffer): Promise<Stored> {
  if (!PROJECT_ID.test(projectId) || !SET_ID.test(setId) || !PLAY_NAME.test(name)) throw new Error(`bad picture path ${projectId}/${setId}/${name}`);
  const sha256 = createHash("sha256").update(data).digest("hex");
  if (config.android.store === "r2") {
    const key = `play/${projectId}/${setId}/${name}`;
    if (fakeBucket()) {
      const file = fakePlayObject(key);
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, data, { mode: 0o600 });
    } else await r2Put(key, data, playMime(name), "private, no-store", config.android.r2Bucket);
    return { path: key, bytes: data.length, sha256 };
  }
  const dir = join(playDataDir(), projectId, setId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, name), data, { mode: 0o600 });
  return { path: `data/play/${projectId}/${setId}/${name}`, bytes: data.length, sha256 };
}

/** One stored picture's bytes (at most 8 MB each), or null when it is gone. */
export async function readPlayFile(path: string): Promise<Buffer | null> {
  if (path.startsWith("play/")) {
    if (fakeBucket()) {
      const file = fakePlayObject(path);
      return existsSync(file) ? readFileSync(file) : null;
    }
    const res = await r2Get(path, config.android.r2Bucket);
    return res?.ok && res.body ? Buffer.from(await res.arrayBuffer()) : null;
  }
  const file = localPlayFile(path);
  return existsSync(file) ? readFileSync(file) : null;
}

/** A replaced set's pictures (a missing one is fine); the set's folder goes once empty. */
export async function deletePlayFiles(paths: string[]): Promise<void> {
  const folders = new Set<string>();
  for (const p of paths) {
    if (p.startsWith("play/")) {
      if (fakeBucket()) {
        const file = fakePlayObject(p);
        rmSync(file, { force: true });
        folders.add(dirname(file));
      } else await r2Delete(p, config.android.r2Bucket).catch(() => {});
    } else {
      const file = localPlayFile(p);
      rmSync(file, { force: true });
      folders.add(dirname(file));
    }
  }
  for (const d of folders) {
    try {
      rmdirSync(d);
    } catch {
      // not empty, or gone
    }
  }
}

/** A deleted game's pictures: the R2 keys the row knew, and its folders. */
export async function removeProjectPlay(projectId: string, paths: string[]): Promise<void> {
  for (const p of paths) if (p.startsWith("play/") && !fakeBucket()) await r2Delete(p, config.android.r2Bucket).catch(() => {});
  if (PROJECT_ID.test(projectId)) {
    rmSync(join(playDataDir(), projectId), { recursive: true, force: true });
    rmSync(join(androidDataDir(), "_r2", config.android.r2Bucket, "play", projectId), { recursive: true, force: true });
  }
}
