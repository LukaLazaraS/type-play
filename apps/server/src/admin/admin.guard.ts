// The admin panel's guard (apps/server/README.md "Admin panel"): every /admin/* route is for ADMIN_EMAILS only. The
// controller is @Public() so the app-wide AuthGuard lets the request through, and this guard reads the token itself:
// no token, a bad one, or an email not in ADMIN_EMAILS is the same 403 admin_only, so the panel's routes say nothing
// to anyone else (the pages show the site's "No such screen").
import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { AuthedRequest } from "../auth/auth.guard.js";
import { AuthService } from "../auth/auth.service.js";
import { ApiException } from "../common/api-error.js";
import { config } from "../env.js";
import type { User } from "../generated/prisma/client.js";

export const adminOnly = () => new ApiException(403, "admin_only", "That page isn't there.");
export const isAdmin = (user: Pick<User, "email">) => config.adminEmails.includes(user.email.toLowerCase());

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "");
    if (!match || !config.adminEmails.length) throw adminOnly();
    let user: User;
    try {
      // An admin's email must be one the provider confirmed: an address someone typed is never enough.
      const who = await this.auth.identityFromToken(match[1].trim());
      if (!who.emailVerified || !isAdmin(who)) throw adminOnly();
      user = await this.auth.userFromToken(match[1].trim());
    } catch {
      throw adminOnly();
    }
    if (!isAdmin(user)) throw adminOnly();
    req.user = user;
    return true;
  }
}
