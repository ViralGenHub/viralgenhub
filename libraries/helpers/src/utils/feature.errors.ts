// Errors for a platform or a feature that is not switched on. The codes are
// documented on viralgenhub.com/developers: do not rename them.
export const FIRST_COMMENT_CODE = 'FIRST_COMMENT_NOT_AVAILABLE';
export const PLATFORM_CODE = 'PLATFORM_NOT_AVAILABLE';

const PAGE = 'https://viralgenhub.com/what-works';

export const firstCommentError = (identifier: string) =>
  `First comments and threads are not available on ${identifier}. Send one item in "value" for this channel. What works where: ${PAGE}`;

export const platformError = (identifier: string) =>
  `${identifier} cannot be connected on ViralGenHub at the moment. What works where: ${PAGE}`;

// The composer's warning before scheduling, from the /posts/valid answer.
// `never` has no way to send a second item at all; `untested` has code for it
// that has not been seen working. Both are empty when there is nothing to say.
export const firstCommentWarning = (
  channels: {
    name: string;
    identifier: string;
    firstCommentUnsupported?: boolean;
    firstCommentImpossible?: boolean;
  }[]
) => {
  const label = (c: { name: string; identifier: string }) => {
    const platform = c.identifier.split('-')[0];
    return `${platform.charAt(0).toUpperCase()}${platform.slice(1)} (${c.name})`;
  };
  return {
    never: channels.filter((c) => c.firstCommentImpossible).map(label),
    untested: channels
      .filter((c) => c.firstCommentUnsupported && !c.firstCommentImpossible)
      .map(label),
  };
};
