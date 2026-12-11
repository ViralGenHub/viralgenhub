import { awaitingApprovalBy } from './platform.status';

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
