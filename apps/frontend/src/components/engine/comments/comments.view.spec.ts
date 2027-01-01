import {
  channelLabel,
  platformName,
  waitsForYoutubeApproval,
} from './comments.view';

describe('comments view', () => {
  it('tells channels with the same name apart by platform', () => {
    expect(
      channelLabel({ name: 'Acme', providerIdentifier: 'instagram-standalone' })
    ).toBe('Acme (Instagram)');
    expect(platformName('youtube')).toBe('YouTube');
  });

  it('recognises the YouTube permission answer and nothing else', () => {
    expect(
      waitsForYoutubeApproval('youtube', 'insufficientPermissions')
    ).toBe(true);
    expect(
      waitsForYoutubeApproval('youtube', 'Insufficient Permissions')
    ).toBe(true);
    expect(waitsForYoutubeApproval('facebook', 'insufficientPermissions')).toBe(
      false
    );
    expect(waitsForYoutubeApproval('youtube', 'quotaExceeded')).toBe(false);
  });
});
