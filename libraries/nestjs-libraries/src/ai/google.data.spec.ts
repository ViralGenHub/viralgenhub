import {
  channelLabel,
  channelMentions,
  isGoogleData,
  showChannelNames,
  toolOutputForAi,
} from './google.data';

const list = (...channels: any[]) => toolOutputForAi('integrationList', { output: channels }).output;

describe('Google and YouTube data stays out of our AI provider', () => {
  it('knows the Google providers', () => {
    expect(['youtube', 'YouTube', 'gmb'].every(isGoogleData)).toBe(true);
    expect(['tiktok', 'facebook', '', null, undefined].some(isGoogleData)).toBe(false);
  });

  it('hides the name, handle and picture read from YouTube, and keeps the id', () => {
    const [yt, tt] = list(
      { id: 'a', name: 'Secret Channel', platform: 'youtube', picture: 'https://x/p.jpg', display: '@secret' },
      { id: 'b', name: 'My TikTok', platform: 'tiktok', picture: 'https://x/t.jpg', display: '@me' }
    );
    expect(JSON.stringify(yt)).not.toMatch(/secret|p\.jpg/i);
    expect(yt).toMatchObject({ id: 'a', name: 'YouTube channel 1', platform: 'youtube' });
    expect(tt).toEqual({ id: 'b', name: 'My TikTok', platform: 'tiktok', picture: 'https://x/t.jpg', display: '@me' });
  });

  it('tells several channels apart and keeps a name the customer typed', () => {
    expect(
      list(
        { id: 'a', name: 'One', platform: 'youtube' },
        { id: 'b', name: 'Cooking', nameIsCustom: true, platform: 'youtube' },
        { id: 'c', name: 'Three', platform: 'youtube' }
      ).map((c: any) => c.name)
    ).toEqual(['YouTube channel 1', 'Cooking', 'YouTube channel 3']);
  });

  it('hides the channel name on YouTube posts only, and drops ideas found on YouTube', () => {
    const { posts } = toolOutputForAi('postsListTool', {
      output: {
        posts: [
          { id: '1', platform: 'youtube', integrationName: 'Secret', content: 'mine' },
          { id: '2', platform: 'x', integrationName: 'Me', content: 'mine' },
        ],
      },
    }).output;
    expect(posts.map((p: any) => p.integrationName)).toEqual(['YouTube channel', 'Me']);
    expect(posts[0].content).toBe('mine');
    const { ideas } = toolOutputForAi('ideasList', {
      output: { ideas: [{ id: '1', sourcePlatform: 'youtube' }, { id: '2', sourcePlatform: 'bluesky' }, { id: '3', sourcePlatform: 'workspace' }] },
    }).output;
    expect(ideas.map((i: any) => i.id)).toEqual(['2']);
  });

  it('names a YouTube channel only by its platform in error messages', () => {
    expect(channelLabel('youtube', 'Secret')).toBe('YouTube channel');
    expect(channelLabel('tiktok', 'Me')).toBe('Me');
  });

  describe('in our own chat', () => {
    const channels = [
      { id: 'a1', name: 'Secret', identifier: 'youtube' },
      { id: 'b2', name: 'Secret', identifier: 'tiktok' },
    ];

    it('gives the assistant a code, and the user the real name', () => {
      const [yt] = toolOutputForAi(
        'integrationList',
        { output: [{ id: 'a1', name: 'Secret', platform: 'youtube' }] },
        true
      ).output;
      expect(yt.name).toBe('[channel:a1]');
      expect(showChannelNames(`Post to ${yt.name} at 10:00?`, channels)).toBe('Post to Secret at 10:00?');
    });

    it('never shows a code: unknown channel, or an answer still being written', () => {
      expect(showChannelNames('On [channel:zz].', channels)).toBe('On your channel.');
      expect(showChannelNames('On [channel:a', channels)).toBe('On ');
    });

    it('says which channel a typed name means, for Google channels only', () => {
      expect(channelMentions('post this on secret please', channels)).toEqual(['[channel:a1]']);
      expect(channelMentions('post this on TikTok', channels)).toEqual([]);
    });
  });

  it('leaves every other answer alone', () => {
    const answer = { output: { error: 'x' } };
    expect(toolOutputForAi('integrationList', answer)).toBe(answer);
    expect(toolOutputForAi('mediaListTool', answer)).toBe(answer);
    expect(toolOutputForAi('integrationList', undefined)).toBeUndefined();
  });
});
