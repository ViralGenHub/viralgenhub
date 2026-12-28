// Test helper (not a spec): two workspaces with one Facebook Page each.
import { CommentsRepository } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.repository';
import { BrandVoiceRepository } from '@gitroom/nestjs-libraries/database/prisma/brand-voice/brand.voice.repository';
import { BrandVoiceService } from '@gitroom/nestjs-libraries/database/prisma/brand-voice/brand.voice.service';
import { fakeTable, repo } from '@gitroom/nestjs-libraries/database/prisma/comments/comments.test.fakes';

export const NOW = new Date();
export const ago = (hours: number) => new Date(Date.now() - hours * 3600000);

export const world = () => {
  const integration = (id: string, org: string, extra: object = {}) => ({
    id,
    organizationId: org,
    name: id,
    picture: null,
    providerIdentifier: 'facebook',
    internalId: `page-${org}`,
    profile: null,
    token: `token-${org}`,
    tokenExpiration: new Date(Date.now() + 86400000),
    disabled: false,
    inBetweenSteps: false,
    deletedAt: null,
    ...extra,
  });
  const integrations = fakeTable([integration('i1', 'o1'), integration('i2', 'o2')]);
  const post = (id: string, org: string, integrationId: string) => ({
    id,
    organizationId: org,
    integrationId,
    releaseId: `rel-${id}`,
    releaseURL: 'https://facebook.com/x',
    title: null,
    content: '<p>Saturn has 292 known moons.</p>',
    settings: null,
    state: 'PUBLISHED',
    deletedAt: null,
    parentPostId: null,
    publishDate: ago(24),
  });
  const posts = fakeTable([post('p1', 'o1', 'i1'), post('p2', 'o2', 'i2')]);
  const items = fakeTable([], [['integrationId', 'externalId']]);
  const sends = fakeTable([], [['dedupeKey']]);
  const usage = fakeTable([], [['organizationId', 'month']]);
  const channels = fakeTable([], [['integrationId']]);
  const organizations = fakeTable([
    { id: 'o1', subscription: { subscriptionTier: 'ULTIMATE', deletedAt: null } },
    { id: 'o2', subscription: { subscriptionTier: 'PRO', deletedAt: null } },
  ]);
  const repository = new CommentsRepository(
    repo('commentItem', items),
    repo('commentSend', sends),
    repo('post', posts),
    repo('integration', integrations),
    repo('commentUsage', usage),
    repo('commentChannel', channels),
    repo('organization', organizations)
  );
  const integrationService: any = {
    getIntegrationById: jest.fn(async (org: string, id: string) =>
      integrations.delegate.findFirst({ where: { organizationId: org, id } })
    ),
  };
  const refresh: any = { refresh: jest.fn() };
  const brands = fakeTable([], [['organizationId']]);
  const brandService = new BrandVoiceService(new BrandVoiceRepository(repo('brandVoice', brands)));
  return { repository, integrationService, refresh, integrations, posts, items, sends, usage, channels, organizations, brands, brandService };
};

export const comment = (over: Record<string, any> = {}) => ({
  id: 'k1',
  organizationId: 'o1',
  integrationId: 'i1',
  postId: 'p1',
  externalId: 'c1',
  threadId: 'c1',
  authorName: 'A',
  authorKey: 'h',
  text: 'How many moons?',
  isOurs: false,
  category: 'question',
  liked: false,
  commentedAt: ago(1),
  createdAt: ago(1),
  autoCheckedAt: null,
  ...over,
});

export const fbComment = (id: string, message: string, over: Record<string, any> = {}) => ({
  id,
  message,
  from: { id: 'u1', name: 'Viewer' },
  created_time: ago(1).toISOString(),
  ...over,
});

// Both model calls, answered from one description of what the model "thinks".
export const fakeModel = (answer: Record<string, any>) => ({
  sort: jest.fn(async (..._args: any[]) => ({
    category: answer.category,
    needs_answer: answer.needs_answer ?? true,
    answered_by_other_viewer: answer.answered_by_other_viewer,
    translation: answer.translation,
    language: answer.language,
  })),
  draft: jest.fn(async (..._args: any[]) => ({
    category: answer.draft_category || answer.category,
    answerable_from_post: answer.answerable_from_post,
    reply: answer.reply,
  })),
});
