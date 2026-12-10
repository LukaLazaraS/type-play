// `admin gallery own <email> [--from <folder>] [--write]` (src/admin.ts, 2026-12-10; Luka: "assign all of these ... into
// my main account, and I can go ahead and change which one I don't like"): our showcase games become projects of one
// account, found by its sign-in email (an argument, never written in the repo), so its owner opens them in the app,
// changes them by chat and makes their icons again like any game of theirs. A dry run by default: what would move and
// what is missing; --write moves all of them or none.
//
// What moves, per game in showcase-list.ts (not `staysOurs`, not already the account's): the project's owner (its id,
// share page, versions, plays, reports, line and listing stay; the gallery and share page name no maker, so it still
// reads as TypePlay's), and its source becomes the project folder a player's game has (<DATA_DIR>/projects/<id>, a git
// repo whose commits are the versions; the agent reads its NOTES.md). The showcase games had none: their builds came from
// folders on Luka's PC. Those arrive as one git bundle per game (<id>.bundle: the folder's committed files and history,
// nothing git-ignored), made and uploaded by `node deploy/deploy.mjs showcase-src` into <DATA_DIR>/showcase-src (the
// default --from). The playing version's commit becomes the bundle's HEAD, so an edit starts from the files that build
// was made from; the versions before keep commit "showcase" (no files here: restore says so, projects.service).
//
// The clone runs in this process, not in the runner (games/git.ts): the bundle is ours and the folder new, so there is no
// agent-written git config or hook in it yet; the folder is then owned by the API's user, as the runner leaves every one.
// Afterwards `admin gallery showcase` leaves a moved game's builds, line and listing to its owner; the stats and the icon
// and line backfills skip the showcase ids, whoever owns them.
import { execFile } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { LedgerService } from "../credits/ledger.service.js";
import { config } from "../env.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { SHOWCASE, SHOWCASE_OWNER } from "./showcase-list.js";

export const OWN_USAGE = "gallery own <email> [--from <folder of <id>.bundle files>] [--write]";
const exec = promisify(execFile);
const git = async (cwd: string, ...args: string[]) =>
  (await exec("git", ["-c", "user.name=game-agent", "-c", "user.email=agent@local", ...args], { cwd, windowsHide: true })).stdout.trim();

/** The same place runs.service's projectDir names (not imported: that module brings the API's services). */
const folderOf = (id: string) => join(config.dataDir, "projects", id);

export async function showcaseOwn(prisma: PrismaClient, ledger: LedgerService, args: string[], actor: string): Promise<void> {
  const write = args.includes("--write");
  const at = args.indexOf("--from");
  if (at >= 0 && !args[at + 1]) throw new Error(`usage: admin ${OWN_USAGE}`);
  const from = resolve(at >= 0 ? args[at + 1] : join(config.dataDir, "showcase-src"));
  const email = args.find((a, i) => !a.startsWith("--") && !(at >= 0 && i === at + 1));
  if (!email || !email.includes("@")) throw new Error(`usage: admin ${OWN_USAGE}`);
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) throw new Error(`no account with ${email} (it appears after its first sign-in)`);
  if (user.id === SHOWCASE_OWNER.id) throw new Error("that is the showcase account itself");

  const projects = new Map(
    (await prisma.project.findMany({ where: { id: { in: SHOWCASE.map((g) => g.id) } }, include: { owner: { select: { email: true } } } })).map((p) => [p.id, p]),
  );
  console.log(`${write ? "moving" : "a dry run (--write moves them)"}: the showcase games to ${user.email}; folders from ${from}`);
  const moves: { id: string; name: string; bundle: string; head: string; n: number }[] = [];
  const problems: string[] = [];
  for (const g of SHOWCASE) {
    const p = projects.get(g.id);
    const say = (what: string) => console.log(`${g.id.padEnd(14)} ${p ? `"${p.name}"` : ""} ${what}`.replace(/ {2,}/g, " "));
    if (!p) {
      say("not in the gallery yet: admin gallery showcase first; skipped");
      continue;
    }
    if (g.staysOurs) {
      say("stays TypePlay's (no project folder: a store game with its own repo)");
      continue;
    }
    if (p.ownerId === user.id) {
      say("already this account's");
      continue;
    }
    if (p.ownerId !== SHOWCASE_OWNER.id) {
      say(`belongs to ${p.owner.email}: left as it is`);
      continue;
    }
    if (p.currentVersion == null) {
      problems.push(`${g.id} has no version`);
      continue;
    }
    const bundle = join(from, `${g.id}.bundle`);
    if (!existsSync(bundle)) {
      problems.push(`${bundle} is not there (node deploy/deploy.mjs showcase-src)`);
      say("its folder is missing");
      continue;
    }
    if (existsSync(folderOf(g.id))) {
      problems.push(`${folderOf(g.id)} is there already`);
      say("a project folder is there already");
      continue;
    }
    let head = "";
    try {
      // The bundle's HEAD line: "<hash> HEAD".
      head = (await git(from, "bundle", "list-heads", bundle)).split("\n").find((l) => / HEAD$/.test(l))?.split(" ")[0] ?? "";
    } catch (e) {
      problems.push(`${bundle} is no git bundle: ${String(e).split("\n")[0]}`);
    }
    if (!/^[0-9a-f]{40}$/.test(head)) {
      if (head !== "") problems.push(`${bundle} has no HEAD`);
      say("its folder can't be read");
      continue;
    }
    moves.push({ id: g.id, name: p.name, bundle, head, n: p.currentVersion });
    say(`v${p.currentVersion} (${g.build}): ${write ? "moving" : "would move"}, its folder at ${head.slice(0, 7)}`);
  }
  if (problems.length) throw new Error(`nothing changed: ${problems.join("; ")}`);
  if (!write) {
    console.log(`${moves.length} would move to ${user.email}; run again with --write`);
    return;
  }
  if (!moves.length) {
    console.log("nothing to move");
    return;
  }

  // The folders first (a clone that fails leaves nothing behind), then every database change in one transaction.
  const made: string[] = [];
  try {
    for (const m of moves) {
      const dir = folderOf(m.id);
      await exec("git", ["clone", "-q", "--no-hardlinks", m.bundle, dir], { windowsHide: true });
      made.push(dir);
      await git(dir, "remote", "remove", "origin");
      const head = await git(dir, "rev-parse", "HEAD");
      if (head !== m.head) throw new Error(`${m.id}: the clone is at ${head}, the bundle at ${m.head}`);
    }
    await prisma.$transaction(async (tx) => {
      for (const m of moves) {
        const p = projects.get(m.id)!;
        // updatedAt stays: it orders the owner's list and the gallery's New, not this.
        await tx.project.update({ where: { id: m.id }, data: { ownerId: user.id, updatedAt: p.updatedAt } });
        await tx.version.update({ where: { projectId_n: { projectId: m.id, n: m.n } }, data: { commit: m.head } });
      }
      await ledger.audit(tx, { actor, userId: user.id, action: "gallery_own", details: { moved: moves.map((m) => `${m.id} v${m.n} ${m.head.slice(0, 7)}`) } });
    });
  } catch (e) {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
    throw new Error(`nothing changed: ${String((e as Error).message ?? e)}`);
  }
  console.log(`${moves.length} moved to ${user.email}: in their list, still in the gallery and on the home page`);
}
