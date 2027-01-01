// Jest config for libraries/nestjs-libraries (the root jest.config.ts needs
// @nx/jest, which this repo does not install).
//
//   pnpm run test:nestjs-libraries
//
// Needs the generated Prisma client first (the specs import enums and types
// from @prisma/client):  pnpm run prisma-generate
// It is not part of the specs' job to hit a database; nothing connects.
const path = require('path');

const root = path.resolve(__dirname, '../..');

module.exports = {
  rootDir: root,
  testEnvironment: 'node',
  // a fresh worker per spec file: a module one spec mocks must not break the next
  workerIdleMemoryLimit: '1MB',
  // only the specs that run without a database or network
  testMatch: [
    '<rootDir>/libraries/nestjs-libraries/src/**/*.spec.ts',
    '<rootDir>/libraries/helpers/src/auth/token.encryption.spec.ts',
    '<rootDir>/libraries/helpers/src/auth/purpose.tokens.spec.ts',
    '<rootDir>/libraries/helpers/src/auth/two.factor.spec.ts',
    '<rootDir>/libraries/helpers/src/auth/two.factor.nudge.spec.ts',
    '<rootDir>/libraries/helpers/src/utils/custom.fetch.func.spec.ts',
    '<rootDir>/libraries/helpers/src/utils/early.access.intent.spec.ts',
    '<rootDir>/libraries/helpers/src/utils/feature.errors.spec.ts',
    '<rootDir>/libraries/helpers/src/utils/platform.status.spec.ts',
    '<rootDir>/libraries/helpers/src/utils/workspace.roles.spec.ts',
    '<rootDir>/libraries/helpers/src/utils/whats.new.spec.ts',
    '<rootDir>/libraries/helpers/src/utils/browser.extension.spec.ts',
    '<rootDir>/libraries/helpers/src/utils/array.items.limit.spec.ts',
    '<rootDir>/libraries/helpers/src/utils/reddit.preview.sanitize.spec.ts',
    '<rootDir>/libraries/helpers/src/utils/sanitize.post.content.spec.ts',
    '<rootDir>/apps/frontend/src/components/engine/**/*.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/users.controller.*.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/public.controller.*.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/no.auth.integrations.controller.*.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/integrations.controller.*.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/copilot.controller.*.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/posts.controller.*.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/media.controller.*.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/webhooks.controller.*.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/auth.controller.*.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/admin.controller.*.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/admin.insights.controller.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/results.controller.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/ideas.controller.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/idea.workspaces.controller.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/integrations.controller.function.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/comments.controller.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/brand.voice.controller.spec.ts',
    '<rootDir>/apps/backend/src/api/routes/page.tidy.controller.spec.ts',
    '<rootDir>/apps/backend/src/public-api/routes/v1/*.spec.ts',
    '<rootDir>/apps/backend/src/services/auth/permissions/*.spec.ts',
    '<rootDir>/apps/backend/src/services/auth/providers/apple.provider.spec.ts',
    '<rootDir>/apps/backend/src/services/auth/auth.service.*.spec.ts',
    '<rootDir>/apps/backend/src/services/auth/auth.middleware.*.spec.ts',
    '<rootDir>/apps/backend/src/services/auth/step.up.guard.spec.ts',
  ],
  // otplib 13 pulls in ESM-only @scure/@noble packages (a plain `require` in
  // the backend on Node 22.12+, but jest needs them compiled to commonjs)
  transformIgnorePatterns: [
    '/node_modules/(?!(@scure|@noble|@otplib|otplib)/)',
  ],
  transform: {
    '^.+\\.m?js$': [
      'ts-jest',
      {
        tsconfig: {
          allowJs: true,
          isolatedModules: true,
          module: 'commonjs',
          target: 'es2021',
          esModuleInterop: true,
        },
      },
    ],
    '^.+\\.ts$': [
      'ts-jest',
      {
        // no type-check (fast); the type-check is the apps' tsc build
        tsconfig: {
          isolatedModules: true,
          module: 'commonjs',
          target: 'es2021',
          esModuleInterop: true,
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          baseUrl: root,
        },
      },
    ],
  },
  // tsconfig.base.json "paths"
  moduleNameMapper: {
    '^@gitroom/nestjs-libraries/(.*)$':
      '<rootDir>/libraries/nestjs-libraries/src/$1',
    '^@gitroom/helpers/(.*)$': '<rootDir>/libraries/helpers/src/$1',
    '^@gitroom/backend/(.*)$': '<rootDir>/apps/backend/src/$1',
    '^@gitroom/orchestrator/(.*)$': '<rootDir>/apps/orchestrator/src/$1',
    '^@gitroom/react/(.*)$':
      '<rootDir>/libraries/react-shared-libraries/src/$1',
    '^@gitroom/plugins/(.*)$': '<rootDir>/libraries/plugins/src/$1',
    // ESM-only dependency tree (jsdom); see the stub for why
    '^isomorphic-dompurify$':
      '<rootDir>/libraries/nestjs-libraries/test/dompurify.stub.js',
    // Local runs only: a Prisma client generated OUTSIDE node_modules (see
    // README note above), e.g. when node_modules is a shared symlink.
    ...(process.env.PRISMA_CLIENT_DIR
      ? { '^\\.prisma/client/(.*)$': process.env.PRISMA_CLIENT_DIR + '/$1' }
      : {}),
  },
};
