import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { AccessService } from "./access/access.service.js";
import { AccountService } from "./account/account.service.js";
import { AdminGalleryPanel } from "./admin/admin-gallery-panel.js";
import { AdminController, GalleryAskController } from "./admin/admin.controller.js";
import { AdminGuard } from "./admin/admin.guard.js";
import { AdminService } from "./admin/admin.service.js";
import { AndroidController } from "./android/android.controller.js";
import { AndroidService } from "./android/android.service.js";
import { IosController } from "./ios/ios.controller.js";
import { IosService } from "./ios/ios.service.js";
import { AssetsController } from "./assets/assets.controller.js";
import { AssetsService } from "./assets/assets.service.js";
import { AttachmentsController } from "./attachments/attachments.controller.js";
import { AttachmentsService } from "./attachments/attachments.service.js";
import { AuthGuard } from "./auth/auth.guard.js";
import { AuthService } from "./auth/auth.service.js";
import { BetaCodeController } from "./beta/codes.controller.js";
import { BetaCodeService } from "./beta/codes.js";
import { InviteService } from "./beta/invites.js";
import { WaitlistController } from "./beta/waitlist.controller.js";
import { WaitlistService } from "./beta/waitlist.js";
import { BillingController } from "./billing/billing.controller.js";
import { BillingService } from "./billing/billing.service.js";
import { BillingHandlers } from "./billing/handlers.js";
import { InboxService } from "./billing/inbox.service.js";
import { PaddleService } from "./billing/paddle.service.js";
import { WebhooksController } from "./billing/webhooks.controller.js";
import { CreditsService } from "./credits/credits.service.js";
import { LedgerService } from "./credits/ledger.service.js";
import { EventBus } from "./events/event-bus.js";
import { FeedbackController } from "./feedback/feedback.controller.js";
import { FeedbackService } from "./feedback/feedback.service.js";
import { GalleryService } from "./gallery/gallery.service.js";
import { MeController } from "./me.controller.js";
import { MembersController } from "./members/members.controller.js";
import { MembersService } from "./members/members.service.js";
import { NotifyController } from "./notify/notify.controller.js";
import { HealthReport } from "./notify/health-report.js";
import { HqAlert } from "./notify/hq-alert.js";
import { PushService } from "./notify/push.service.js";
import { PlayController } from "./play/play.controller.js";
import { PlayService } from "./play/play.service.js";
import { SteamController } from "./steam/steam.controller.js";
import { SteamService } from "./steam/steam.service.js";
import { PrismaService } from "./prisma.js";
import { ProjectsController } from "./projects/projects.controller.js";
import { ProjectsService } from "./projects/projects.service.js";
import { TuningService } from "./projects/tuning.service.js";
import { ProjectViews } from "./projects/views.js";
import { PublicController } from "./public.controller.js";
import { KeyProxy } from "./runs/key-proxy.js";
import { SpendGuard } from "./runs/spend-guard.js";
import { BuildQueue } from "./runs/queue.service.js";
import { RunRegistry } from "./runs/registry.js";
import { RunsService } from "./runs/runs.service.js";

@Module({
  controllers: [
    MeController,
    ProjectsController,
    MembersController,
    AssetsController,
    AttachmentsController,
    PublicController,
    WebhooksController,
    BillingController,
    AndroidController,
    PlayController,
    IosController,
    SteamController,
    FeedbackController,
    BetaCodeController,
    WaitlistController,
    NotifyController,
    AdminController,
    GalleryAskController,
  ],
  providers: [
    PrismaService,
    AdminService,
    AdminGalleryPanel,
    AdminGuard,
    AccessService,
    LedgerService,
    PaddleService,
    BillingHandlers,
    InboxService,
    BillingService,
    InviteService,
    AuthService,
    BetaCodeService,
    WaitlistService,
    HqAlert,
    HealthReport,
    SpendGuard,
    CreditsService,
    EventBus,
    PushService,
    AttachmentsService,
    AssetsService,
    RunRegistry,
    KeyProxy,
    GalleryService,
    ProjectViews,
    RunsService,
    BuildQueue,
    AndroidService,
    PlayService,
    IosService,
    SteamService,
    ProjectsService,
    TuningService,
    MembersService,
    AccountService,
    FeedbackService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
