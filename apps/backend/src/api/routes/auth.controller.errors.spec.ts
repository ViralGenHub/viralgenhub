import 'reflect-metadata';
jest.mock('@gitroom/nestjs-libraries/throttler/throttler.provider', () => ({
  ThrottlerRealIpGuard: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/security/turnstile.guard', () => ({
  TurnstileGuard: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/security/disposable-email.guard', () => ({
  DisposableEmailGuard: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto', () => ({
  CreateOrgUserDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/auth/login.user.dto', () => ({
  LoginUserDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/backend/services/auth/auth.service', () => ({
  AuthService: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/auth/forgot-return.password.dto', () => ({
  ForgotReturnPasswordDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/auth/forgot.password.dto', () => ({
  ForgotPasswordDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/auth/resend-activation.dto', () => ({
  ResendActivationDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/helpers/subdomain/subdomain.management', () => ({
  getCookieUrlFromDomain: class {
    catch() {}
  },
}));
jest.mock('@gitroom/backend/services/auth/auth.middleware', () => ({
  setAuth: () => () => undefined,
  setDeviceCookie: () => () => undefined,
  setTrustCookie: () => () => undefined,
}));
jest.mock('@gitroom/backend/services/auth/auth.service', () => ({
  LoginOutcome: class {
    catch() {}
  },
  SessionMeta: class {
    catch() {}
  },
}));
jest.mock('@gitroom/helpers/auth/two.factor', () => ({
  countryFromHeaders: () => null,
}));
jest.mock('@gitroom/nestjs-libraries/services/email.service', () => ({
  EmailService: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/user/client.ip', () => ({
  ClientIp: () => () => undefined,
}));
jest.mock('@gitroom/nestjs-libraries/user/user.agent', () => ({
  UserAgent: () => () => undefined,
}));
jest.mock('@gitroom/nestjs-libraries/services/make.secure.id', () => ({
  makeSecureId: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/integrations/social/farcaster.provider', () => ({
  FarcasterProvider: class {
    catch() {}
  },
}));

import { AuthController } from './auth.controller';

describe('register and login errors', () => {
  it.each(['register', 'login'] as const)(
    '%s answers with text/plain, never HTML',
    async (route) => {
      const res: any = {};
      res.status = jest.fn(() => res);
      res.type = jest.fn(() => res);
      res.send = jest.fn(() => res);
      const controller = new AuthController(
        {
          getOrgFromCookie: () => false,
          routeAuth: async () => {
            throw new Error('<img src=x>');
          },
        } as any,
        {} as any
      );
      await controller[route](
        { cookies: {}, headers: {} } as any,
        { provider: 'LOCAL' } as any,
        res,
        '203.0.113.9',
        'ua'
      );
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.type).toHaveBeenCalledWith('text/plain');
      expect(res.send).toHaveBeenCalledWith('<img src=x>');
    }
  );
});
