// `admin gallery showcase` (src/admin.ts): our showcase games (showcase-list.ts: six, seventeen since 2026-12-26) in the public gallery, under a TypePlay account of
// their own. The one way they get there: on the live database after a deploy (docs/beta/runbook.md), and on this PC's
// development database by the local site's seed (scripts/local-site.mjs). Running it again adds what is missing and
// moves a game that is there to a newer build named below as its next version (2026-11-07: the faster builds of the
// 11-04 night): its plays, reports and a hide stay, and the version before stays restorable; and gives a game that is
// there its public line as written below when it differs (2026-11-20); otherwise nothing changes.
// The builds are the polished Opus ones the home page plays (apps/web/src/content/games.ts), in the home page's order;
// name and orientation come from each build's own game.json where the gallery loads it: the games folder here
// (GAMES_BUILDS_DIR), https://typeplay.dev for the live database. A build, pack or poster that isn't there stops it
// before anything is written (`node deploy/deploy.mjs games` publishes them).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Orientation } from "@typeplay/shared";
import type { LedgerService } from "../credits/ledger.service.js";
import { config, ENV_MODE } from "../env.js";
import type { PrismaClient } from "../generated/prisma/client.js";

import { SHOWCASE, SHOWCASE_OWNER } from "./showcase-list.js";

export { SHOWCASE, SHOWCASE_OWNER };

const LIVE_GAMES = "https://typeplay.dev";
/** The live database's games are loaded from typeplay.dev; every other database's from this PC's games folder. */
const fromLive = ENV_MODE === "live" || config.gamesPublish === "r2";

/** A published build's game.json, or a sentence saying what is missing. */
async function readBuild(build: string): Promise<{ name: string; orientation: Orientation } | string> {
  let json: string;
  if (fromLive) {
    const at = (file: string) => `${LIVE_GAMES}/builds/${build}/${file}`;
    const res = await fetch(at("game.json"), { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return `${at("game.json")} answers ${res.status}`;
    for (const file of ["index.pck", "poster.png"]) {
      const head = await fetch(at(file), { method: "HEAD", signal: AbortSignal.timeout(15_000) });
      if (!head.ok) return `${at(file)} answers ${head.status}`;
    }
    json = await res.text();
  } else {
    const dir = join(config.gamesBuildsDir, build);
    const missing = ["game.json", "index.pck", "poster.png"].find((f) => !existsSync(join(dir, f)));
    if (missing) return `${join(dir, missing)} is not there`;
    json = readFileSync(join(dir, "game.json"), "utf8");
  }
  const meta = JSON.parse(json) as { name?: unknown; orientation?: unknown };
  const name = typeof meta.name === "string" ? meta.name.trim().slice(0, 60) : "";
  if (!name) return `${build}/game.json has no name`;
  return { name, orientation: meta.orientation === "landscape" ? "landscape" : "portrait" };
}

/** The build has an icon.png (2026-12-04: the showcase games' icons, made once on Luka's PC and put in their build folders). */
async function buildHasIcon(build: string, file = "icon.png"): Promise<boolean> {
  if (!fromLive) return existsSync(join(config.gamesBuildsDir, build, file));
  const head = await fetch(`${LIVE_GAMES}/builds/${build}/${file}`, { method: "HEAD", signal: AbortSignal.timeout(15_000) }).catch(() => null);
  return !!head?.ok;
}

export async function showcaseAdmin(prisma: PrismaClient, ledger: LedgerService, actor: string): Promise<void> {
  console.log(`builds from ${fromLive ? LIVE_GAMES : config.gamesBuildsDir}`);
  const there = new Map((await prisma.project.findMany({ where: { id: { in: SHOWCASE.map((g) => g.id) } }, include: { owner: { select: { id: true, email: true } } } })).map((p) => [p.id, p]));
  // Every build is checked before anything is written: all of them go in, or none.
  const builds = new Map<string, { name: string; orientation: Orientation }>();
  const problems: string[] = [];
  for (const g of SHOWCASE) {
    if (there.has(g.id)) continue;
    const b = await readBuild(g.build);
    if (typeof b === "string") problems.push(b);
    else builds.set(g.id, b);
  }
  // A game that is there on an older build moves to the one named above, as its next version.
  const moves = new Map<string, { name: string; orientation: Orientation; n: number }>();
  for (const g of SHOWCASE) {
    const p = there.get(g.id);
    if (!p || p.owner.id !== SHOWCASE_OWNER.id) continue;
    const newest = await prisma.version.findFirst({ where: { projectId: g.id }, orderBy: { n: "desc" } });
    const current = p.currentVersion == null ? null : await prisma.version.findUnique({ where: { projectId_n: { projectId: g.id, n: p.currentVersion } } });
    if (current?.buildId === g.build) continue;
    const b = await readBuild(g.build);
    if (typeof b === "string") problems.push(b);
    else moves.set(g.id, { ...b, n: (newest?.n ?? 0) + 1 });
  }
  if (problems.length) throw new Error(`nothing changed: ${problems.join("; ")} (publish the builds first: node deploy/deploy.mjs games)`);

  const icons = new Set((await Promise.all(SHOWCASE.map(async (g) => ((await buildHasIcon(g.build)) ? g.build : null)))).filter((b): b is string => !!b));
  const shots = new Set((await Promise.all(SHOWCASE.map(async (g) => ((await buildHasIcon(g.build, "play.png")) ? g.build : null)))).filter((b): b is string => !!b));
  // A second apart, in the home page's order, as if all were added at once: a game added to a gallery that already has
  // some of them (2026-12-10: the nine after the first six) is dated from the first one there, so it comes after them
  // in New and, with no plays, in Popular, and the gallery doesn't open on a newer, plainer game. `added` gives a game its
  // own day (2026-12-26: our two store games, which are not plainer): first in New until a newer one, in Popular by plays.
  const anchor = SHOWCASE.map((g, i) => (there.has(g.id) ? there.get(g.id)!.createdAt.getTime() + i * 1000 : null)).find((t) => t != null);
  const now = anchor ?? Date.now();
  const { ids: added, lined, iconed } = await prisma.$transaction(async (tx) => {
    await tx.user.upsert({ where: { id: SHOWCASE_OWNER.id }, create: SHOWCASE_OWNER, update: {} });
    const ids: string[] = [];
    for (const [i, g] of SHOWCASE.entries()) {
      const b = builds.get(g.id);
      if (!b) continue;
      const at = new Date((g.added ? Date.parse(g.added) : now) - i * 1000);
      await tx.project.create({
        data: {
          id: g.id,
          ownerId: SHOWCASE_OWNER.id,
          name: b.name,
          orientation: b.orientation,
          genre: g.genre,
          pitch: g.pitch,
          currentVersion: 1,
          shared: true,
          sharedAt: at,
          listed: true,
          listedAt: at,
          createdAt: at,
          updatedAt: at,
          versions: { create: { n: 1, label: "A showcase game", buildId: g.build, commit: "showcase", poster: true, icon: icons.has(g.build), shot: shots.has(g.build), createdAt: at } },
        },
      });
      ids.push(g.id);
    }
    for (const g of SHOWCASE) {
      const m = moves.get(g.id);
      if (!m) continue;
      await tx.version.create({ data: { projectId: g.id, n: m.n, label: g.label ?? "A newer build", buildId: g.build, commit: "showcase", poster: true, icon: icons.has(g.build), shot: shots.has(g.build) } });
      await tx.project.update({ where: { id: g.id }, data: { currentVersion: m.n, name: m.name, orientation: m.orientation, pitch: g.pitch } });
    }
    // A game that is there gets its line as written above (2026-11-20: the games in the gallery before lines existed). The
    // order of the gallery stays: updatedAt is kept.
    const lined: string[] = [];
    for (const g of SHOWCASE) {
      const p = there.get(g.id);
      if (!p || p.owner.id !== SHOWCASE_OWNER.id || moves.has(g.id) || p.pitch === g.pitch) continue;
      await tx.project.update({ where: { id: g.id }, data: { pitch: g.pitch, updatedAt: p.updatedAt } });
      lined.push(g.id);
    }
    // A game that is there on its build gets the build's icon once the build folder has one (2026-12-04).
    const iconed: string[] = [];
    for (const g of SHOWCASE) {
      // Handed to Luka's account too (`admin gallery own`, 2026-12-10): only the version on our build, his own icon wins.
      if (!icons.has(g.build) || !there.has(g.id)) continue;
      const r = await tx.version.updateMany({ where: { projectId: g.id, buildId: g.build, icon: false }, data: { icon: true, shot: shots.has(g.build) } });
      if (r.count) iconed.push(g.id);
    }
    await ledger.audit(tx, {
      actor,
      userId: SHOWCASE_OWNER.id,
      action: "gallery_showcase",
      details: { added: ids, moved: [...moves.entries()].map(([id, m]) => `${id} v${m.n}`), lined, iconed },
    });
    return { ids, lined, iconed };
  });

  for (const g of SHOWCASE) {
    const p = there.get(g.id);
    const b = builds.get(g.id);
    const m = moves.get(g.id);
    if (b) console.log(`${g.id.padEnd(14)} "${b.name}" (${b.orientation}, ${g.genre}, ${g.build}): added`);
    else if (m) console.log(`${g.id.padEnd(14)} "${m.name}": now ${g.build}, as version ${m.n} (the one before stays restorable)`);
    else if (p && p.owner.id !== SHOWCASE_OWNER.id)
      console.log(`${g.id.padEnd(14)} "${p.name}": ${p.owner.email}'s game since admin gallery own (builds, line and listing are theirs to change), ${p.listed && p.shared && !p.hiddenAt ? "in the gallery" : "not in the gallery"}${iconed.includes(g.id) ? "; its icon now on" : ""}`);
    else if (p) {
      const state = p.listed && p.shared ? (p.hiddenAt ? `hidden since ${p.hiddenAt.toISOString().slice(0, 10)} (admin gallery unhide ${g.id})` : "in the gallery") : "not listed";
      console.log(`${g.id.padEnd(14)} "${p.name}": there already, ${state}${lined.includes(g.id) ? `; its line now "${g.pitch}"` : ""}`);
    }
  }
  console.log(
    added.length || moves.size || lined.length || iconed.length
      ? `${added.length} added to the gallery, ${moves.size} moved to a newer build, ${lined.length} given their line, ${iconed.length} given their icon`
      : "nothing to change: every showcase game is there, on its build, with its line",
  );
}
