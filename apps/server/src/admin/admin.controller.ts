// The admin panel's routes (apps/server/README.md "Admin panel"): /admin/* for ADMIN_EMAILS only (AdminGuard: 403
// admin_only for anyone else, signed out included), and the two owner routes the panel leans on: the gallery question's
// answer and where a new account came from.
import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import type { AdminGallery, AdminGame, AdminGameRow, AdminIssues, AdminMarketing, AdminOverview, AdminUser, AdminUserRow, GalleryAsk } from "@typeplay/shared";
import { CurrentUser, Public } from "../auth/auth.guard.js";
import type { User } from "../generated/prisma/client.js";
import { AdminGalleryPanel } from "./admin-gallery-panel.js";
import { AdminGuard } from "./admin.guard.js";
import { AdminService } from "./admin.service.js";

const body = (b: unknown) => (b && typeof b === "object" ? (b as Record<string, unknown>) : {});

@Public()
@UseGuards(AdminGuard)
@Controller("admin")
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly gallery: AdminGalleryPanel,
  ) {}

  @Get("me")
  me(@CurrentUser() user: User): { email: string } {
    return { email: user.email };
  }

  @Get("overview")
  overview(): Promise<AdminOverview> {
    return this.admin.overview();
  }

  @Get("users")
  users(@Query("q") q?: string): Promise<AdminUserRow[]> {
    return this.admin.users(q);
  }

  @Get("users/:id")
  user(@Param("id") id: string): Promise<AdminUser> {
    return this.admin.user(id);
  }

  @Get("games")
  games(@Query("q") q?: string, @Query("state") state?: string, @Query("genre") genre?: string, @Query("owner") owner?: string): Promise<AdminGameRow[]> {
    return this.admin.games(q, state, genre, owner);
  }

  @Get("games/:id")
  game(@Param("id") id: string): Promise<AdminGame> {
    return this.admin.game(id);
  }

  @Get("gallery")
  galleryList(): Promise<AdminGallery> {
    return this.gallery.list();
  }

  @Post("gallery/:id")
  @HttpCode(200)
  galleryAct(@CurrentUser() user: User, @Param("id") id: string, @Body() b: unknown): Promise<AdminGallery> {
    return this.gallery.act(user, id, body(b).action);
  }

  @Get("issues")
  issues(): Promise<AdminIssues> {
    return this.admin.issues();
  }

  @Get("marketing")
  marketing(): Promise<AdminMarketing> {
    return this.admin.marketing();
  }
}

/** The owner's side (signed in, any account). */
@Controller("me")
export class GalleryAskController {
  constructor(private readonly gallery: AdminGalleryPanel) {}

  @Get("gallery-asks")
  asks(@CurrentUser() user: User): Promise<GalleryAsk[]> {
    return this.gallery.asksFor(user);
  }

  @Post("gallery-asks/:id")
  @HttpCode(200)
  answer(@CurrentUser() user: User, @Param("id") id: string, @Body() b: unknown) {
    return this.gallery.answer(user, id, body(b).allow);
  }

  @Post("source")
  @HttpCode(200)
  source(@CurrentUser() user: User, @Body() b: unknown) {
    return this.gallery.source(user, body(b).source);
  }
}
