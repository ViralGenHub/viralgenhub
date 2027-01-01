import { initializeSentry } from '@gitroom/nestjs-libraries/sentry/initialize.sentry';
initializeSentry('backend', true);
import compression from 'compression';

import { loadSwagger } from '@gitroom/helpers/swagger/load.swagger';
import { json } from 'express';
import { Runtime } from '@temporalio/worker';
Runtime.install({ shutdownSignals: [] });

process.env.TZ = 'UTC';

import cookieParser from 'cookie-parser';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

import { SubscriptionExceptionFilter } from '@gitroom/backend/services/auth/permissions/subscription.exception';
import { PostValidationExceptionFilter } from '@gitroom/backend/api/routes/posts.validation.exception';
import { HttpExceptionFilter } from '@gitroom/nestjs-libraries/services/exception.filter';
import { ConfigurationChecker } from '@gitroom/helpers/configuration/configuration.checker';
import { startMcp } from '@gitroom/nestjs-libraries/chat/start.mcp';
import { hasMoreArrayItemsThan } from '@gitroom/helpers/utils/array.items.limit';

async function start() {
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    cors: {
      ...(!process.env.NOT_SECURED ? { credentials: true } : {}),
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'auth',
        'showorg',
        'impersonate',
        'x-postiz-org',
        'x-postiz-include-deleted',
        'x-turnstile-token',
        'x-copilotkit-runtime-client-gql-version',
      ],
      exposedHeaders: [
        'reload',
        'onboarding',
        'activate',
        'x-copilotkit-runtime-client-gql-version',
        ...(process.env.NOT_SECURED ? ['auth', 'showorg', 'impersonate'] : []),
      ],
      origin: [
        process.env.FRONTEND_URL,
        // Local dev tools (MCP inspector) only; never a credentialed origin in production
        ...(process.env.NODE_ENV !== 'production'
          ? ['http://localhost:6274']
          : []),
        ...(process.env.MAIN_URL ? [process.env.MAIN_URL] : []),
        // Optional: the Canva app calls the public API from its iframe origin
        // (browsers send it lowercase, e.g. https://app-aabbcc.canva-apps.com)
        ...(process.env.CANVA_APP_ORIGIN
          ? [
              process.env.CANVA_APP_ORIGIN.trim()
                .replace(/\/+$/, '')
                .toLowerCase(),
            ]
          : []),
      ],
    },
  });

  // Do not advertise the framework (Express adds X-Powered-By by default).
  (app.getHttpAdapter().getInstance() as any).disable('x-powered-by');

  // Baseline security headers (helmet is not a dependency). No CSP: it would
  // break the app's inline scripts and embeds.
  app.use((req: any, res: any, next: any) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()'
    );
    next();
  });

  await startMcp(app);

  // one proxy hop (the nginx in the image) in front of the backend: req.ip is
  // the single X-Forwarded-For entry nginx sets, never a client-supplied one
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      // drop body/query fields no DTO declares; not forbidNonWhitelisted, so
      // an older frontend sending an extra field is trimmed, not rejected
      whitelist: true,
    })
  );

  app.use(['/copilot/{*splat}', '/posts'], (req: any, res: any, next: any) => {
    json({ limit: '50mb' })(req, res, next);
  });

  // Refused before CopilotKit validates it, see MAX_REQUEST_ARRAY_ITEMS.
  // Attachments are strings and don't count.
  app.use('/copilot/{*splat}', (req: any, res: any, next: any) => {
    if (hasMoreArrayItemsThan(req.body)) {
      return res.status(413).json({ message: 'Too many items in the request' });
    }
    next();
  });

  app.use(cookieParser());
  app.use(compression());
  app.useGlobalFilters(new SubscriptionExceptionFilter());
  app.useGlobalFilters(new PostValidationExceptionFilter());
  app.useGlobalFilters(new HttpExceptionFilter());

  loadSwagger(app);

  const port = process.env.PORT || 3000;

  try {
    await app.listen(port);
    console.log('Backend started successfully on port ' + port);

    checkConfiguration(); // Do this last, so that users will see obvious issues at the end of the startup log without having to scroll up.

    Logger.log(`🚀 Backend is running on: http://localhost:${port}`);
  } catch (e) {
    Logger.error(`Backend failed to start on port ${port}`, e);
  }
}

function checkConfiguration() {
  const checker = new ConfigurationChecker();
  checker.readEnvFromProcess();
  checker.check();

  if (checker.hasIssues()) {
    for (const issue of checker.getIssues()) {
      Logger.warn(issue, 'Configuration issue');
    }

    Logger.warn('Configuration issues found: ' + checker.getIssuesCount());
  } else {
    Logger.log('Configuration check completed without any issues');
  }
}

start();
