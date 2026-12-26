// Puts a finished build where the games origin serves it: builds/<buildId>/{index.pck, game.json,
// poster.png}. Builds are immutable (a new version is a new id). GAMES_PUBLISH picks where:
//   folder (dev): apps/games/builds, served by the dev games origin on :3001
//   r2 (live):    the typeplay-games bucket behind https://typeplay.dev, same cache rules as
//                 apps/games/scripts/publish.mjs (packs immutable, game.json no-cache)
// The poster is the check's picture of the start screen (export/screenshot-start.png): the share
// page's link preview and the frame's picture before Play. game.json's `badge` turns on the Free
// plan's "Made with TypePlay" mark in apps/games/play.html.
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Orientation } from "@typeplay/shared";
import { config } from "../env.js";
import { readGameFile, readWebPack } from "./files.js";
import { folderIcon, OWNER_ICON_PATH } from "./icon.js";
import { r2Delete, r2Get, r2Put } from "./r2.js";

export interface BuildToPublish {
  buildId: string;
  /** The game folder; its export/web/index.pck is published. */
  dir: string;
  name: string;
  orientation: Orientation;
  /** The "Made with TypePlay" mark (play.html): the owner is on the Free plan as this is published. It stays with
   * the build (builds are immutable: a restore plays the old build, mark and all); the next version follows the plan then. */
  badge: boolean;
  /** Publish export/screenshot-start.png as poster.png (off when that picture is from a step that was rolled back). */
  poster?: boolean;
  /** Take the check's pictures from this folder instead of `dir` (a first build's core, runs/early.ts, when the folder's own
   * are of a step that was rolled back). */
  pictures?: string;
  /** A poster to publish instead of the folder's picture (a tune, the Tune panel: the version before's own, as the folder's
   * may be of another version after a restore); null: none. */
  posterPng?: Buffer | null;
}

const BUILD_ID = /^[a-z0-9][a-z0-9-]{0,80}$/;
/** Browsers keep a build for a year (a new version is a new id); Cloudflare's edge for a day, so a
 * deleted game's poster (a .png, which the edge caches by default) is gone from every PoP by then. */
const IMMUTABLE = "public, max-age=31536000, s-maxage=86400, immutable";
const BUILD_FILES = ["index.pck", "game.json", "poster.png", "icon.png", "play.png"];
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const isPng = (png: Buffer) => png.length > PNG.length && png.subarray(0, PNG.length).equals(PNG);

/** The start-screen picture, if the check made one and it really is a PNG (the agent writes that folder). */
function posterOf(dir: string): Buffer | null {
  try {
    const png = readGameFile(dir, "export/screenshot-start.png", 8 << 20);
    return isPng(png) ? png : null;
  } catch {
    return null;
  }
}

/**
 * The gallery card's picture of play: the build's card picture (export/screenshot-card.png, packages/agent/tools/card-shot.mjs:
 * the check's best play picture cut to the card's 3:4), else the check's picture 3 s into play, if it really is a PNG.
 */
function shotOf(dir: string): Buffer | null {
  for (const f of ["export/screenshot-card.png", "export/screenshot-play.png"]) {
    try {
      const png = readGameFile(dir, f, 8 << 20);
      if (isPng(png)) return png;
    } catch {
      // the next one
    }
  }
  return null;
}

/** A published build's poster.png (the games origin's folder, or the bucket); null when it has none. */
export async function publishedPoster(buildId: string): Promise<Buffer | null> {
  if (!BUILD_ID.test(buildId)) return null;
  try {
    if (config.gamesPublish === "r2") {
      const res = await r2Get(`builds/${buildId}/poster.png`);
      return res ? Buffer.from(await res.arrayBuffer()) : null;
    }
    return readFileSync(join(config.gamesBuildsDir, buildId, "poster.png"));
  } catch {
    return null;
  }
}

/** A published build's icon.png (the games origin's folder, or the bucket: the showcase games' icons are only there);
 * null when it has none. */
export async function publishedIcon(buildId: string): Promise<Buffer | null> {
  if (!BUILD_ID.test(buildId)) return null;
  try {
    if (config.gamesPublish === "r2") {
      const res = await r2Get(`builds/${buildId}/icon.png`);
      return res ? Buffer.from(await res.arrayBuffer()) : null;
    }
    return readFileSync(join(config.gamesBuildsDir, buildId, "icon.png"));
  } catch {
    return null;
  }
}

/** Publishes the build; says whether a poster went with it. */
export async function publishBuild(b: BuildToPublish): Promise<{ poster: boolean; icon: boolean; shot: boolean }> {
  if (!BUILD_ID.test(b.buildId)) throw new Error(`bad build id: ${b.buildId}`);
  const pack = readWebPack(b.dir);
  const given = b.posterPng && b.posterPng.length <= 8 << 20 && isPng(b.posterPng) ? b.posterPng : null;
  const poster = b.posterPng !== undefined ? given : b.poster === false ? null : posterOf(b.pictures ?? b.dir);
  // The game's icon (meta/ICON.png, committed with this build; "The game's icon"): a 1024x1024 PNG or nothing.
  const icon = folderIcon(b.dir);
  // The check's picture of play (export/screenshot-play.png), the gallery card's picture in the icons look; never after a
  // rolled-back step or for a tune (its pictures may be of another version), as the poster.
  const shot = b.posterPng !== undefined || b.poster === false ? null : shotOf(b.pictures ?? b.dir);
  const meta = {
    name: b.name,
    engine: config.godotVersion,
    pack: "index.pck",
    orientation: b.orientation,
    badge: b.badge,
    source: "user",
    built: new Date().toISOString().slice(0, 10),
  };
  const json = Buffer.from(JSON.stringify(meta, null, 2) + "\n");
  // game.json last: the loader never sees a game without its pack.
  if (config.gamesPublish === "r2") {
    await r2Put(`builds/${b.buildId}/index.pck`, pack, "application/octet-stream", IMMUTABLE);
    if (poster) await r2Put(`builds/${b.buildId}/poster.png`, poster, "image/png", IMMUTABLE);
    if (icon) await r2Put(`builds/${b.buildId}/icon.png`, icon, "image/png", IMMUTABLE);
    if (shot) await r2Put(`builds/${b.buildId}/play.png`, shot, "image/png", IMMUTABLE);
    await r2Put(`builds/${b.buildId}/game.json`, json, "application/json", "no-cache");
    return { poster: !!poster, icon: !!icon, shot: !!shot };
  }
  const dir = join(config.gamesBuildsDir, b.buildId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.pck"), pack);
  if (poster) writeFileSync(join(dir, "poster.png"), poster);
  if (icon) writeFileSync(join(dir, "icon.png"), icon);
  if (shot) writeFileSync(join(dir, "play.png"), shot);
  writeFileSync(join(dir, "game.json"), json);
  return { poster: !!poster, icon: !!icon, shot: !!shot };
}

/** Adds the game's icon to a build that is out already (a first build's core: the icon is made after it); false: none. */
export async function publishIcon(buildId: string, dir: string): Promise<boolean> {
  if (!BUILD_ID.test(buildId)) throw new Error(`bad build id: ${buildId}`);
  const icon = folderIcon(dir);
  if (!icon) return false;
  if (config.gamesPublish === "r2") await r2Put(`builds/${buildId}/icon.png`, icon, "image/png", IMMUTABLE);
  else writeFileSync(join(config.gamesBuildsDir, buildId, "icon.png"), icon);
  return true;
}

/**
 * After a publish: the Godot web engine the check or export wrote next to the pack (index.wasm,
 * index.js and the rest, ~36 MB of the same bytes in every game folder, git-ignored so a reset never
 * removes them) goes; the pack and the check's pictures stay. The next check or export writes the
 * engine again. Only regular files in a real export/web folder are touched (the agent writes it).
 */
export function trimExport(dir: string): void {
  const web = join(dir, "export/web");
  try {
    if (!lstatSync(web).isDirectory()) return;
  } catch {
    return;
  }
  for (const name of readdirSync(web)) {
    if (name === "index.pck") continue;
    const p = join(web, name);
    try {
      if (lstatSync(p).isFile()) unlinkSync(p);
    } catch {
      // gone already, or not a plain file: leave it
    }
  }
}

/** Takes a deleted game's build off the games origin (its links stop working). */
export async function unpublishBuild(buildId: string): Promise<void> {
  if (!BUILD_ID.test(buildId)) throw new Error(`bad build id: ${buildId}`);
  if (config.gamesPublish === "r2") {
    // game.json first: the loader then says "not found" instead of loading half a game.
    for (const f of ["game.json", "index.pck", "poster.png", "icon.png", "play.png"]) await r2Delete(`builds/${buildId}/${f}`);
    return;
  }
  for (const f of BUILD_FILES) rmSync(join(config.gamesBuildsDir, buildId, f), { force: true });
  rmSync(join(config.gamesBuildsDir, buildId), { recursive: true, force: true });
}

/** Publishes an owner's icon (a 1024x1024 PNG, cleanOwnerIcon) as builds/icons/<projectId>-<hash>.png: immutable, a new
 * name for every new picture, so the edge never shows an old one. Returns its path on the games origin. */
export async function publishOwnerIcon(projectId: string, png: Buffer): Promise<string> {
  const { createHash } = await import("node:crypto");
  const path = `builds/icons/${projectId}-${createHash("sha256").update(png).digest("hex").slice(0, 12)}.png`;
  if (!OWNER_ICON_PATH.test(path)) throw new Error(`bad icon path: ${path}`);
  if (config.gamesPublish === "r2") await r2Put(path, png, "image/png", IMMUTABLE);
  else {
    mkdirSync(join(config.gamesBuildsDir, "icons"), { recursive: true });
    writeFileSync(join(config.gamesBuildsDir, path.slice("builds/".length)), png);
  }
  return path;
}

/** Takes an owner's icon off the games origin (replaced, back to the build's, or the game deleted). */
export async function unpublishOwnerIcon(path: string | null | undefined): Promise<void> {
  if (!path || !OWNER_ICON_PATH.test(path)) return;
  if (config.gamesPublish === "r2") await r2Delete(path);
  else rmSync(join(config.gamesBuildsDir, path.slice("builds/".length)), { force: true });
}
