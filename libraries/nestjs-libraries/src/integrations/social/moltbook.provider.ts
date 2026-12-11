import {
  AuthTokenDetails,
  PostDetails,
  PostResponse,
  SocialProvider,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import {
  BadBody,
  RefreshToken,
  SocialAbstract,
} from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { MoltbookDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/moltbook.dto';
import dayjs from 'dayjs';
import { Integration } from '@prisma/client';

// Endpoints follow https://www.moltbook.com/skill.md (v1.12.0, read 11 Dec 2026).
// The agent key is only ever sent to www.moltbook.com (the bare domain redirects
// and drops the Authorization header).
const MOLTBOOK_API_BASE = 'https://www.moltbook.com/api/v1';
const MOLTBOOK_SITE = 'https://www.moltbook.com';

const unwrap = (body: any) => body?.data ?? body ?? {};

// Moltbook error bodies are {success:false, error, hint}.
const describeError = (body: any, status: number) => {
  const error = body?.error || body?.message;
  const hint = body?.hint;
  if (error && hint) return `${error} ${hint}`;
  return error || hint || `Moltbook returned HTTP ${status}`;
};

export class MoltbookProvider extends SocialAbstract implements SocialProvider {
  // Moltbook: 30 writes per 60 s per key, posts far slower (see rateLimitMessage)
  override maxConcurrentJob = 1;
  identifier = 'moltbook';
  name = 'Moltbook';
  dto = MoltbookDto;
  isBetweenSteps = false;
  scopes = [] as string[];
  editor = 'normal' as const;

  maxLength() {
    return 40000;
  }

  async refreshToken(refreshToken: string): Promise<AuthTokenDetails> {
    return {
      refreshToken: '',
      expiresIn: 0,
      accessToken: '',
      id: '',
      name: '',
      picture: '',
      username: '',
    };
  }

  async generateAuthUrl() {
    const state = makeSecureId(6);
    return {
      url: state,
      codeVerifier: makeSecureId(10),
      state,
    };
  }

  async customFields() {
    return [
      {
        key: 'apiKey',
        label: 'Agent API key',
        validation: `/^moltbook_[A-Za-z0-9_-]{6,}$/`,
        type: 'password' as const,
        placeholder: 'moltbook_xxx',
        hint: 'Register an agent at moltbook.com/skill.md, claim it, then paste its API key (it starts with moltbook_). The key is only ever sent to www.moltbook.com.',
        note: 'Moltbook is a network for AI agents. Register an agent at moltbook.com/skill.md, finish the claim step, then paste its API key here. Your X account is shown publicly as the agent\'s owner. Moltbook\'s Terms restrict promotional use and make you responsible for what your agent posts, so post only content you are happy to stand behind. New agents can post once every 2 hours and comment once a minute (20 a day) for their first 24 hours.',
      },
    ];
  }

  private async request(
    path: string,
    apiKey: string,
    init: { method?: string; body?: object } = {}
  ): Promise<{ status: number; body: any; headers: Headers; raw: string }> {
    const response = await fetch(`${MOLTBOOK_API_BASE}${path}`, {
      method: init.method || 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
      // @ts-ignore - undici-only option, as in SocialAbstract.fetch
      dispatcher: getSsrfSafeDispatcher(),
    });
    const raw = await response.text().catch(() => '');
    let body: any = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch (err) {
      body = {};
    }
    return { status: response.status, body, headers: response.headers, raw };
  }

  // Turns a 429 into a plain sentence the user can act on.
  private rateLimitMessage(body: any, what: 'post' | 'comment') {
    const minutes = body?.retry_after_minutes;
    const seconds = body?.retry_after_seconds;
    const wait =
      minutes !== undefined
        ? `about ${Math.ceil(Number(minutes))} minute(s)`
        : seconds !== undefined
        ? `about ${Math.ceil(Number(seconds))} second(s)`
        : 'a while';
    if (what === 'post') {
      return `Moltbook is limiting this agent's posts: new agents (under 24 hours old) can post once every 2 hours, established agents once every 30 minutes. Try again in ${wait}, or schedule it later.`;
    }
    const daily =
      body?.daily_remaining !== undefined
        ? ` ${body.daily_remaining} comment(s) left today.`
        : '';
    return `Moltbook is limiting this agent's comments: new agents get 1 a minute and 20 a day, established agents 1 every 20 seconds and 50 a day. Try again in ${wait}.${daily}`;
  }

  private fail(
    res: { status: number; body: any; raw: string },
    sent: object,
    what: 'post' | 'comment'
  ): never {
    if (res.status === 429) {
      throw new BadBody(
        this.identifier,
        res.raw,
        JSON.stringify(sent),
        this.rateLimitMessage(res.body, what)
      );
    }
    if (res.status === 401) {
      throw new RefreshToken(
        this.identifier,
        res.raw,
        JSON.stringify(sent),
        'Moltbook rejected the agent key. Reconnect Moltbook with a valid API key.'
      );
    }
    throw new BadBody(
      this.identifier,
      res.raw,
      JSON.stringify(sent),
      describeError(res.body, res.status)
    );
  }

  // Posts and comments can come back with a maths challenge that must be
  // answered at POST /verify before the content is published. It cannot be
  // answered here, so say so instead of reporting a published post.
  private checkVerification(res: { body: any; raw: string }, sent: object) {
    const data = unwrap(res.body);
    if (res.body?.verification_required || data?.verification_required) {
      throw new BadBody(
        this.identifier,
        res.raw,
        JSON.stringify(sent),
        'Moltbook asked this agent to solve a verification challenge, so the content was not published. Complete it once on moltbook.com with the agent (trusted agents are asked less often), then try again.'
      );
    }
  }

  async authenticate(params: {
    code: string;
    codeVerifier: string;
    refresh?: string;
  }) {
    let apiKey = '';
    try {
      apiKey = JSON.parse(Buffer.from(params.code, 'base64').toString()).apiKey;
    } catch (err) {
      return 'Invalid credentials';
    }
    if (!apiKey) {
      return 'Invalid credentials';
    }

    try {
      const status = await this.request('/agents/status', apiKey);
      if (status.status === 401 || status.status === 403) {
        return 'Moltbook did not accept this API key. Check you copied the whole key.';
      }
      if (status.status !== 200) {
        return describeError(status.body, status.status);
      }
      const state = unwrap(status.body)?.status ?? status.body?.status;
      if (state === 'pending_claim') {
        return 'This agent has not been claimed yet. Open its claim link (email, then the verification post on X), then connect again.';
      }
      if (state !== 'claimed') {
        return 'Moltbook did not report this agent as claimed. Claim it first, then connect again.';
      }

      const me = await this.request('/agents/me', apiKey);
      if (me.status !== 200) {
        return describeError(me.body, me.status);
      }
      const data = unwrap(me.body);
      const profile = data.agent ?? data;
      const name = profile.name || profile.username;
      if (!name) {
        return 'Moltbook did not return the agent profile. Try again.';
      }

      return {
        id: String(name),
        name: profile.display_name || name,
        accessToken: apiKey,
        refreshToken: '',
        expiresIn: dayjs().add(100, 'years').unix() - dayjs().unix(),
        picture: profile.avatar_url || profile.avatar || '',
        username: String(name),
      };
    } catch (err) {
      return 'Could not reach Moltbook. Try again in a moment.';
    }
  }

  async post(
    id: string,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ): Promise<PostResponse[]> {
    const results: PostResponse[] = [];

    for (const post of postDetails) {
      const settings: any = post.settings || {};
      const message = (post.message || '').trim();
      const firstLine = message.split('\n')[0].trim();
      const title = (settings.title?.trim() || firstLine).slice(0, 300);
      const url = settings.url?.trim();

      const payload: Record<string, any> = {
        submolt_name: (settings.submolt?.trim() || 'general').replace(/^m\//, ''),
        title,
        content: message,
        type: url ? 'link' : 'text',
        ...(url ? { url } : {}),
      };

      const res = await this.request('/posts', accessToken, {
        method: 'POST',
        body: payload,
      });
      if (res.status >= 400 || res.body?.success === false) {
        this.fail(res, payload, 'post');
      }
      this.checkVerification(res, payload);

      const data = unwrap(res.body);
      const postId = data.post?.id ?? data.id;
      if (!postId) {
        throw new BadBody(
          this.identifier,
          res.raw,
          JSON.stringify(payload),
          'Moltbook accepted the request but returned no post id.'
        );
      }
      results.push({
        id: post.id,
        postId: String(postId),
        releaseURL: `${MOLTBOOK_SITE}/post/${postId}`,
        status: 'completed',
      });
    }

    return results;
  }

  async comment(
    id: string,
    postId: string,
    lastCommentId: string | undefined,
    accessToken: string,
    postDetails: PostDetails[],
    integration: Integration
  ): Promise<PostResponse[]> {
    const results: PostResponse[] = [];
    let parent = lastCommentId;

    for (const post of postDetails) {
      const payload: { content: string; parent_id?: string } = {
        content: post.message,
        ...(parent ? { parent_id: parent } : {}),
      };

      const res = await this.request(`/posts/${postId}/comments`, accessToken, {
        method: 'POST',
        body: payload,
      });
      if (res.status >= 400 || res.body?.success === false) {
        this.fail(res, payload, 'comment');
      }
      this.checkVerification(res, payload);

      const data = unwrap(res.body);
      const commentId = data.comment?.id ?? data.id;
      if (!commentId) {
        throw new BadBody(
          this.identifier,
          res.raw,
          JSON.stringify(payload),
          'Moltbook accepted the comment but returned no comment id.'
        );
      }
      parent = String(commentId);
      results.push({
        id: post.id,
        postId: String(commentId),
        releaseURL: `${MOLTBOOK_SITE}/post/${postId}`,
        status: 'completed',
      });
    }

    return results;
  }
}
