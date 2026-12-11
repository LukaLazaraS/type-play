// The admin panel's gallery (apps/server/README.md "Admin panel"). Our terms let us take a game out of the gallery, but a
// player's game goes in only on its owner's yes ("If you also switch on the gallery, we list it"). So:
//   hide, unhide             a game its owner listed, or one of ours
//   pin, unpin, up, down     a game in the gallery now (the order of /explore's default, popular)
//   list, unlist             ours only: TypePlay's showcase account and the ADMIN_EMAILS accounts
//   ask                      a player's shared, built, unlisted game: one notice and push to its owner with Allow
// Anything else is 403 not_opted_in. Every action writes a BillingAudit row (actor "admin:<email>"), as the admin CLI does.
import { Injectable } from "@nestjs/common";
import type { AdminGallery, AdminGalleryAction, AdminGalleryGame, GalleryAsk } from "@typeplay/shared";
import { ApiException, badRequest, notFound } from "../common/api-error.js";
import { LedgerService } from "../credits/ledger.service.js";
import { config } from "../env.js";
import { Prisma, type User } from "../generated/prisma/client.js";
import { genreOf, IN_GALLERY } from "../gallery/gallery.service.js";
import { SHOWCASE_OWNER } from "../gallery/showcase-list.js";
import { iconPath } from "../games/icon.js";
import { PushService } from "../notify/push.service.js";
import { PrismaService } from "../prisma.js";

export const ACTIONS: AdminGalleryAction[] = ["hide", "unhide", "pin", "unpin", "up", "down", "list", "unlist", "ask"];
const notOptedIn = (why: string) => new ApiException(403, "not_opted_in", why);

type Row = {
  id: string; name: string; ownerId: string; owner: string; genre: string | null; pin: number; listed: boolean; shared: boolean;
  inGallery: boolean; hiddenAt: Date | null; askAt: Date | null; noAt: Date | null; plays7: number; ownerIcon: string | null;
  buildId: string; icon: boolean;
};

@Injectable()
export class AdminGalleryPanel {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly push: PushService,
  ) {}

  /** TypePlay's own games: the showcase account's and the admins' (Luka's). */
  private ours(r: { ownerId: string; owner: string }) {
    return r.ownerId === SHOWCASE_OWNER.id || config.adminEmails.includes(r.owner.toLowerCase());
  }

  async list(): Promise<AdminGallery> {
    const admins = config.adminEmails.length ? config.adminEmails : [""];
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT p.id, p.name, p."ownerId", u.email AS owner, p.genre::text AS genre, p."galleryPin" AS pin, p.listed, p.shared,
        (${IN_GALLERY}) AS "inGallery", p."hiddenAt", p."galleryAskAt" AS "askAt", p."galleryNoAt" AS "noAt", p."ownerIcon",
        v."buildId", v.icon, coalesce(w.n, 0)::int AS plays7
      FROM "Project" p JOIN "User" u ON u.id = p."ownerId"
      JOIN "Version" v ON v."projectId" = p.id AND v.n = p."currentVersion"
      LEFT JOIN (SELECT "projectId", sum(count)::int AS n FROM "PlayCount" WHERE day > (now() AT TIME ZONE 'UTC')::date - 7 GROUP BY "projectId") w ON w."projectId" = p.id
      WHERE p.shared OR p."ownerId" = ${SHOWCASE_OWNER.id} OR lower(u.email) IN (${Prisma.join(admins)})
      ORDER BY p."galleryPin" DESC, plays7 DESC, p."listedAt" DESC NULLS LAST, p.id DESC
      LIMIT 1000`;
    const game = (r: Row): AdminGalleryGame => ({
      id: r.id,
      name: r.name,
      owner: r.ownerId === SHOWCASE_OWNER.id ? "TypePlay" : r.owner,
      ours: this.ours(r),
      genre: r.genre,
      plays7: r.plays7,
      pin: r.pin,
      hidden: !!r.hiddenAt,
      icon: iconPath(r.ownerIcon, r),
      askAt: r.askAt?.toISOString() ?? null,
      noAt: r.noAt?.toISOString() ?? null,
    });
    const out: AdminGallery = { listed: [], hidden: [], ours: [], askable: [] };
    for (const r of rows) {
      if (r.inGallery) out.listed.push(game(r));
      else if (r.listed && r.hiddenAt) out.hidden.push(game(r));
      else if (this.ours(r)) out.ours.push(game(r));
      else if (r.shared && !r.listed) out.askable.push(game(r));
    }
    return out;
  }

  async act(admin: User, id: string, actionRaw: unknown): Promise<AdminGallery> {
    if (!ACTIONS.includes(actionRaw as AdminGalleryAction)) throw badRequest(`action is one of ${ACTIONS.join(", ")}.`);
    const action = actionRaw as AdminGalleryAction;
    const p = await this.prisma.project.findUnique({ where: { id }, include: { owner: { select: { email: true } } } });
    if (!p) throw notFound("No such game.");
    const ours = this.ours({ ownerId: p.ownerId, owner: p.owner.email });
    const built = p.currentVersion !== null;
    const inGallery = p.listed && p.shared && !p.hiddenAt && !!p.listedAt && built;
    const now = new Date();
    let data: Prisma.ProjectUpdateInput | null = null;
    switch (action) {
      case "hide":
      case "unhide":
        if (!p.listed && !ours) throw notOptedIn("Its owner hasn't put it in the gallery: only they can, so ask them.");
        if (action === "hide" && p.hiddenAt) throw badRequest("It is hidden already.");
        data = action === "hide" ? { hiddenAt: now, hiddenReason: `hidden in the admin panel by ${admin.email}`, galleryPin: 0 } : { hiddenAt: null, hiddenReason: null };
        break;
      case "pin":
      case "unpin":
      case "up":
      case "down": {
        if (!inGallery) throw notOptedIn("Only a game in the gallery has a place in its order.");
        if (action === "pin") {
          const top = await this.prisma.project.aggregate({ _max: { galleryPin: true } });
          data = { galleryPin: (top._max.galleryPin ?? 0) + 1 };
        } else if (action === "unpin") data = { galleryPin: 0 };
        else {
          if (!p.galleryPin) throw badRequest("Pin it first: only pinned games move by hand (the rest go by plays).");
          const next = await this.prisma.project.findFirst({
            where: { galleryPin: action === "up" ? { gt: p.galleryPin } : { gt: 0, lt: p.galleryPin }, listed: true, shared: true, hiddenAt: null },
            orderBy: { galleryPin: action === "up" ? "asc" : "desc" },
          });
          if (!next) throw badRequest(action === "up" ? "It is first already." : "It is the last pinned game already.");
          await this.prisma.$transaction([
            this.prisma.$executeRaw`UPDATE "Project" SET "galleryPin" = ${next.galleryPin} WHERE id = ${p.id}`,
            this.prisma.$executeRaw`UPDATE "Project" SET "galleryPin" = ${p.galleryPin} WHERE id = ${next.id}`,
          ]);
        }
        break;
      }
      case "list":
      case "unlist":
        if (!ours) throw notOptedIn("A player's game goes in the gallery only when its owner says yes: ask them.");
        if (action === "list" && !built) throw badRequest("There is no build to list yet.");
        data =
          action === "list"
            ? { shared: true, sharedAt: p.sharedAt ?? now, listed: true, listedAt: p.listedAt ?? now, hiddenAt: null, hiddenReason: null, genre: p.genre ?? genreOf(p.id) }
            : { listed: false, galleryPin: 0 };
        break;
      case "ask":
        if (ours) throw badRequest("It is ours: list it instead.");
        if (!p.shared || !built) throw badRequest("Only a shared, built game can be asked for.");
        if (p.listed) throw badRequest("Its owner listed it already.");
        if (p.galleryNoAt) throw badRequest("Its owner said no; we don't ask again.");
        if (p.galleryAskAt) throw badRequest("Asked already; waiting for the owner.");
        data = { galleryAskAt: now };
        break;
    }
    // Raw-free update without moving updatedAt (it orders the owner's list by builds and messages).
    if (data) await this.prisma.project.update({ where: { id }, data: { ...data, updatedAt: p.updatedAt } });
    if (action === "hide") await this.prisma.gameReport.updateMany({ where: { projectId: id, handledAt: null }, data: { handledAt: now } });
    if (action === "ask") {
      await this.push.send(p.ownerId, {
        kind: "ready",
        projectId: p.id,
        messageId: `gallery-ask-${p.id}`,
        name: p.name,
        title: `${p.name}: may we show it in the gallery?`,
        body: "TypePlay would like to feature your game on the Games page. Open TypePlay to allow it.",
        url: `/games/${p.id}`,
        at: now.toISOString(),
      });
    }
    await this.ledger.audit(this.prisma, { actor: `admin:${admin.email}`, userId: p.ownerId, action: `panel_gallery_${action}`, details: { projectId: id } });
    return this.list();
  }

  /** The owner's side: their shared games we asked about and they haven't answered. */
  async asksFor(user: User): Promise<GalleryAsk[]> {
    const rows = await this.prisma.project.findMany({
      where: { ownerId: user.id, galleryAskAt: { not: null }, listed: false, shared: true },
      select: { id: true, name: true },
      orderBy: { galleryAskAt: "asc" },
      take: 5,
    });
    return rows.map((r) => ({ projectId: r.id, name: r.name }));
  }

  /** The owner's answer: Allow lists it (the same as their own Share menu switch); No keeps it out and we don't ask again. */
  async answer(user: User, id: string, allowRaw: unknown): Promise<{ ok: true; listed: boolean }> {
    if (typeof allowRaw !== "boolean") throw badRequest("allow is true or false.");
    const p = await this.prisma.project.findFirst({ where: { id, ownerId: user.id } });
    if (!p || !p.galleryAskAt) throw notFound("There is no question about that game.");
    if (allowRaw && (!p.shared || p.currentVersion === null)) throw badRequest("Share the game first: only shared games can be in the gallery.");
    const now = new Date();
    const allow = allowRaw;
    await this.prisma.project.update({
      where: { id },
      data: allow
        ? { listed: true, listedAt: p.listedAt ?? now, galleryAskAt: null, genre: p.genre ?? genreOf(id), updatedAt: p.updatedAt }
        : { galleryAskAt: null, galleryNoAt: now, updatedAt: p.updatedAt },
    });
    await this.ledger.audit(this.prisma, { actor: `user:${user.id}`, userId: user.id, action: allow ? "gallery_ask_allowed" : "gallery_ask_declined", details: { projectId: id } });
    return { ok: true, listed: allow };
  }

  /** Where the account came from (the first visit's utm_source or ref, or the referring site): kept once, within a day of
   * signing up, so an old account never takes a later campaign's credit. */
  async source(user: User, raw: unknown): Promise<{ ok: true }> {
    const s = typeof raw === "string" ? raw.trim().toLowerCase().slice(0, 60) : "";
    if (!/^[a-z0-9][a-z0-9._-]{0,59}$/.test(s)) throw badRequest("A source is letters, digits, dots, dashes or underscores.");
    await this.prisma.user.updateMany({
      where: { id: user.id, signupSource: null, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
      data: { signupSource: s },
    });
    return { ok: true };
  }
}
