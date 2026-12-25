// The billing routes of the contract (packages/shared/src/index.ts, payments part 3): each one maps
// onto billing.service.ts. The service answers 503 billing_off when payments are off for this user
// (no keys, or sandbox billing on the live site for someone not in ADMIN_EMAILS) and 403
// billing_hold after a chargeback; bodies and query strings are checked here, with plain 400s.
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import type { BillingInfo, CheckoutStatus, PlanChangePreview, PortalLinks } from "@typeplay/shared";
import { CurrentUser } from "../auth/auth.guard.js";
import { ApiException } from "../common/api-error.js";
import { CreditsService } from "../credits/credits.service.js";
import { config } from "../env.js";
import type { User } from "../generated/prisma/client.js";
import { BillingService, parseCheckout, parsePlan } from "./billing.service.js";

@Controller("billing")
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly credits: CreditsService,
  ) {}

  /** When each user last used a route that calls Paddle, the last minute's. */
  private readonly calls = new Map<string, number[]>();

  /** One account can't use up the calls Paddle takes from us (config.billingCallsPerMin), which stopped every sale and cancel. */
  private callsPaddle(user: User) {
    const since = Date.now() - 60_000;
    for (const [id, at] of this.calls) if (at[at.length - 1] <= since) this.calls.delete(id);
    const recent = (this.calls.get(user.id) ?? []).filter((t) => t > since);
    if (recent.length >= config.billingCallsPerMin) throw new ApiException(429, "too_many", "That's a lot of tries at once. Try again in a minute.");
    this.calls.set(user.id, [...recent, Date.now()]);
  }

  /** The plan, the subscription, the credits by part, the payments and the consent record. */
  @Get()
  async info(@CurrentUser() signedIn: User): Promise<BillingInfo> {
    // Settled first, like GET /me: an expiry or a lapsed plan that fell due shows in this same answer.
    return this.billing.info(await this.credits.settled(signedIn));
  }

  /** A Paddle transaction for the overlay, with the tick box's version and time recorded. */
  @Post("checkout")
  @HttpCode(201)
  async checkout(@CurrentUser() signedIn: User, @Body() body: unknown): Promise<{ transactionId: string }> {
    const { item, consent } = parseCheckout(body);
    this.callsPaddle(signedIn);
    // Settled first: a plan whose renewal failed may have lapsed since the last read, and then a new one can be bought.
    return this.billing.createCheckout(await this.credits.settled(signedIn), item, consent);
  }

  @Get("checkout/:id")
  status(@CurrentUser() user: User, @Param("id") id: string): Promise<CheckoutStatus> {
    return this.billing.checkoutStatus(user, id);
  }

  /** No webhook yet: ask Paddle for the transaction and apply it here. */
  @Post("checkout/:id/verify")
  @HttpCode(200)
  async verify(@CurrentUser() user: User, @Param("id") id: string): Promise<CheckoutStatus> {
    this.callsPaddle(user);
    return this.billing.verifyCheckout(user, id);
  }

  @Get("plan-change")
  async preview(@CurrentUser() user: User, @Query("plan") plan?: string): Promise<PlanChangePreview> {
    const to = parsePlan(plan);
    this.callsPaddle(user);
    const p = await this.billing.previewPlanChange(user, to);
    return { direction: p.direction, chargeNowUsd: p.chargeNowUsd, taxNowUsd: p.taxNowUsd, creditsNow: p.creditsNow, nextRenewalUsd: p.nextRenewalUsd, effectiveAt: p.effectiveAt };
  }

  @Post("plan-change")
  @HttpCode(200)
  async change(@CurrentUser() user: User, @Body() body: unknown): Promise<PlanChangePreview> {
    const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const to = parsePlan(b.plan);
    this.callsPaddle(user);
    return this.billing.applyPlanChange(user, to);
  }

  @Delete("plan-change")
  @HttpCode(200)
  async undo(@CurrentUser() user: User): Promise<{ ok: true }> {
    this.callsPaddle(user);
    await this.billing.undoPlanChange(user);
    return { ok: true };
  }

  @Post("cancel")
  @HttpCode(200)
  async cancel(@CurrentUser() user: User): Promise<{ cancelsAt: string | null }> {
    this.callsPaddle(user);
    return this.billing.cancel(user);
  }

  /** "Keep my plan". */
  @Delete("cancel")
  @HttpCode(200)
  async keep(@CurrentUser() user: User): Promise<{ ok: true }> {
    this.callsPaddle(user);
    await this.billing.keep(user);
    return { ok: true };
  }

  @Post("portal")
  @HttpCode(200)
  async portal(@CurrentUser() user: User): Promise<PortalLinks> {
    this.callsPaddle(user);
    return this.billing.portal(user);
  }
}
