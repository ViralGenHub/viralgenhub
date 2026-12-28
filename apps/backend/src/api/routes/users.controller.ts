import { isPurposeToken } from '@gitroom/helpers/auth/purpose.tokens';
import {
  Body,
  Controller,
  Get,
  HttpException,
  Logger,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { engineUiForSelf } from '@gitroom/nestjs-libraries/services/engine.features';
import { companionUiForSelf } from '@gitroom/nestjs-libraries/services/companion.features';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { sign } from 'jsonwebtoken';
import { Organization, User } from '@prisma/client';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { PaymentService } from '@gitroom/nestjs-libraries/services/payment/payment.service';
import { Response, Request } from 'express';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';
import { AuthService as AuthChecker } from '@gitroom/helpers/auth/auth.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { OverviewService } from '@gitroom/nestjs-libraries/database/prisma/organizations/overview.service';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import { getCookieUrlFromDomain } from '@gitroom/helpers/subdomain/subdomain.management';
import {
  pricing,
  TRIALS_ENABLED,
} from '@gitroom/nestjs-libraries/database/prisma/subscriptions/pricing';
import { ApiTags } from '@nestjs/swagger';
import { SecurityService } from '@gitroom/nestjs-libraries/database/prisma/security/security.service';
import { RequireStepUp } from '@gitroom/backend/services/auth/step.up.guard';
import { stripSecurityFields } from '@gitroom/helpers/auth/two.factor';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { UserDetailDto } from '@gitroom/nestjs-libraries/dtos/users/user.details.dto';
import { EmailNotificationsDto } from '@gitroom/nestjs-libraries/dtos/users/email-notifications.dto';
import { WhatsNewSeenDto } from '@gitroom/nestjs-libraries/dtos/users/whats-new-seen.dto';
import { isKnownWhatsNewId } from '@gitroom/helpers/utils/whats.new';
import { HttpForbiddenException } from '@gitroom/nestjs-libraries/services/exception.filter';
import { ClientIp } from '@gitroom/nestjs-libraries/user/client.ip';
import { UserAgent } from '@gitroom/nestjs-libraries/user/user.agent';
import { TrackEnum } from '@gitroom/nestjs-libraries/user/track.enum';
import { TrackService } from '@gitroom/nestjs-libraries/track/track.service';
import { MobileService } from '@gitroom/nestjs-libraries/database/prisma/mobile/mobile.service';
import {
  MobileHandoffDto,
  RemoveUserDeviceDto,
  UserDeviceDto,
} from '@gitroom/nestjs-libraries/dtos/users/user.device.dto';
import { Throttle } from '@nestjs/throttler';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { EngineFeatures } from '@gitroom/nestjs-libraries/services/engine.features';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';

@ApiTags('User')
@Controller('/user')
export class UsersController {
  private readonly _audit = new Logger('Audit');

  constructor(
    private _subscriptionService: SubscriptionService,
    private _paymentService: PaymentService,
    private _authService: AuthService,
    private _orgService: OrganizationService,
    private _userService: UsersService,
    private _trackService: TrackService,
    private _overviewService: OverviewService,
    private _securityService: SecurityService,
    private _mobileService: MobileService
  ) {}

  // ---- native app ---------------------------------------------------------------
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 60, ttl: 3600000 } })
  @Post('/devices')
  registerDevice(@GetUserFromRequest() user: User, @Body() body: UserDeviceDto) {
    return this._mobileService.registerDevice(user.id, body);
  }

  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 60, ttl: 3600000 } })
  @Post('/devices/remove')
  removeDevice(
    @GetUserFromRequest() user: User,
    @Body() body: RemoveUserDeviceDto
  ) {
    return this._mobileService.removeDevice(user.id, body.token);
  }

  // One-time code (60 s, single use) that signs the same user in elsewhere.
  // purpose "login": the phone's browser hands a session to the app (needs the
  // app's PKCE challenge). purpose "connect": the app hands a session to the
  // phone's browser (a bearer link; the web page asks before signing in).
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 30, ttl: 3600000 } })
  @Post('/mobile/handoff')
  mobileHandoff(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() organization: Organization,
    @Body() body: MobileHandoffDto,
    @Req() req: Request
  ) {
    // a staff member viewing as someone else never mints a real session for them
    if (req.cookies?.impersonate || req.headers?.impersonate) {
      throw new HttpForbiddenException();
    }
    return this._mobileService.createHandoff(user.id, {
      purpose: body.purpose,
      challenge: body.challenge,
      organizationId: organization?.id ?? null,
    });
  }

  @Get('/chatbase-token')
  async getChatbaseToken(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() organization: Organization
  ) {
    if (!process.env.CHATBASE_TOKEN) {
      throw new HttpException('Chatbase SSO is not configured', 400);
    }

    const token = sign(
      {
        user_id: organization.id,
        email: user.email,
        ...(organization.paymentId
          ? {
              stripe_accounts: [
                {
                  label: organization.name,
                  stripe_id: organization.paymentId,
                },
              ],
            }
          : {}),
      },
      process.env.CHATBASE_TOKEN,
      { expiresIn: '1h' }
    );

    return { token };
  }

  @Get('/agent-media-sso')
  async getAgentMediaSsoUrl(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() organization: Organization
  ) {
    if (!process.env.AGENT_MEDIA_SSO_KEY) {
      throw new HttpException('Agent Media SSO is not configured', 400);
    }

    const token = sign(
      { id: organization.id, displayName: organization.name },
      process.env.AGENT_MEDIA_SSO_KEY
    );

    return { url: `https://app.agent-media.ai/sso/${token}` };
  }

  @Get('/self')
  async getSelf(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() organization: Organization,
    @Req() req: Request
  ) {
    if (!organization) {
      throw new HttpForbiddenException();
    }

    const impersonate = req.cookies.impersonate || req.headers.impersonate;
    // never send the password hash, whatever the middleware loaded
    const safeUser = stripSecurityFields(user as User);
    // Security phase B5a: what the app needs to send the person to the setup
    // page (workspace requires 2FA with its grace days, or staff) and show the
    // banner. Booleans and a day count only; no secrets.
    const policy = await this._securityService.policyFor(
      {
        id: user.id,
        isSuperAdmin: user.isSuperAdmin,
        twoFactorEnabledAt: user.twoFactorEnabledAt,
      },
      organization
    );
    // Soft nudge (two-step sign-in is not mandatory): `enabled` = has any
    // second step, `nudge` = worth a gentle banner.
    const { enabled, nudge } = await this._securityService.nudgeFor(
      user,
      organization,
      policy
    );
    // @ts-ignore
    return {
      ...safeUser,
      security: {
        enabled,
        nudge,
        reason: policy.reason,
        satisfied: policy.satisfied,
        blocked: policy.blocked,
        forceSetup: policy.forceSetup,
        graceDaysLeft: policy.graceDaysLeft,
        graceEndsAt: policy.graceEndsAt,
      },
      orgId: organization.id,
      totalChannels: !process.env.STRIPE_PUBLISHABLE_KEY
        ? 10000
        : // @ts-ignore
          organization?.subscription?.totalChannels || pricing.FREE.channel,
      tier:
        // @ts-ignore
        organization?.subscription?.subscriptionTier ||
        (!process.env.STRIPE_PUBLISHABLE_KEY ? 'ULTIMATE' : 'FREE'),
      // @ts-ignore
      role: organization?.users[0]?.role,
      // @ts-ignore
      isLifetime: !!organization?.subscription?.isLifetime,
      admin: !!user.isSuperAdmin,
      impersonate: !!impersonate,
      isTrailing: !process.env.STRIPE_PUBLISHABLE_KEY
        ? false
        : organization?.isTrailing,
      allowTrial: organization?.allowTrial && TRIALS_ENABLED,
      streakSince: organization?.streakSince || null,
      // Engine screens: booleans only (and `locked` in tiers mode). `overview`
      // is per user: 2+ workspaces and (platform admin or an engine-UI workspace).
      engineUi: {
        overview: await this._overviewService.canView(user, organization?.id),
        ...engineUiForSelf(organization as any, user),
        ...companionUiForSelf(organization as any),
      },
      publicApi:
        // @ts-ignore
        organization?.users[0]?.role === 'SUPERADMIN' ||
        // @ts-ignore
        organization?.users[0]?.role === 'ADMIN'
          ? organization?.apiKey
          : '',
    };
  }

  @Get('/personal')
  async getPersonalInformation(@GetUserFromRequest() user: User) {
    return this._userService.getPersonal(user.id);
  }

  @Get('/impersonate')
  async getImpersonate(
    @GetUserFromRequest() user: User,
    @Query('name') name: string
  ) {
    if (!user.isSuperAdmin) {
      throw new HttpException('Unauthorized', 400);
    }

    return this._userService.getImpersonateUser(name);
  }

  @Post('/impersonate')
  async setImpersonate(
    @GetUserFromRequest() user: User,
    @Body('id') id: string,
    @Res({ passthrough: true }) response: Response,
    @Req() req: Request,
    @ClientIp() ip: string
  ) {
    if (!user.isSuperAdmin) {
      await this.auditImpersonation('denied', user, req, ip);
      throw new HttpException('Unauthorized', 400);
    }

    // an empty id is the "stop impersonating" call
    await this.auditImpersonation(id ? 'start' : 'end', user, req, ip, id);

    response.cookie('impersonate', id, {
      domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
      ...(!process.env.NOT_SECURED
        ? {
            secure: true,
            httpOnly: true,
            sameSite: 'lax',
          }
        : {}),
      expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365),
    });

    if (process.env.NOT_SECURED) {
      response.header('impersonate', id);
    }
  }

  @Post('/switch')
  async switchUser(
    @GetUserFromRequest() user: User,
    @Body('id') id: string,
    @Req() req: Request
  ) {
    if (!user.isSuperAdmin) {
      throw new HttpException('Unauthorized', 400);
    }

    // `user` is the impersonated account, so the admin id comes from the token.
    // Require an active impersonation session and never allow the admin's own
    // account in the swap — either would trade away the admin's login.
    const adminId = this.getRequestUserId(req);
    if (
      !id ||
      !adminId ||
      id === user.id ||
      adminId === user.id ||
      adminId === id
    ) {
      throw new HttpException('Invalid user to switch to', 400);
    }

    const { kept, switched } = await this._userService.switchUser(
      user.id,
      id,
      adminId
    );

    await this._paymentService.syncCustomerEmailsAfterSwitch([kept, switched]);

    return { success: true };
  }

  // Append-only audit trail of super-admin impersonation: one structured log
  // line per event, grep for "AUDIT impersonation". It records who (admin id and
  // email), whom (target user, org and the user-organization row), when (the log
  // timestamp, plus an ISO time in the line) and the IP. It never records the
  // auth/impersonate cookies or any token; the user-organization id is the
  // cookie's payload, not a credential. Never throws: a failed lookup must not
  // block (or fail) the impersonation call itself.
  private async auditImpersonation(
    action: 'start' | 'end' | 'denied',
    user: User,
    req: Request,
    ip: string,
    userOrgId?: string
  ) {
    try {
      // while an impersonation is active `user` is the impersonated account,
      // so the admin is the one in the auth token
      const adminId = this.getRequestUserId(req) || user.id;
      let adminEmail = user.id === adminId ? user.email : undefined;
      if (!adminEmail && adminId) {
        adminEmail = (await this._userService.getUserById(adminId))?.email;
      }

      let target: Record<string, string | undefined> | undefined;
      if (action === 'start') {
        const found = await this._orgService.getUserOrg(userOrgId!);
        target = {
          targetUserId: found?.user?.id,
          targetEmail: found?.user?.email,
          targetOrgId: found?.organization?.id,
          targetUserOrgId: userOrgId,
        };
      }

      this._audit.log(
        `AUDIT impersonation ${action} ${JSON.stringify({
          at: new Date().toISOString(),
          // a denied call comes from a user who is not a super admin
          [action === 'denied' ? 'userId' : 'adminId']: adminId,
          [action === 'denied' ? 'email' : 'adminEmail']: adminEmail,
          ...target,
          ip,
        })}`
      );
    } catch (err: any) {
      this._audit.error(
        `AUDIT impersonation ${action} could not be fully recorded: ${
          err?.message || err
        }`
      );
    }
  }

  private getRequestUserId(req: Request): string | null {
    try {
      const auth = (req.headers.auth as string) || req.cookies?.auth;
      const payload = AuthChecker.verifyJWT(auth) as { id?: string } | null;
      if (isPurposeToken(payload)) {
        return null;
      }
      return payload?.id || null;
    } catch {
      return null;
    }
  }

  @Post('/personal')
  async changePersonal(
    @GetUserFromRequest() user: User,
    @Body() body: UserDetailDto
  ) {
    return this._userService.changePersonal(user.id, body);
  }

  @Get('/email-notifications')
  async getEmailNotifications(@GetUserFromRequest() user: User) {
    return this._userService.getEmailNotifications(user.id);
  }

  @Post('/email-notifications')
  async updateEmailNotifications(
    @GetUserFromRequest() user: User,
    @Body() body: EmailNotificationsDto
  ) {
    return this._userService.updateEmailNotifications(user.id, body);
  }

  // ViralGenHub: the Help menu's "What's new" list was opened; remember the
  // newest entry this person has seen so the dot only shows for newer ones.
  // A platform admin viewing as someone else must not mark it for them.
  @Post('/whats-new/seen')
  async setWhatsNewSeen(
    @GetUserFromRequest() user: User,
    @Body() body: WhatsNewSeenDto,
    @Req() req: Request
  ) {
    if (!isKnownWhatsNewId(body?.id)) {
      throw new HttpException('Unknown entry', 400);
    }
    if (req.cookies?.impersonate || req.headers?.impersonate) {
      return { whatsNewSeen: user.whatsNewSeen ?? null, saved: false };
    }
    if (user.whatsNewSeen && user.whatsNewSeen >= body.id) {
      return { whatsNewSeen: user.whatsNewSeen, saved: false };
    }
    await this._userService.setWhatsNewSeen(user.id, body.id);
    return { whatsNewSeen: body.id, saved: true };
  }

  @Post('/api-key/rotate')
  @RequireStepUp()
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  async rotateApiKey(@GetOrgFromRequest() organization: Organization) {
    return this._orgService.updateApiKey(organization.id);
  }

  @Get('/subscription')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  async getSubscription(@GetOrgFromRequest() organization: Organization) {
    const subscription = await this._paymentService.getSubscription(
      organization.id
    );

    return subscription ? { subscription } : { subscription: undefined };
  }

  @Get('/subscription/tiers')
  @CheckPolicies([AuthorizationActions.Create, Sections.ADMIN])
  async tiers() {
    return this._paymentService.getDefaultProvider('web').getPackages();
  }

  @Post('/join-org')
  async joinOrg(
    @GetUserFromRequest() user: User,
    @Body('org') org: string,
    @Res({ passthrough: true }) response: Response
  ) {
    const getOrgFromCookie = this._authService.getOrgFromCookie(org);

    if (!getOrgFromCookie) {
      return response.status(200).json({ id: null });
    }

    const addedOrg = await this._orgService.addUserToOrg(
      user.id,
      getOrgFromCookie.id,
      getOrgFromCookie.orgId,
      getOrgFromCookie.role
    );

    response.status(200).json({
      id: typeof addedOrg !== 'boolean' ? addedOrg.organizationId : null,
    });
  }

  @Get('/organizations')
  async getOrgs(@GetUserFromRequest() user: User) {
    return (await this._orgService.getOrgsByUserId(user.id))
      .filter((f) => !f.users[0].disabled)
      .map((p) => ({
        id: p.id,
        name: p.name,
        users: p.users,
        subscription: p.subscription,
      }));
  }

  // Portfolio overview: one row per workspace the user is an active member of.
  // Hidden (403) unless the user has 2+ workspaces and is a platform admin or
  // in a PREVIEW_ORGS workspace.
  // Cheap flag for the menu; same rule as the gate below, no list exposed.
  @Get('/overview/enabled')
  async getOverviewEnabled(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() organization: Organization
  ) {
    return { enabled: await this._overviewService.canView(user, organization?.id) };
  }

  @Get('/overview')
  async getOverview(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() organization: Organization
  ) {
    if (!(await this._overviewService.canView(user, organization?.id))) {
      // Not HttpForbiddenException: its filter clears the session cookie and
      // answers 401, which logs the user out.
      throw new HttpException({ code: 'engine_feature_off' }, 403);
    }
    return this._overviewService.getOverview(user.id);
  }

  @Post('/change-org')
  changeOrg(
    @Body('id') id: string,
    @Res({ passthrough: true }) response: Response
  ) {
    response.cookie('showorg', id, {
      domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
      ...(!process.env.NOT_SECURED
        ? {
            secure: true,
            httpOnly: true,
            sameSite: 'lax',
          }
        : {}),
      expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365),
    });

    if (process.env.NOT_SECURED) {
      response.header('showorg', id);
    }

    response.status(200).send();
  }

  @Get('/delete-account-info')
  getDeleteAccountInfo(@GetUserFromRequest() user: User) {
    return this._userService.getDeleteAccountInfo(user.id);
  }

  @Post('/delete-account')
  @RequireStepUp()
  async deleteAccount(
    @GetUserFromRequest() user: User,
    @Req() req: Request,
    @Res({ passthrough: true }) response: Response
  ) {
    const impersonate = req.cookies.impersonate || req.headers.impersonate;
    if (impersonate) {
      throw new HttpException(
        'Account cannot be deleted while impersonating',
        400
      );
    }

    // Cancel billing before scrubbing the account — once the account is
    // deleted there is no way to retry a failed cancellation
    const ownedOrgs = await this._userService.getOrgsToDeleteForAccount(
      user.id
    );

    for (const org of ownedOrgs) {
      try {
        await this._paymentService.cancelAllSubscriptions(org.id);
      } catch (err) {
        console.log(err);
        throw new HttpException(
          'Could not cancel your subscription, please try again or contact support',
          400
        );
      }
    }

    await this._userService.deleteAccount(user.id);

    // every session of the deleted account stops
    await this._securityService.revokeAllSessions(user.id);

    return this.logout(response);
  }

  @Post('/logout')
  async logout(
    @Res({ passthrough: true }) response: Response,
    @Req() req?: Request
  ) {
    // this browser's session row is revoked too, so a copied cookie is dead
    // @ts-ignore set by the auth middleware
    const sessionKey = req?.sessionKey as string | undefined;
    // @ts-ignore
    const userId = req?.user?.id as string | undefined;
    if (sessionKey && userId) {
      await this._securityService
        .revokeSession(userId, sessionKey)
        .catch(() => undefined);
    }
    response.header('logout', 'true');
    response.cookie('auth', '', {
      domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
      ...(!process.env.NOT_SECURED
        ? {
            secure: true,
            httpOnly: true,
            sameSite: 'lax',
          }
        : {}),
      maxAge: -1,
      expires: new Date(0),
    });

    response.cookie('showorg', '', {
      domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
      ...(!process.env.NOT_SECURED
        ? {
            secure: true,
            httpOnly: true,
            sameSite: 'lax',
          }
        : {}),
      maxAge: -1,
      expires: new Date(0),
    });

    response.cookie('impersonate', '', {
      domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
      ...(!process.env.NOT_SECURED
        ? {
            secure: true,
            httpOnly: true,
            sameSite: 'lax',
          }
        : {}),
      maxAge: -1,
      expires: new Date(0),
    });

    response.status(200).send();
  }

  @Post('/t')
  async trackEvent(
    @Res({ passthrough: true }) res: Response,
    @Req() req: Request,
    @GetUserFromRequest() user: User,
    @ClientIp() ip: string,
    @UserAgent() userAgent: string,
    @Body()
    body: { tt: TrackEnum; fbclid: string; additional: Record<string, any> }
  ) {
    const uniqueId = req?.cookies?.track || makeId(10);
    const fbclid = req?.cookies?.fbclid || body.fbclid;
    await this._trackService.track(
      uniqueId,
      ip,
      userAgent,
      body.tt,
      body.additional,
      fbclid,
      user
    );
    if (!req.cookies.track) {
      res.cookie('track', uniqueId, {
        domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
        ...(!process.env.NOT_SECURED
          ? {
              secure: true,
              httpOnly: true,
              sameSite: 'lax',
            }
          : {}),
        expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365),
      });
    }

    res.status(200).json({
      track: uniqueId,
    });
  }
}
