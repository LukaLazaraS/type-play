// The Windows build's and the Steam guide's routes (packages/shared/src/index.ts, the routes "Added 2026-12-15").
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Res } from "@nestjs/common";
import type { Response } from "express";
import type { SteamState } from "@typeplay/shared";
import { CurrentUser } from "../auth/auth.guard.js";
import type { User } from "../generated/prisma/client.js";
import { SteamService } from "./steam.service.js";

@Controller()
export class SteamController {
  constructor(private readonly steam: SteamService) {}

  @Get("projects/:id/steam")
  state(@CurrentUser() user: User, @Param("id") id: string): Promise<SteamState> {
    return this.steam.state(user, id);
  }

  @Patch("projects/:id/steam")
  @HttpCode(200)
  update(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown): Promise<SteamState> {
    return this.steam.update(user, id, body);
  }

  @Post("projects/:id/windows/build")
  @HttpCode(202)
  build(@CurrentUser() user: User, @Param("id") id: string): Promise<SteamState> {
    return this.steam.startBuild(user, id);
  }

  /** The zip: per signed-in owner, never cached, never sniffed. */
  @Get("projects/:id/windows/download")
  async download(@CurrentUser() user: User, @Param("id") id: string, @Res() res: Response) {
    const f = await this.steam.download(user, id);
    res.vary("Authorization");
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Length": f.bytes,
      "Content-Disposition": `attachment; filename="${f.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    f.stream.pipe(res);
  }

  @Post("projects/:id/steam/pictures")
  @HttpCode(202)
  pictures(@CurrentUser() user: User, @Param("id") id: string): Promise<SteamState> {
    return this.steam.startPictures(user, id);
  }

  @Get("projects/:id/steam/files/:name")
  async file(@CurrentUser() user: User, @Param("id") id: string, @Param("name") name: string, @Res() res: Response) {
    const f = await this.steam.file(user, id, String(name ?? "").slice(0, 40));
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

  @Get("projects/:id/steam/pictures.zip")
  async zip(@CurrentUser() user: User, @Param("id") id: string, @Res() res: Response) {
    const { filename, data } = await this.steam.picturesZip(user, id);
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
}
