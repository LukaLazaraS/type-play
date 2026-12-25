// The project routes of the contract (packages/shared/src/index.ts). Who may use each is access.service's to say.
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import type { Project, ProjectSummary, RunEvent, TuneResult, TuningView } from "@typeplay/shared";
import { AccessService } from "../access/access.service.js";
import { CurrentUser } from "../auth/auth.guard.js";
import { EventBus } from "../events/event-bus.js";
import type { User } from "../generated/prisma/client.js";
import { RunRegistry } from "../runs/registry.js";
import { ProjectsService } from "./projects.service.js";
import { TuningService } from "./tuning.service.js";
import { ProjectViews } from "./views.js";

@Controller("projects")
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly views: ProjectViews,
    private readonly events: EventBus,
    private readonly registry: RunRegistry,
    private readonly access: AccessService,
    private readonly tuning: TuningService,
  ) {}

  @Get()
  list(@CurrentUser() user: User): Promise<ProjectSummary[]> {
    return this.views.list(user.id);
  }

  @Post()
  @HttpCode(201)
  create(@CurrentUser() user: User, @Body() body: unknown): Promise<Project> {
    return this.projects.create(user, body);
  }

  @Get(":id")
  async get(@CurrentUser() user: User, @Param("id") id: string): Promise<Project> {
    await this.access.game(user.id, id, "view");
    return this.views.full(id, user.id);
  }

  @Post(":id/messages")
  @HttpCode(201)
  send(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown): Promise<Project> {
    return this.projects.send(user, id, body);
  }

  @Post(":id/restore")
  @HttpCode(200)
  restore(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown): Promise<Project> {
    return this.projects.restore(user, id, body);
  }

  /** Rename, share or unshare. */
  @Patch(":id")
  @HttpCode(200)
  update(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown): Promise<Project> {
    return this.projects.update(user, id, body);
  }

  /** The owner's own icon (2026-12-04): the picture's bytes (PNG, JPEG or WebP; main.ts reads them raw) or { png } base64, made 1024x1024; owner only. */
  @Put(":id/icon")
  @HttpCode(200)
  setIcon(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown): Promise<ProjectSummary> {
    return this.projects.setOwnerIcon(user, id, Buffer.isBuffer(body) ? body : (body as { png?: unknown } | null)?.png);
  }

  /** Back to the build's icon; owner only. */
  @Delete(":id/icon")
  @HttpCode(200)
  clearIcon(@CurrentUser() user: User, @Param("id") id: string): Promise<ProjectSummary> {
    return this.projects.setOwnerIcon(user, id, null);
  }

  @Delete(":id")
  @HttpCode(200)
  remove(@CurrentUser() user: User, @Param("id") id: string): Promise<{ ok: true }> {
    return this.projects.remove(user, id);
  }

  /** Gone for users (410; a stranger 404): no whole-project download (Luka, 2026-11-27). Support: `admin game zip`. */
  @Get(":id/download")
  download(@CurrentUser() user: User, @Param("id") id: string): Promise<never> {
    return this.projects.download(user, id);
  }

  /** The Tune panel: the game's tunable numbers (anyone in the game). */
  @Get(":id/tuning")
  getTuning(@CurrentUser() user: User, @Param("id") id: string): Promise<TuningView> {
    return this.tuning.view(user, id);
  }

  /** The Tune panel: keep the player's numbers as a new version, with no AI and no credits. */
  @Put(":id/tuning")
  @HttpCode(200)
  putTuning(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown): Promise<TuneResult> {
    return this.tuning.save(user, id, body);
  }

  @Post(":id/cancel")
  @HttpCode(200)
  cancel(@CurrentUser() user: User, @Param("id") id: string): Promise<Project> {
    return this.projects.cancel(user, id);
  }

  /**
   * Server-Sent Events: a snapshot first, then the project's run events; a heartbeat comment every 20 s. Anyone in the
   * game (pair developing); the owner's balance (`credits` on done and failed) only on the owner's. Someone taken out
   * of the game hears `removed`, and their stream ends.
   */
  @Get(":id/events")
  async stream(@CurrentUser() user: User, @Param("id") id: string, @Req() req: Request, @Res() res: Response) {
    const { role } = await this.access.game(user.id, id, "view"); // 404 before the stream opens
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    let closed = false;
    const send = (e: RunEvent) => {
      if (closed) return;
      if (role !== "owner" && (e.type === "done" || e.type === "failed") && e.credits) {
        const { credits: _owners, ...theirs } = e;
        void _owners;
        res.write(`data: ${JSON.stringify(theirs)}\n\n`);
      } else res.write(`data: ${JSON.stringify(e)}\n\n`);
    };
    // Listen first and hold events until the snapshot is out, so nothing falls in between.
    let held: RunEvent[] | null = [];
    const heartbeat = setInterval(() => res.write(": heartbeat\n\n"), 20_000);
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      left();
    };
    const unsubscribe = this.events.subscribe(id, (e) => (held ? held.push(e) : send(e)), {
      userId: user.id,
      end: () => {
        close();
        res.end();
      },
    });
    const left = this.events.opened(user.id, (replaced) => {
      close();
      res.end(replaced ? "event: replaced\n\n" : undefined);
    });
    req.on("close", close);
    try {
      send({ type: "snapshot", project: await this.views.full(id, user.id) });
      const progress = this.registry.active.get(id)?.lastProgress;
      if (progress && !held.some((e) => e.type === "progress")) send(progress); // the "building…" line so far
      for (const e of held) send(e);
      held = null;
    } catch {
      close();
      res.end();
    }
  }
}
