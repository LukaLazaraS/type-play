// `admin game zip <projectId> [file]` (src/admin.ts): the whole Godot project at its current version as a .zip, for
// support only. Users have no project download since 2026-11-30 (Luka, 11-27: "players can download apks but not whole
// project"; the API answers 410). Run it on the server (`ssh` into the api container), never from this PC against live data.
import { existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { LedgerService } from "../credits/ledger.service.js";
import { config } from "../env.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { projectZip, TooBig } from "./download.js";

export const GAME_USAGE = "admin game zip <projectId> [file]";

export async function gameAdmin(prisma: PrismaClient, ledger: LedgerService, args: string[], actor: string): Promise<void> {
  const [what, projectId, out] = args;
  if (what !== "zip" || !projectId) throw new Error(`usage: ${GAME_USAGE}`);
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new Error(`no game ${projectId}`);
  if (project.currentVersion == null) throw new Error(`${projectId} has not been built yet`);
  if (project.dirty) throw new Error(`${projectId}: its folder is being put back in order (dirty); try again in a minute`);
  const dir = join(config.dataDir, "projects", projectId);
  if (!existsSync(join(dir, "project.godot"))) throw new Error(`${projectId}: its files are missing (${dir})`);
  let made: { file: string; data: Buffer };
  try {
    made = projectZip(dir, project.name, project.currentVersion);
  } catch (e) {
    if (e instanceof TooBig) throw new Error(`${projectId}: over 5,000 files or 256 MB; copy the folder ${dir} instead`);
    throw e;
  }
  const path = resolve(out || made.file);
  writeFileSync(path, made.data);
  await ledger.audit(prisma, { actor, userId: project.ownerId, action: "game_zip", details: { projectId, bytes: made.data.length } });
  console.log(`${projectId} "${project.name}" v${project.currentVersion}: ${path} (${(made.data.length / 1e6).toFixed(1)} MB)`);
}
