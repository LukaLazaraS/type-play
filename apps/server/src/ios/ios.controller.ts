// The iOS export and App Store wizard routes (packages/shared/src/index.ts, the routes "Added 2026-12-14"). Every route
// is the signed-in owner's: another account gets 404 (AccessService), Free 403, the flag off 503 ios_off.
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Res } from "@nestjs/common";
import type { Response } from "express";
import type { AppStoreState, IosAccountState, IosBuild, IosLink, IosState } from "@typeplay/shared";
import { CurrentUser } from "../auth/auth.guard.js";
import type { User } from "../generated/prisma/client.js";
import { IosService } from "./ios.service.js";

const id40 = (s: unknown) => String(s ?? "").slice(0, 120);

@Controller()
export class IosController {
  constructor(private readonly ios: IosService) {}

  // --- the owner's accounts ---

  @Get("me/ios")
  account(@CurrentUser() user: User): Promise<IosAccountState> {
    return this.ios.accountState(user);
  }

  @Put("me/ios/asc-key")
  @HttpCode(200)
  saveKey(@CurrentUser() user: User, @Body() body: unknown): Promise<IosAccountState> {
    return this.ios.saveAscKey(user, body);
  }

  @Post("me/ios/asc-key/check")
  @HttpCode(200)
  checkKey(@CurrentUser() user: User): Promise<IosAccountState> {
    return this.ios.checkAscKey(user);
  }

  @Delete("me/ios/asc-key")
  deleteKey(@CurrentUser() user: User): Promise<IosAccountState> {
    return this.ios.deleteAscKey(user);
  }

  @Put("me/ios/codemagic")
  @HttpCode(200)
  saveCodemagic(@CurrentUser() user: User, @Body() body: unknown): Promise<IosAccountState> {
    return this.ios.saveCodemagic(user, body);
  }

  @Post("me/ios/codemagic/check")
  @HttpCode(200)
  checkCodemagic(@CurrentUser() user: User): Promise<IosAccountState> {
    return this.ios.checkCodemagic(user);
  }

  @Delete("me/ios/codemagic")
  deleteCodemagic(@CurrentUser() user: User): Promise<IosAccountState> {
    return this.ios.deleteCodemagic(user);
  }

  @Put("me/ios/certificate")
  @HttpCode(200)
  saveCertificate(@CurrentUser() user: User, @Body() body: unknown): Promise<IosAccountState> {
    return this.ios.saveCertificate(user, body);
  }

  @Delete("me/ios/certificate")
  deleteCertificate(@CurrentUser() user: User): Promise<IosAccountState> {
    return this.ios.deleteCertificate(user);
  }

  // --- one game ---

  @Get("projects/:id/ios")
  state(@CurrentUser() user: User, @Param("id") id: string): Promise<IosState> {
    return this.ios.state(user, id);
  }

  @Post("projects/:id/ios")
  @HttpCode(201)
  setup(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown): Promise<IosState> {
    return this.ios.setup(user, id, body);
  }

  @Patch("projects/:id/ios")
  @HttpCode(200)
  update(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown): Promise<IosState> {
    return this.ios.update(user, id, body);
  }

  @Post("projects/:id/ios/register")
  @HttpCode(200)
  register(@CurrentUser() user: User, @Param("id") id: string): Promise<IosState> {
    return this.ios.register(user, id);
  }

  @Post("projects/:id/ios/app-record")
  @HttpCode(200)
  appRecord(@CurrentUser() user: User, @Param("id") id: string): Promise<IosState> {
    return this.ios.appRecord(user, id);
  }

  @Post("projects/:id/ios/builds")
  @HttpCode(202)
  build(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown): Promise<IosBuild> {
    return this.ios.startBuild(user, id, body);
  }

  @Post("projects/:id/ios/builds/:bid/cancel")
  @HttpCode(200)
  cancel(@CurrentUser() user: User, @Param("id") id: string, @Param("bid") bid: string): Promise<IosBuild> {
    return this.ios.cancelBuild(user, id, id40(bid));
  }

  /** The build's whole log, secrets masked, as text (never cached). */
  @Get("projects/:id/ios/builds/:bid/log")
  async log(@CurrentUser() user: User, @Param("id") id: string, @Param("bid") bid: string, @Res() res: Response) {
    const text = await this.ios.logText(user, id, id40(bid));
    const data = Buffer.from(text, "utf8");
    res.vary("Authorization");
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Content-Length": data.length, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    res.end(data);
  }

  @Post("projects/:id/ios/builds/:bid/ipa-link")
  @HttpCode(200)
  ipa(@CurrentUser() user: User, @Param("id") id: string, @Param("bid") bid: string): Promise<IosLink> {
    return this.ios.ipaLink(user, id, id40(bid));
  }

  // --- the App Store wizard ---

  @Get("projects/:id/appstore")
  appStore(@CurrentUser() user: User, @Param("id") id: string): Promise<AppStoreState> {
    return this.ios.appStore(user, id);
  }

  @Patch("projects/:id/appstore")
  @HttpCode(200)
  updateAppStore(@CurrentUser() user: User, @Param("id") id: string, @Body() body: unknown): Promise<AppStoreState> {
    return this.ios.updateAppStore(user, id, body);
  }

  @Post("projects/:id/appstore/pictures")
  @HttpCode(202)
  pictures(@CurrentUser() user: User, @Param("id") id: string): Promise<AppStoreState> {
    return this.ios.startPictures(user, id);
  }

  /** icon.png (1024, no alpha) or shot-N.png: per signed-in owner, never cached, never sniffed. */
  @Get("projects/:id/appstore/files/:name")
  async file(@CurrentUser() user: User, @Param("id") id: string, @Param("name") name: string, @Res() res: Response) {
    const f = await this.ios.file(user, id, String(name ?? "").slice(0, 40));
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

  @Get("projects/:id/appstore/listing.zip")
  async listing(@CurrentUser() user: User, @Param("id") id: string, @Res() res: Response) {
    const { filename, data } = await this.ios.listingZip(user, id);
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
