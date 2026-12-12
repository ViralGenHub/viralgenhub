import 'reflect-metadata';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
dayjs.extend(utc);

// the provider registry pulls in ESM-only crypto libs that are not under test
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({
  IntegrationManager: class {},
}));
jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }));
jest.mock('bcrypt', () => ({ hashSync: jest.fn(), compareSync: jest.fn() }));

import { agentGuardConfig, contentHash, normaliseText } from './agent.guards';
import { PostsService } from './posts.service';

describe('agent guard helpers', () => {
  afterEach(() => {
    delete process.env.AGENT_MIN_SLOT_GAP_MINUTES;
    delete process.env.DUPLICATE_CONTENT_DAYS;
    delete process.env.AGENT_DAILY_CAP_PER_CHANNEL;
  });

  it('defaults everything to off', () => {
    expect(agentGuardConfig()).toEqual({
      minSlotGapMinutes: 0,
      duplicateContentDays: 0,
      dailyCapPerChannel: 0,
    });
  });

  it('ignores junk and negative env values', () => {
    process.env.AGENT_MIN_SLOT_GAP_MINUTES = 'abc';
    process.env.DUPLICATE_CONTENT_DAYS = '-3';
    expect(agentGuardConfig().minSlotGapMinutes).toBe(0);
    expect(agentGuardConfig().duplicateContentDays).toBe(0);
  });

  it('normalises html, case, punctuation and spacing before hashing', () => {
    expect(normaliseText('<p>Hello,  WORLD!</p>')).toBe('hello world');
    expect(contentHash('<p>Hello, world</p>')).toBe(
      contentHash('hello   WORLD!!')
    );
    expect(contentHash('hello world')).not.toBe(contentHash('hello mars'));
  });
});

describe('PostsService.createPost guards', () => {
  const when = '2030-01-01T10:00:00';
  const body = (type = 'schedule', content = '<p>Hi there</p>') =>
    ({
      type,
      date: when,
      tags: [],
      posts: [
        {
          integration: { id: 'int1' },
          group: 'g1',
          settings: { __type: 'x' },
          value: [{ content, image: [] }],
        },
      ],
    } as any);

  const make = (repo: any) => {
    const svc = new (PostsService as any)(
      repo,
      { getSocialIntegration: () => undefined },
      {},
      {},
      { convertTextToShortLinks: async (_o: string, m: string[]) => m },
      {},
      {},
      {},
      {}
    ) as PostsService;
    (svc as any).startWorkflow = async () => undefined;
    return svc;
  };
  const repo = (over: any = {}) => ({
    findPostsNear: jest.fn().mockResolvedValue(null),
    findRecentContent: jest.fn().mockResolvedValue([]),
    countAgentPosts: jest.fn().mockResolvedValue(0),
    createOrUpdatePost: jest
      .fn()
      .mockResolvedValue({ posts: [{ id: 'p1', state: 'QUEUE' }] }),
    ...over,
  });
  afterEach(() => {
    delete process.env.AGENT_MIN_SLOT_GAP_MINUTES;
    delete process.env.DUPLICATE_CONTENT_DAYS;
    delete process.env.AGENT_DAILY_CAP_PER_CHANNEL;
  });

  it('queries nothing and creates the post when all guards are off', async () => {
    const r = repo();
    const out = await make(r).createPost('org', body(), 'API');
    expect(out).toEqual([{ postId: 'p1', integration: 'int1' }]);
    expect(r.findPostsNear).not.toHaveBeenCalled();
    expect(r.findRecentContent).not.toHaveBeenCalled();
    expect(r.countAgentPosts).not.toHaveBeenCalled();
  });

  it('refuses with 409 when another post is inside the gap', async () => {
    process.env.AGENT_MIN_SLOT_GAP_MINUTES = '30';
    const r = repo({ findPostsNear: jest.fn().mockResolvedValue({ id: 'x' }) });
    await expect(
      make(r).createPost('org', body(), 'MCP')
    ).rejects.toMatchObject({ status: 409 });
    expect(r.createOrUpdatePost).not.toHaveBeenCalled();
    expect(r.findPostsNear.mock.calls[0][3]).toBe(30);
  });

  it('does not apply guards to drafts', async () => {
    process.env.AGENT_MIN_SLOT_GAP_MINUTES = '30';
    const r = repo({ findPostsNear: jest.fn().mockResolvedValue({ id: 'x' }) });
    await make(r).createPost('org', body('draft'), 'API');
    expect(r.createOrUpdatePost).toHaveBeenCalled();
  });

  it('refuses a duplicate text on the same channel, ignoring tags and case', async () => {
    process.env.DUPLICATE_CONTENT_DAYS = '7';
    const r = repo({
      findRecentContent: jest
        .fn()
        .mockResolvedValue([{ content: '<p>HI THERE!</p>' }]),
    });
    await expect(
      make(r).createPost('org', body(), 'API')
    ).rejects.toMatchObject({ status: 409 });
  });

  it('allows different text', async () => {
    process.env.DUPLICATE_CONTENT_DAYS = '7';
    const r = repo({
      findRecentContent: jest.fn().mockResolvedValue([{ content: 'other' }]),
    });
    await make(r).createPost('org', body(), 'API');
    expect(r.createOrUpdatePost).toHaveBeenCalled();
  });

  it('enforces the daily cap for API/MCP but not for web posts', async () => {
    process.env.AGENT_DAILY_CAP_PER_CHANNEL = '3';
    const r = repo({ countAgentPosts: jest.fn().mockResolvedValue(3) });
    await expect(
      make(r).createPost('org', body(), 'API')
    ).rejects.toMatchObject({ status: 409 });
    await make(r).createPost('org', body(), 'WEB');
    expect(r.createOrUpdatePost).toHaveBeenCalledTimes(1);
  });

  it('allows a post under the cap', async () => {
    process.env.AGENT_DAILY_CAP_PER_CHANNEL = '3';
    const r = repo({ countAgentPosts: jest.fn().mockResolvedValue(2) });
    await make(r).createPost('org', body(), 'MCP');
    expect(r.createOrUpdatePost).toHaveBeenCalled();
  });
});
