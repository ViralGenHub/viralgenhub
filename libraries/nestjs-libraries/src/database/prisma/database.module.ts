import { Global, Module } from '@nestjs/common';
import { MediaRetentionRepository } from '@gitroom/nestjs-libraries/media-retention/media.retention.repository';
import { MediaRetentionService } from '@gitroom/nestjs-libraries/media-retention/media.retention.service';
import { MediaQuotaGuard } from '@gitroom/nestjs-libraries/media-retention/media.quota.guard';
import { PrismaRepository, PrismaService, PrismaTransaction } from './prisma.service';
import { OverviewService } from '@gitroom/nestjs-libraries/database/prisma/organizations/overview.service';
import { OverviewRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/overview.repository';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { UsersRepository } from '@gitroom/nestjs-libraries/database/prisma/users/users.repository';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { SubscriptionRepository } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.repository';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { IntegrationRepository } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository';
import { IdempotencyService } from '@gitroom/nestjs-libraries/services/idempotency.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { MediaRepository } from '@gitroom/nestjs-libraries/database/prisma/media/media.repository';
import { NotificationsRepository } from '@gitroom/nestjs-libraries/database/prisma/notifications/notifications.repository';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { StripeService } from '@gitroom/nestjs-libraries/services/stripe.service';
import { PaymentService } from '@gitroom/nestjs-libraries/services/payment/payment.service';
import { PaymentProviderManager } from '@gitroom/nestjs-libraries/services/payment/payment.provider.manager';
import { RevenueCatProvider } from '@gitroom/nestjs-libraries/services/payment/providers/revenuecat.provider';
import { ExtractContentService } from '@gitroom/nestjs-libraries/openai/extract.content.service';
import { OpenaiService } from '@gitroom/nestjs-libraries/openai/openai.service';
import { DeepgramService } from '@gitroom/nestjs-libraries/deepgram/deepgram.service';
import { ClippingService } from '@gitroom/nestjs-libraries/database/prisma/clipping/clipping.service';
import { ClippingRepository } from '@gitroom/nestjs-libraries/database/prisma/clipping/clipping.repository';
import { AgenciesService } from '@gitroom/nestjs-libraries/database/prisma/agencies/agencies.service';
import { AgenciesRepository } from '@gitroom/nestjs-libraries/database/prisma/agencies/agencies.repository';
import { TrackService } from '@gitroom/nestjs-libraries/track/track.service';
import { ShortLinkService } from '@gitroom/nestjs-libraries/short-linking/short.link.service';
import { WebhooksRepository } from '@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.repository';
import { WebhooksService } from '@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service';
import { SignatureRepository } from '@gitroom/nestjs-libraries/database/prisma/signatures/signature.repository';
import { SignatureService } from '@gitroom/nestjs-libraries/database/prisma/signatures/signature.service';
import { AutopostRepository } from '@gitroom/nestjs-libraries/database/prisma/autopost/autopost.repository';
import { AutopostService } from '@gitroom/nestjs-libraries/database/prisma/autopost/autopost.service';
import { IdeaRepository } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.repository';
import { IdeaService } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.service';
import { IdeaWorkspacesService } from '@gitroom/nestjs-libraries/database/prisma/ideas/idea.workspaces.service';
import { HookRepository } from '@gitroom/nestjs-libraries/database/prisma/hooks/hook.repository';
import { HookService } from '@gitroom/nestjs-libraries/database/prisma/hooks/hook.service';
import { CommentsRepository } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.repository';
import { CommentsService } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.service';
import { CommentModel } from '@gitroom/nestjs-libraries/database/prisma/comments/comment.ai';
import { CommentSuggestService } from '@gitroom/nestjs-libraries/database/prisma/comments/comment.suggest.service';
import { CommentAutoService } from '@gitroom/nestjs-libraries/database/prisma/comments/comment.auto.service';
import { AiSpendRepository } from '@gitroom/nestjs-libraries/database/prisma/ai-spend/ai.spend.repository';
import { AiSpendService } from '@gitroom/nestjs-libraries/database/prisma/ai-spend/ai.spend.service';
import { BrandVoiceRepository } from '@gitroom/nestjs-libraries/database/prisma/brand-voice/brand.voice.repository';
import { BrandVoiceService } from '@gitroom/nestjs-libraries/database/prisma/brand-voice/brand.voice.service';
import { AudienceFitService } from '@gitroom/nestjs-libraries/database/prisma/outcomes/audience.fit.service';
import { PageTidyService } from '@gitroom/nestjs-libraries/database/prisma/comments/page.tidy.service';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';
import { SetsService } from '@gitroom/nestjs-libraries/database/prisma/sets/sets.service';
import { SetsRepository } from '@gitroom/nestjs-libraries/database/prisma/sets/sets.repository';
import { ThirdPartyRepository } from '@gitroom/nestjs-libraries/database/prisma/third-party/third-party.repository';
import { ThirdPartyService } from '@gitroom/nestjs-libraries/database/prisma/third-party/third-party.service';
import { VideoManager } from '@gitroom/nestjs-libraries/videos/video.manager';
import { FalService } from '@gitroom/nestjs-libraries/openai/fal.service';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import { OAuthRepository } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.repository';
import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';
import { AnnouncementsRepository } from '@gitroom/nestjs-libraries/database/prisma/announcements/announcements.repository';
import { AnnouncementsService } from '@gitroom/nestjs-libraries/database/prisma/announcements/announcements.service';
import { ErrorsRepository } from '@gitroom/nestjs-libraries/database/prisma/errors/errors.repository';
import { ErrorsService } from '@gitroom/nestjs-libraries/database/prisma/errors/errors.service';
import { AdminStatsRepository } from '@gitroom/nestjs-libraries/database/prisma/admin-stats/admin-stats.repository';
import { AdminSettingsService } from '@gitroom/nestjs-libraries/database/prisma/admin-settings/admin-settings.service';
import { AdminStatsService } from '@gitroom/nestjs-libraries/database/prisma/admin-stats/admin-stats.service';
import { AdminInsightsRepository } from '@gitroom/nestjs-libraries/database/prisma/admin-insights/admin-insights.repository';
import { AdminInsightsService } from '@gitroom/nestjs-libraries/database/prisma/admin-insights/admin-insights.service';
import { NewAccountGateService } from '@gitroom/nestjs-libraries/database/prisma/admin-insights/new-account-gate.service';
import { AccountPurgeRepository } from '@gitroom/nestjs-libraries/database/prisma/account-purge/account-purge.repository';
import { AccountPurgeService } from '@gitroom/nestjs-libraries/database/prisma/account-purge/account-purge.service';
import { EarlyAccessRepository } from '@gitroom/nestjs-libraries/database/prisma/early-access/early.access.repository';
import { EarlyAccessService } from '@gitroom/nestjs-libraries/database/prisma/early-access/early.access.service';
import { OutcomesRepository } from '@gitroom/nestjs-libraries/database/prisma/outcomes/outcomes.repository';
import { OutcomesService } from '@gitroom/nestjs-libraries/database/prisma/outcomes/outcomes.service';
import { SecurityRepository } from '@gitroom/nestjs-libraries/database/prisma/security/security.repository';
import { MobileRepository } from '@gitroom/nestjs-libraries/database/prisma/mobile/mobile.repository';
import { MobileService } from '@gitroom/nestjs-libraries/database/prisma/mobile/mobile.service';
import { MobilePushService } from '@gitroom/nestjs-libraries/database/prisma/mobile/mobile.push.service';
import { SecurityService } from '@gitroom/nestjs-libraries/database/prisma/security/security.service';
import { FollowupsService } from '@gitroom/nestjs-libraries/database/prisma/outcomes/followups.service';

@Global()
@Module({
  imports: [],
  controllers: [],
  providers: [
    PrismaService,
    PrismaRepository,
    PrismaTransaction,
    UsersService,
    UsersRepository,
    SecurityService,
    MobileRepository,
    MobileService,
    MobilePushService,
    SecurityRepository,
    OrganizationService,
    OrganizationRepository,
    OverviewService,
    OverviewRepository,
    SubscriptionService,
    SubscriptionRepository,
    NotificationService,
    NotificationsRepository,
    WebhooksRepository,
    WebhooksService,
    IntegrationService,
    IntegrationRepository,
    PostsService,
    IdempotencyService,
    PostsRepository,
    StripeService,
    PaymentService,
    PaymentProviderManager,
    RevenueCatProvider,
    SignatureRepository,
    AutopostRepository,
    AutopostService,
    SignatureService,
    MediaService,
    MediaRepository,
    AgenciesService,
    AgenciesRepository,
    IntegrationManager,
    RefreshIntegrationService,
    ExtractContentService,
    OpenaiService,
    DeepgramService,
    ClippingService,
    ClippingRepository,
    FalService,
    EmailService,
    TrackService,
    ShortLinkService,
    SetsService,
    SetsRepository,
    IdeaRepository,
    IdeaService,
    IdeaWorkspacesService,
    HookRepository,
    HookService,
    EngineFeatures,
    ThirdPartyRepository,
    ThirdPartyService,
    OAuthRepository,
    OAuthService,
    VideoManager,
    AnnouncementsRepository,
    AnnouncementsService,
    ErrorsRepository,
    ErrorsService,
    AdminStatsRepository,
    AdminStatsService,
    AdminSettingsService,
    AccountPurgeRepository,
    AccountPurgeService,
    MediaRetentionRepository,
    MediaRetentionService,
    MediaQuotaGuard,
    NewAccountGateService,
    AdminInsightsRepository,
    AdminInsightsService,
    EarlyAccessRepository,
    EarlyAccessService,
    AiSpendRepository,
    AiSpendService,
    BrandVoiceRepository,
    BrandVoiceService,
    CommentsRepository,
    CommentsService,
    CommentModel,
    CommentSuggestService,
    CommentAutoService,
    PageTidyService,
    OutcomesRepository,
    OutcomesService,
    FollowupsService,
    AudienceFitService,
  ],
  get exports() {
    return this.providers;
  },
})
export class DatabaseModule {}
