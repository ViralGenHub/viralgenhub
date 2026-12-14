import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { Organization, User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { SecurityService } from '@gitroom/nestjs-libraries/database/prisma/security/security.service';
import { RequireStepUp } from '@gitroom/backend/services/auth/step.up.guard';

// Security phase B5a: the Security tab of Settings. Every route here acts on
// the signed-in person's own account, so none of them works while a platform
// admin is impersonating someone (they must not be able to change another
// person's sign-in).
@ApiTags('Security')
@Controller('/security')
export class SecurityController {
  constructor(private _securityService: SecurityService) {}

  private noImpersonation(req: Request) {
    if (req.cookies?.impersonate || req.headers?.impersonate) {
      throw new HttpException(
        'Not available while impersonating another account',
        403
      );
    }
  }

  private key(req: Request) {
    // @ts-ignore set by the auth middleware
    return req.sessionKey as string | undefined;
  }

  @Get('/status')
  async status(
    @GetUserFromRequest() user: User,
    @GetOrgFromRequest() org: Organization
  ) {
    const status = await this._securityService.status(user.id);
    const policy = await this._securityService.policyFor(
      {
        id: user.id,
        isSuperAdmin: user.isSuperAdmin,
        twoFactorEnabledAt: user.twoFactorEnabledAt,
      },
      org
    );
    // @ts-ignore
    const role = org?.users?.[0]?.role as string | undefined;
    return {
      ...status,
      policy: {
        reason: policy.reason,
        satisfied: policy.satisfied,
        blocked: policy.blocked,
        forceSetup: policy.forceSetup,
        graceDaysLeft: policy.graceDaysLeft,
        graceEndsAt: policy.graceEndsAt,
      },
      workspace: {
        requireTwoFactorSince: org?.requireTwoFactorSince ?? null,
        canManage: role === 'SUPERADMIN' || role === 'ADMIN',
      },
    };
  }

  // ---- authenticator app -------------------------------------------------------
  @Post('/totp/begin')
  beginTotp(@GetUserFromRequest() user: User, @Req() req: Request) {
    this.noImpersonation(req);
    return this._securityService.beginTotpSetup(user.id);
  }

  @Post('/totp/confirm')
  async confirmTotp(
    @GetUserFromRequest() user: User,
    @Body('code') code: string,
    @Req() req: Request
  ) {
    this.noImpersonation(req);
    const result = await this._securityService.confirmTotpSetup(
      user.id,
      String(code || '')
    );
    const key = this.key(req);
    if (key) {
      await this._securityService.markStepUp(key);
    }
    return result;
  }

  // the password and a current code asked for here are the step-up; accounts
  // with no password (social sign-in) rely on a recent sign-in or step-up
  @Post('/totp/disable')
  async disableTotp(
    @GetUserFromRequest() user: User,
    @Body()
    body: { password?: string; code?: string; recoveryCode?: string },
    @Req() req: Request
  ) {
    this.noImpersonation(req);
    return this._securityService.disableTotp(
      user.id,
      {
        password: body?.password,
        code: body?.code,
        recoveryCode: body?.recoveryCode,
      },
      Date.now(),
      await this._securityService.isStepUpFresh(this.key(req))
    );
  }

  @RequireStepUp()
  @Post('/recovery-codes/regenerate')
  regenerateRecoveryCodes(@GetUserFromRequest() user: User, @Req() req: Request) {
    this.noImpersonation(req);
    return this._securityService.regenerateRecoveryCodes(user.id);
  }

  // ---- passkeys --------------------------------------------------------------------
  @Post('/passkeys/options')
  passkeyOptions(@GetUserFromRequest() user: User, @Req() req: Request) {
    this.noImpersonation(req);
    return this._securityService.passkeyRegistrationOptions(user.id);
  }

  @Post('/passkeys/verify')
  async passkeyVerify(
    @GetUserFromRequest() user: User,
    @Body() body: { challengeId: string; response: any; name?: string },
    @Req() req: Request
  ) {
    this.noImpersonation(req);
    const created = await this._securityService.passkeyRegistrationVerify(
      user.id,
      body?.challengeId,
      body?.response,
      body?.name || ''
    );
    const key = this.key(req);
    if (key) {
      await this._securityService.markStepUp(key);
    }
    return created;
  }

  @RequireStepUp()
  @Delete('/passkeys/:id')
  removePasskey(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Req() req: Request
  ) {
    this.noImpersonation(req);
    return this._securityService.removePasskey(user.id, id);
  }

  // ---- sessions --------------------------------------------------------------------
  @Get('/sessions')
  sessions(@GetUserFromRequest() user: User, @Req() req: Request) {
    return this._securityService.listSessions(user.id, this.key(req));
  }

  @Post('/sessions/revoke-others')
  revokeOthers(@GetUserFromRequest() user: User, @Req() req: Request) {
    this.noImpersonation(req);
    return this._securityService.revokeOtherSessions(user.id, this.key(req));
  }

  @Delete('/sessions/:id')
  async revokeSession(
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Req() req: Request
  ) {
    this.noImpersonation(req);
    if (id === this.key(req)) {
      throw new HttpException('Use Log out for this session', 400);
    }
    return this._securityService.revokeSession(user.id, id);
  }

  // ---- step-up -------------------------------------------------------------------
  @Post('/step-up/passkey-options')
  stepUpPasskeyOptions(@GetUserFromRequest() user: User) {
    return this._securityService.passkeyAuthOptions(user.id);
  }

  @Post('/step-up')
  async stepUp(
    @GetUserFromRequest() user: User,
    @Body()
    body: {
      password?: string;
      code?: string;
      recoveryCode?: string;
      passkey?: { challengeId: string; response: any };
    },
    @Req() req: Request
  ) {
    this.noImpersonation(req);
    const key = this.key(req);
    if (!key) {
      throw new HttpException('No session', 403);
    }
    let ok = false;
    if (body?.passkey) {
      await this._securityService.passkeyAuthVerify(
        body.passkey.challengeId,
        body.passkey.response,
        user.id
      );
      ok = true;
    } else {
      ok = await this._securityService.verifyForStepUp(user.id, {
        password: body?.password,
        code: body?.code,
        recoveryCode: body?.recoveryCode,
      });
    }
    if (!ok) {
      throw new HttpException('That did not match. Try again.', 400);
    }
    await this._securityService.markStepUp(key);
    return { ok: true };
  }

  // ---- workspace requirement ------------------------------------------------------
  @Post('/workspace/require-two-factor')
  async requireTwoFactor(
    @GetOrgFromRequest() org: Organization,
    @Body('enabled') enabled: boolean,
    @Req() req: Request
  ) {
    this.noImpersonation(req);
    // @ts-ignore
    const role = org?.users?.[0]?.role as string | undefined;
    if (role !== 'SUPERADMIN' && role !== 'ADMIN') {
      throw new HttpException('Only an Owner or Admin can change this', 403);
    }
    return this._securityService.setOrgRequirement(org.id, !!enabled);
  }
}
