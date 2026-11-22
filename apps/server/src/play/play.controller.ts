// The Google Play publish wizard's routes (packages/shared/src/index.ts, the routes "Added 2026-11-22").
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Res } from "@nestjs/common";
import type { Response } from "express";
import type { PlayPrivacyPage, PlayState } from "@typeplay/shared";
import { CurrentUser, Public } from "../auth/auth.guard.js";
import type { User } from "../generated/prisma/client.js";
import { PlayService } from "./play.service.js";

@Controller()
export class PlayController {
  constructor(private readonly play: PlayService) {}

  @Get("projects/:id/play")
  state(@CurrentUser() user: User, @Param("id") id: string): Promise<PlayState> {
    return this.play.state(user, id);
  }

  @Patch("projects/:id/play")
  @HttpCode(200)
  update(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown): Promise<PlayState> {
    return this.play.update(user, id, body);
  }

  @Post("projects/:id/play/pictures")
  @HttpCode(202)
  pictures(@CurrentUser() user: User, @Param("id") id: string): Promise<PlayState> {
    return this.play.startPictures(user, id);
  }

  /** One picture (decision 10): per signed-in owner, never cached, never sniffed. The site fetches it into an object URL. */
  @Get("projects/:id/play/files/:name")
  async file(@CurrentUser() user: User, @Param("id") id: string, @Param("name") name: string, @Res() res: Response) {
    const f = await this.play.file(user, id, String(name ?? "").slice(0, 40));
    res.vary("Authorization");
    res.writeHead(200, {
      "Content-Type": f.mime,
      "Content-Length": f.data.length,
      "Content-Disposition": `inline; filename="${f.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(f.data);
  }

  /** The listing as one zip: pictures, texts, README with the Play Console steps. Never the key. */
  @Get("projects/:id/play/listing.zip")
  async listing(@CurrentUser() user: User, @Param("id") id: string, @Res() res: Response) {
    const { filename, data } = await this.play.listingZip(user, id);
    res.vary("Authorization");
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Length": data.length,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(data);
  }

  /** TypePlay's hosted privacy page for one game (no sign-in; 404 unless on). The site draws it at /privacy/<projectId>. */
  @Get("public/privacy/:projectId")
  @Public()
  async privacy(@Param("projectId") projectId: string, @Res({ passthrough: true }) res: Response): Promise<PlayPrivacyPage> {
    const page = await this.play.privacyPage(String(projectId ?? "").slice(0, 80));
    // A minute at most in a cache: turned off, it is gone that soon. Never in a search index.
    res.setHeader("Cache-Control", "public, max-age=60");
    res.setHeader("X-Robots-Tag", "noindex");
    return page;
  }
}
