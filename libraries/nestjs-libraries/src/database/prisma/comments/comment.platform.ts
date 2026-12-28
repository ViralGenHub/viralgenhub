// Reading, replying to and liking comments through the official APIs. Plain
// fetch on purpose (not SocialAbstract.fetch): a write is never retried, so a
// reply cannot go out twice, and errors come back as PlatformError so the
// caller can stop the channel. No URL (it carries the token) is ever put in an
// error message or a log.

import { META_GRAPH_API_VERSION } from '@gitroom/nestjs-libraries/integrations/social/facebook.provider';

export const COMMENT_PROVIDERS = [
  'facebook',
  'instagram',
  'instagram-standalone',
  'youtube',
] as const;
export type CommentProvider = (typeof COMMENT_PROVIDERS)[number];

export const supportsComments = (provider: string): provider is CommentProvider =>
  (COMMENT_PROVIDERS as readonly string[]).includes(provider);

export interface RemoteComment {
  externalId: string;
  threadId: string;
  authorId: string | null;
  authorName: string | null;
  text: string;
  createdAt: Date;
  isOurs: boolean;
  liked: boolean;
}

export interface PlatformContext {
  provider: CommentProvider;
  token: string;
  // the channel's own account id on the platform, and its handle
  ownId: string;
  ownHandle?: string | null;
  fetch?: typeof fetch;
  // told before each call that costs platform quota
  onQuota?: (units: number) => Promise<unknown>;
}

export interface PlatformResult<T> {
  value: T;
  // the platform said we are close to a limit
  warning: string | null;
}

export class PlatformError extends Error {
  constructor(message: string, public readonly status = 0) {
    super(message);
    this.name = 'PlatformError';
  }
}

const MAX_PAGES = 5;
export const USAGE_WARNING_PERCENT = 80;

export const safeMessage = (value: unknown): string =>
  String(value || 'unknown platform error')
    .replace(/https?:\/\/\S+/g, '[link]')
    .replace(/[A-Za-z0-9_\-.]{30,}/g, '[removed]')
    .slice(0, 200);

// Meta reports how much of each rate limit is used in response headers.
export const usageWarning = (headers: Headers | undefined): string | null => {
  for (const name of [
    'x-app-usage',
    'x-page-usage',
    'x-business-use-case-usage',
  ]) {
    const raw = headers?.get?.(name);
    if (!raw) {
      continue;
    }
    const numbers = [
      ...raw.matchAll(
        /"(?:call_count|total_time|total_cputime)"\s*:\s*(\d+)/g
      ),
    ].map((m) => Number(m[1]));
    if (numbers.some((n) => n >= USAGE_WARNING_PERCENT)) {
      return `The platform reports ${Math.max(...numbers)}% of a rate limit used`;
    }
  }
  return null;
};

// Instagram stores "page token___user token".
const metaToken = (ctx: PlatformContext) => ctx.token.split('___')[0];

const call = async (
  ctx: PlatformContext,
  url: string,
  init?: RequestInit
): Promise<PlatformResult<any>> => {
  let response: Response;
  let body: any;
  // Meta tokens go in a header, never in the URL: error tracking records URLs
  const request =
    ctx.provider === 'youtube'
      ? init
      : {
          ...init,
          headers: {
            ...(init?.headers as Record<string, string>),
            Authorization: `Bearer ${metaToken(ctx)}`,
          },
        };
  try {
    response = await (ctx.fetch || fetch)(url, request);
    body = await response.json();
  } catch (e) {
    throw new PlatformError('The platform could not be reached');
  }
  if (!response.ok || body?.error) {
    throw new PlatformError(
      safeMessage(
        body?.error?.errors?.[0]?.reason || body?.error?.message || response.status
      ),
      response.status
    );
  }
  return { value: body, warning: usageWarning(response.headers) };
};

const metaHost = (provider: CommentProvider) =>
  provider === 'instagram-standalone'
    ? 'graph.instagram.com'
    : 'graph.facebook.com';

const metaUrl = (
  ctx: PlatformContext,
  path: string,
  params: Record<string, string> = {}
) =>
  `https://${metaHost(ctx.provider)}/${META_GRAPH_API_VERSION}/${path}${
    Object.keys(params).length ? `?${new URLSearchParams(params)}` : ''
  }`;

// paging.next is followed only when it points back at the same API host, and
// without the token Meta writes into it
const nextPage = (ctx: PlatformContext, next: unknown): string | null => {
  if (
    typeof next !== 'string' ||
    !next.startsWith(`https://${metaHost(ctx.provider)}/`)
  ) {
    return null;
  }
  const url = new URL(next);
  url.searchParams.delete('access_token');
  return url.toString();
};

const pages = async (ctx: PlatformContext, first: string) => {
  const items: any[] = [];
  let warning: string | null = null;
  let url: string | null = first;
  for (let i = 0; url && i < MAX_PAGES; i++) {
    const res: PlatformResult<any> = await call(ctx, url);
    items.push(...(res.value.data || []));
    warning = warning || res.warning;
    url = nextPage(ctx, res.value.paging?.next);
  }
  return { items, warning, truncated: !!url };
};

export interface CommentList {
  comments: RemoteComment[];
  warning: string | null;
  // true when there was more than we read: an answer may be missing from it
  truncated: boolean;
}

const listFacebook = async (
  ctx: PlatformContext,
  postId: string
): Promise<CommentList> => {
  const { items, warning, truncated } = await pages(
    ctx,
    metaUrl(ctx, `${encodeURIComponent(postId)}/comments`, {
      fields: 'id,message,from,created_time,parent{id},user_likes',
      filter: 'stream',
      order: 'chronological',
      limit: '100',
    })
  );
  return {
    warning,
    truncated,
    comments: items.map((c) => ({
      externalId: String(c.id),
      threadId: String(c.parent?.id || c.id),
      authorId: c.from?.id ? String(c.from.id) : null,
      authorName: c.from?.name || null,
      text: String(c.message || ''),
      createdAt: new Date(c.created_time),
      isOurs: c.from?.id === ctx.ownId,
      liked: !!c.user_likes,
    })),
  };
};

const listInstagram = async (
  ctx: PlatformContext,
  mediaId: string
): Promise<CommentList> => {
  const fields = 'id,text,timestamp,username,from';
  const { items, warning, truncated } = await pages(
    ctx,
    metaUrl(ctx, `${encodeURIComponent(mediaId)}/comments`, {
      fields: `${fields},replies.limit(50){${fields}}`,
      limit: '50',
    })
  );
  const handle = (ctx.ownHandle || '').replace(/^@/, '').toLowerCase();
  const one = (c: any, threadId: string): RemoteComment => {
    const username = c.from?.username || c.username || null;
    return {
      externalId: String(c.id),
      threadId,
      authorId: c.from?.id ? String(c.from.id) : username,
      authorName: username,
      text: String(c.text || ''),
      createdAt: new Date(c.timestamp),
      isOurs:
        c.from?.id === ctx.ownId ||
        (!!handle && String(username || '').toLowerCase() === handle),
      liked: false,
    };
  };
  return {
    warning,
    truncated: truncated || items.some((c) => !!c.replies?.paging?.next),
    comments: items.flatMap((c) => [
      one(c, String(c.id)),
      ...(c.replies?.data || []).map((r: any) => one(r, String(c.id))),
    ]),
  };
};

const YT = 'https://www.googleapis.com/youtube/v3';
const ytAuth = (ctx: PlatformContext) => ({
  Authorization: `Bearer ${ctx.token}`,
});

const youtubeComment = (
  ctx: PlatformContext,
  c: any,
  threadId: string
): RemoteComment => {
  const s = c.snippet || {};
  return {
    externalId: String(c.id),
    threadId,
    authorId: s.authorChannelId?.value || null,
    authorName: s.authorDisplayName || null,
    text: String(s.textOriginal || s.textDisplay || ''),
    createdAt: new Date(s.publishedAt),
    isOurs: s.authorChannelId?.value === ctx.ownId,
    liked: false,
  };
};

const listYoutube = async (
  ctx: PlatformContext,
  videoId: string
): Promise<CommentList> => {
  const comments: RemoteComment[] = [];
  let pageToken = '';
  let truncated = false;
  for (let i = 0; i < MAX_PAGES; i++) {
    // commentThreads.list and comments.list cost 1 unit each
    await ctx.onQuota?.(1);
    const res = await call(
      ctx,
      `${YT}/commentThreads?${new URLSearchParams({
        part: 'snippet,replies',
        videoId,
        maxResults: '100',
        order: 'time',
        textFormat: 'plainText',
        ...(pageToken ? { pageToken } : {}),
      })}`,
      { headers: ytAuth(ctx) }
    );
    for (const thread of res.value.items || []) {
      const top = thread.snippet?.topLevelComment;
      if (!top) {
        continue;
      }
      const id = String(top.id);
      comments.push(youtubeComment(ctx, top, id));
      let replies = thread.replies?.comments || [];
      // the thread only carries a few replies; read them all when there are more
      if ((thread.snippet.totalReplyCount || 0) > replies.length) {
        await ctx.onQuota?.(1);
        const all = await call(
          ctx,
          `${YT}/comments?${new URLSearchParams({
            part: 'snippet',
            parentId: id,
            maxResults: '100',
            textFormat: 'plainText',
          })}`,
          { headers: ytAuth(ctx) }
        );
        replies = all.value.items || [];
        truncated = truncated || !!all.value.nextPageToken;
      }
      comments.push(...replies.map((r: any) => youtubeComment(ctx, r, id)));
    }
    pageToken = res.value.nextPageToken || '';
    if (!pageToken) {
      break;
    }
  }
  return { comments, warning: null, truncated: truncated || !!pageToken };
};

export const listComments = (
  ctx: PlatformContext,
  releaseId: string
): Promise<CommentList> =>
  ctx.provider === 'youtube'
    ? listYoutube(ctx, releaseId)
    : ctx.provider === 'facebook'
      ? listFacebook(ctx, releaseId)
      : listInstagram(ctx, releaseId);

const jsonPost = (body: object, headers: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

// Replies always go under the top-level comment of the thread.
export const replyToComment = async (
  ctx: PlatformContext,
  threadId: string,
  text: string
): Promise<PlatformResult<string>> => {
  const res =
    ctx.provider === 'youtube'
      ? await call(
          ctx,
          `${YT}/comments?part=snippet`,
          jsonPost(
            { snippet: { parentId: threadId, textOriginal: text } },
            ytAuth(ctx)
          )
        )
      : await call(
          ctx,
          metaUrl(
            ctx,
            `${encodeURIComponent(threadId)}/${
              ctx.provider === 'facebook' ? 'comments' : 'replies'
            }`
          ),
          jsonPost({ message: text })
        );
  return { value: String(res.value.id), warning: res.warning };
};

// Only Facebook lets a Page like a comment through the API.
export const likeComment = async (
  ctx: PlatformContext,
  commentId: string
): Promise<PlatformResult<boolean>> => {
  if (ctx.provider !== 'facebook') {
    throw new PlatformError('Likes are only available on Facebook', 400);
  }
  const res = await call(
    ctx,
    metaUrl(ctx, `${encodeURIComponent(commentId)}/likes`),
    { method: 'POST' }
  );
  return { value: true, warning: res.warning };
};

// --- Facebook Page posts, for the tidy-up check. Hiding only: nothing here
// deletes anything.

export interface PagePost {
  id: string;
  message: string;
  createdAt: Date;
  hidden: boolean;
  url: string | null;
  reactions: number;
  comments: number;
  shares: number;
}

export const listPagePosts = async (ctx: PlatformContext) => {
  const { items, warning, truncated } = await pages(
    ctx,
    metaUrl(ctx, `${encodeURIComponent(ctx.ownId)}/published_posts`, {
      fields:
        'id,message,created_time,is_hidden,permalink_url,shares,reactions.limit(0).summary(true),comments.limit(0).summary(true)',
      limit: '100',
    })
  );
  return {
    warning,
    truncated,
    posts: items.map(
      (p): PagePost => ({
        id: String(p.id),
        message: String(p.message || ''),
        createdAt: new Date(p.created_time),
        hidden: !!p.is_hidden,
        url: p.permalink_url || null,
        reactions: Number(p.reactions?.summary?.total_count || 0),
        comments: Number(p.comments?.summary?.total_count || 0),
        shares: Number(p.shares?.count || 0),
      })
    ),
  };
};

// Changes the post's timeline visibility and reads is_hidden back.
export const setPagePostHidden = async (
  ctx: PlatformContext,
  postId: string,
  hidden: boolean
): Promise<PlatformResult<boolean>> => {
  const id = encodeURIComponent(postId);
  const written = await call(
    ctx,
    metaUrl(ctx, id),
    jsonPost({ timeline_visibility: hidden ? 'hidden' : 'normal' })
  );
  const read = await call(ctx, metaUrl(ctx, id, { fields: 'is_hidden' }));
  return {
    value: !!read.value.is_hidden === hidden,
    warning: written.warning || read.warning,
  };
};
