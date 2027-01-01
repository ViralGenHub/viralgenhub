import { firstCommentWarning } from './feature.errors';

describe('firstCommentWarning', () => {
  it('separates platforms that cannot from ones not proven', () => {
    expect(
      firstCommentWarning([
        { name: 'A', identifier: 'x' },
        {
          name: 'B',
          identifier: 'tiktok',
          firstCommentUnsupported: true,
          firstCommentImpossible: true,
        },
        { name: 'C', identifier: 'mastodon', firstCommentUnsupported: true },
      ])
    ).toEqual({ never: ['Tiktok (B)'], untested: ['Mastodon (C)'] });
  });
});
