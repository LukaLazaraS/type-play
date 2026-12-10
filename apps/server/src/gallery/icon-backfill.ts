// `admin gallery icons [--write]` (2026-12-04, README "The game's icon"): the gallery's games built before icons get one,
// once. Each is TypePlay's own change (`admin run`, runs/admin-run.ts): the message "Make a new icon for this game." in
// its chat, which run.mjs runs as an icon-only change (no builder session: the check exports the game as it is, the icon
// call draws the icon scene from the game's own art, the render makes meta/ICON.png) and which becomes the game's next
// version, the same game with its icon. Free for the player and ours, like every `admin run`; the version before stays
// restorable. A dry run unless --write. The players' folders are real users' data, so on the live database this runs on the
// live server (deploy/deploy.mjs api-ssh), where the runner has Godot and the hidden browser.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LedgerService } from "../credits/ledger.service.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { runAdmin } from "../runs/admin-run.js";
import { IN_GALLERY } from "./gallery.service.js";
import { SHOWCASE, SHOWCASE_OWNER } from "./showcase.js";

/** The chat line (the same as the game page's "New icon" button; packages/agent/tools/icon.mjs NEW_ICON_MESSAGE). */
export const NEW_ICON_MESSAGE = "Make a new icon for this game.";

/** The gallery's games without an icon: listed, shared, not hidden, built, no build icon and no owner icon, not ours. */
export async function gamesWithoutIcon(prisma: PrismaClient): Promise<{ id: string; name: string }[]> {
  return prisma.$queryRaw<{ id: string; name: string }[]>`
    SELECT p.id, p.name FROM "Project" p
    JOIN "Version" v ON v."projectId" = p.id AND v.n = p."currentVersion"
    WHERE ${IN_GALLERY} AND v.icon = false AND p."ownerIcon" IS NULL AND p."ownerId" <> ${SHOWCASE_OWNER.id} AND NOT (p.id = ANY(${SHOWCASE.map((g) => g.id)}))
    ORDER BY p."listedAt" ASC, p.id ASC`;
}

export async function iconBackfill(prisma: PrismaClient, ledger: LedgerService, args: string[], actor: string): Promise<void> {
  const write = args.includes("--write");
  const games = await gamesWithoutIcon(prisma);
  if (!games.length) {
    console.log("nothing to do: every game in the gallery has an icon");
    return;
  }
  if (!write) {
    for (const g of games) console.log(`${g.id.padEnd(11)} "${g.name}": would get an icon`);
    console.log(`${games.length} game(s) without an icon (dry run). With --write each gets TypePlay's own change "${NEW_ICON_MESSAGE}" (admin run): free for the player, about $0.01-0.03 of our API and 3-6 minutes of the runner each, one game at a time.`);
    return;
  }
  const file = join(mkdtempSync(join(tmpdir(), "tp-icons-")), "prompt.txt");
  writeFileSync(file, NEW_ICON_MESSAGE);
  let queued = 0;
  for (const g of games) {
    try {
      await runAdmin(prisma, ledger, [g.id, "--text", NEW_ICON_MESSAGE, "--prompt-file", file, "--model", "fast", "--label", "Its icon"], actor);
      queued++;
    } catch (e) {
      console.log(`${g.id.padEnd(11)} "${g.name}": not queued (${String((e as Error)?.message ?? e).split("\n")[0]})`);
    }
  }
  console.log(`${queued} of ${games.length} game(s) queued for their icon; follow them with: admin run status`);
}
