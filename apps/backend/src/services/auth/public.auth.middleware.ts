import { HttpStatus, Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { Organization, Role } from '@prisma/client';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';
import { HttpForbiddenException } from '@gitroom/nestjs-libraries/services/exception.filter';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import {
  consumePublicApiQuota,
  publicApiLimitMessage,
  secondsUntilUtcMidnight,
} from '@gitroom/nestjs-libraries/throttler/public.api.limit';
import { NewAccountGateService } from '@gitroom/nestjs-libraries/database/prisma/admin-insights/new-account-gate.service';
import { setSentryUserContext } from '@gitroom/nestjs-libraries/sentry/initialize.sentry';

@Injectable()
export class PublicAuthMiddleware implements NestMiddleware {
  private readonly _logger = new Logger(PublicAuthMiddleware.name);

  constructor(
    private _organizationService: OrganizationService,
    private _oauthService: OAuthService,
    private _newAccountGate: NewAccountGateService
  ) {}

  private setOrg(req: Request, org: Organization, role: Role = 'SUPERADMIN') {
    // @ts-ignore
    req.org = { ...org, users: [{ users: { role } }] };
  }

  async use(req: Request, res: Response, next: NextFunction) {
    const auth = (req.headers.authorization ||
      req.headers.Authorization) as string;
    if (!auth) {
      res.status(HttpStatus.UNAUTHORIZED).json({ msg: 'No API Key found' });
      return;
    }
    try {
      let org: Organization & { subscription?: unknown };
      // an API key acts for the workspace, an OAuth token for its member
      let role: Role = 'SUPERADMIN';
      const isOAuthApp = auth.startsWith('pos_');

      // @ts-ignore
      req.isOAuthApp = isOAuthApp;

      if (isOAuthApp) {
        const authorization = await this._oauthService.getOrgByOAuthToken(auth);
        if (!authorization) {
          res
            .status(HttpStatus.UNAUTHORIZED)
            .json({ msg: 'Invalid OAuth token' });
          return;
        }

        org = authorization.organization;
        role = authorization.role;
        // The user who approved the OAuth app, so /me can show who is connected
        // @ts-ignore
        req.oauthUserId = authorization.userId;
      } else {
        org = await this._organizationService.getOrgByApiKey(auth);
        if (!org) {
          res
            .status(HttpStatus.UNAUTHORIZED)
            .json({ msg: 'Invalid API key' });
          return;
        }
      }

      // ViralGenHub: a workspace under 24 hours old with no channel cannot use
      // an API key yet (web OAuth logins, including MCP, are not affected).
      if (!isOAuthApp) {
        const gate = await this._newAccountGate.check(org as any);
        if (!gate.allowed) {
          res.status(HttpStatus.FORBIDDEN).json({
            msg: gate.msg,
            code: 'new_account_api_delay',
            availableAt: gate.availableAt.toISOString(),
          });
          return;
        }
      }

      // ViralGenHub: Free workspaces have no subscription row, and the Free plan
      // includes the Public API + MCP, capped per day below (no 'No subscription
      // found' for them).

      // Free plan: a small daily request allowance (paid plans: no cap)
      const quota = await consumePublicApiQuota(ioRedis, org);
      if (!quota.allowed) {
        res.setHeader('Retry-After', String(secondsUntilUtcMidnight()));
        res
          .status(HttpStatus.TOO_MANY_REQUESTS)
          .json({ msg: publicApiLimitMessage(quota.limit) });
        return;
      }

      this.setOrg(req, org, role);
      const includeDeleted =
        (req.headers['x-postiz-include-deleted'] as string)?.trim() === 'true';
      // @ts-ignore
      req.authOrgId = org.id;
      // @ts-ignore
      req.includeDeleted = includeDeleted;

      const overrideOrgId = (req.headers['x-postiz-org'] as string)?.trim();

      if (overrideOrgId) {
        if (
          isOAuthApp ||
          !(await this._organizationService.canUseSuperAdminApi(org.id))
        ) {
          res.status(HttpStatus.FORBIDDEN).json({ msg: 'Unauthorized' });
          return;
        }

        const overrideOrg =
          await this._organizationService.getOrgByIdWithSubscription(
            overrideOrgId
          );

        if (!overrideOrg || (overrideOrg.deletedAt && !includeDeleted)) {
          res
            .status(HttpStatus.NOT_FOUND)
            .json({ msg: 'Organization not found' });
          return;
        }

        this.setOrg(req, overrideOrg);

        this._logger.log(
          `Organization override performed by organization ${org.id}: acting as ${overrideOrg.id} on ${req.method} ${req.path}`
        );
      }
    } catch (err) {
      throw new HttpForbiddenException();
    }

    setSentryUserContext({
      // @ts-ignore
      orgId: req.org.id,
      // @ts-ignore
      paymentId: req.org.paymentId,
    });
    next();
  }
}
