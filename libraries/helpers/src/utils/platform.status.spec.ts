import {
  awaitingApprovalBy,
  connectableTiles,
  mastodonTarget,
  mergeMastodonTiles,
  orderPlatforms,
} from './platform.status';

describe('awaitingApprovalBy', () => {
  it('names the platform for the ones still waiting on approval', () => {
    expect(awaitingApprovalBy('pinterest')).toBe('Pinterest');
    expect(awaitingApprovalBy('instagram-standalone')).toBe('Instagram');
    expect(awaitingApprovalBy('linkedin-page')).toBe('LinkedIn');
    expect(awaitingApprovalBy('reddit')).toBe('Reddit');
    expect(awaitingApprovalBy('tiktok')).toBe('TikTok');
  });

  it('is empty for launched platforms and for ones that wait on nobody', () => {
    for (const id of ['youtube', 'facebook', 'instagram', 'threads', 'whop', 'vk', 'medium', 'toString']) {
      expect(awaitingApprovalBy(id)).toBeUndefined();
    }
  });
});

const tiles = (...ids: string[]) =>
  ids.map((identifier) => ({ identifier, name: identifier }));

describe('orderPlatforms', () => {
  it('puts the most used first and keeps the rest as sent', () => {
    expect(
      orderPlatforms(
        tiles('reddit', 'mastodon', 'x', 'pinterest', 'youtube', 'facebook')
      ).map((p) => p.identifier)
    ).toEqual([
      'facebook',
      'youtube',
      'x',
      'mastodon',
      'reddit',
      'pinterest',
    ]);
  });
});

describe('connectableTiles', () => {
  it('leaves out what this workspace cannot connect', () => {
    expect(
      connectableTiles([
        { id: 'open' },
        { id: 'tester', preview: true, testerAccess: true },
        { id: 'locked', preview: true, testerAccess: false },
        { id: 'soon', preview: true, comingSoon: true },
      ] as any[]).map((p: any) => p.id)
    ).toEqual(['open', 'tester']);
  });
});

describe('Mastodon', () => {
  it('shows one tile that asks for the server when both can be used', () => {
    expect(mergeMastodonTiles(tiles('x', 'mastodon', 'mastodon-custom'))).toEqual(
      [
        { identifier: 'x', name: 'x' },
        { identifier: 'mastodon', name: 'mastodon', askServer: true },
      ]
    );
  });

  it('keeps a lone provider, named Mastodon', () => {
    expect(mergeMastodonTiles(tiles('mastodon'))).toEqual(tiles('mastodon'));
    expect(mergeMastodonTiles(tiles('mastodon-custom'))).toEqual([
      { identifier: 'mastodon-custom', name: 'Mastodon' },
    ]);
  });

  it.each(['', ' https://mastodon.social/ ', 'Mastodon.Social/@me'])(
    'connects %p as the default server',
    (input) => {
      expect(mastodonTarget(input)).toEqual({ identifier: 'mastodon' });
    }
  );

  it.each(['fosstodon.org', 'https://mastodon.social.example.com'])(
    'connects %p as another server',
    (input) => {
      expect(mastodonTarget(input)).toEqual({
        identifier: 'mastodon-custom',
        url: input,
      });
    }
  );
});
