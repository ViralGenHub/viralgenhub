// Errors for a platform or a feature that is not switched on. The codes are
// documented on viralgenhub.com/developers: do not rename them.
export const FIRST_COMMENT_CODE = 'FIRST_COMMENT_NOT_AVAILABLE';
export const PLATFORM_CODE = 'PLATFORM_NOT_AVAILABLE';

const PAGE = 'https://viralgenhub.com/what-works';

export const firstCommentError = (identifier: string) =>
  `First comments and threads are not available on ${identifier}. Send one item in "value" for this channel. What works where: ${PAGE}`;

export const platformError = (identifier: string) =>
  `${identifier} cannot be connected on ViralGenHub at the moment. What works where: ${PAGE}`;
