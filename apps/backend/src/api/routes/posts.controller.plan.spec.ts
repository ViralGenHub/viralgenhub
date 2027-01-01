import 'reflect-metadata';
jest.mock('@gitroom/nestjs-libraries/ai/ai.config', () => ({
  aiTextEnabled: class {
    catch() {}
  },
  copilotServiceAdapter: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/user/org.from.request', () => ({
  GetOrgFromRequest: () => () => undefined,
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({
  SubscriptionService: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/chat/mastra.service', () => ({
  MastraService: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({
  PostsService: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/posts/get.posts.dto', () => ({
  GetPostsDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/posts/get.posts.list.dto', () => ({
  GetPostsListDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/generator/generator.dto', () => ({
  GeneratorDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/generator/create.generated.posts.dto', () => ({
  CreateGeneratedPostsDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/agent/agent.graph.service', () => ({
  AgentGraphService: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/user/user.from.request', () => ({
  GetUserFromRequest: () => () => undefined,
}));
jest.mock('@gitroom/nestjs-libraries/short-linking/short.link.service', () => ({
  ShortLinkService: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/posts/create.tag.dto', () => ({
  CreateTagDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/backend/api/routes/posts.validation.exception', () => ({
  PostValidationException: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/dtos/comments/add.comment.dto', () => ({
  CreatePublicCommentDto: class {
    catch() {}
  },
  ResolveCommentDto: class {
    catch() {}
  },
}));
jest.mock('@gitroom/nestjs-libraries/user/client.ip', () => ({
  ClientIp: () => () => undefined,
}));
jest.mock('@copilotkit/runtime', () => ({
  CopilotRuntime: class {},
  copilotRuntimeNodeHttpEndpoint: jest.fn(),
}));
jest.mock('@ag-ui/mastra', () => ({ MastraAgent: class {} }));
jest.mock('@mastra/core/di', () => ({ RequestContext: class {} }));

import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CHECK_POLICIES_KEY } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import { CopilotController } from './copilot.controller';
import { PostsController } from './posts.controller';
import { SeparatePostsDto } from '@gitroom/nestjs-libraries/dtos/posts/separate.posts.dto';

const ai = [['create', 'ai']];
const policies = (handler: Function) =>
  Reflect.getMetadata(CHECK_POLICIES_KEY, handler);

describe('AI routes ask for a plan with AI', () => {
  it('POST /copilot/chat', () => {
    expect(policies(CopilotController.prototype.chatAgent)).toEqual(ai);
  });

  it('POST /posts/separate-posts', () => {
    expect(policies(PostsController.prototype.separatePosts)).toEqual(ai);
  });

  it('POST /posts/separate-posts takes a bounded, typed body', () => {
    expect(
      Reflect.getMetadata(
        'design:paramtypes',
        PostsController.prototype,
        'separatePosts'
      )[1]
    ).toBe(SeparatePostsDto);
    const errors = (body: object) =>
      validateSync(plainToInstance(SeparatePostsDto, body)).map(
        (e) => e.property
      );
    expect(errors({ content: 'hello', len: '280' })).toEqual([]);
    expect(errors({ content: 'x'.repeat(100001), len: 280 })).toEqual([
      'content',
    ]);
    expect(errors({ content: ['a'], len: 0 })).toEqual(['content', 'len']);
  });
});
