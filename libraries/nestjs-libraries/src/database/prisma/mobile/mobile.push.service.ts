import { Injectable, Logger } from '@nestjs/common';
import { MobileRepository } from '@gitroom/nestjs-libraries/database/prisma/mobile/mobile.repository';

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
export const EXPO_BATCH_SIZE = 100;
export const EXPO_TIMEOUT_MS = 5000;

export type PushKind = 'published' | 'failed' | 'reconnect';

export type PushMessage = {
  to: string;
  title: string;
  body: string;
  sound: 'default';
  data: { url: string };
};

// one ticket per message, in order (Expo's response format)
export type PushTicket = {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
};

export type PushSender = (messages: PushMessage[]) => Promise<PushTicket[]>;

const defaultSender: PushSender = async (messages) => {
  const res = await fetch(EXPO_PUSH_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(process.env.EXPO_ACCESS_TOKEN
        ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` }
        : {}),
    },
    body: JSON.stringify(messages),
    signal: AbortSignal.timeout(EXPO_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Expo push responded ${res.status}`);
  }
  const json: any = await res.json();
  return Array.isArray(json?.data) ? json.data : [];
};

// short, plain, no emoji; the url is relative to the web app
const TEXT: Record<PushKind, { title: string; body: string; url: string }> = {
  published: {
    title: 'Post published',
    body: 'Your post is live.',
    url: '/launches',
  },
  failed: {
    title: 'Post failed',
    body: 'A post could not be published. Open it to see why.',
    url: '/launches',
  },
  reconnect: {
    title: 'Channel needs reconnecting',
    body: 'Reconnect the channel so your posts can go out.',
    url: '/launches',
  },
};

// The workflow code that writes the in-app notification does not say which
// kind it is (and old workflow versions must not change), so it is read from
// the subject the server already writes.
export const classifyNotification = (
  subject: string,
  message = ''
): PushKind | null => {
  const s = (subject || '').trim();
  if (/^Your post has been published/i.test(s)) {
    return 'published';
  }
  if (/^Could not refresh your /i.test(s)) {
    return 'reconnect';
  }
  if (/^We couldn't post to /i.test(s) && /need to reconnect/i.test(message)) {
    return 'reconnect';
  }
  if (
    /^We couldn't post to /i.test(s) ||
    /^Error posting/i.test(s) ||
    /^We couldn't confirm your post/i.test(s)
  ) {
    return 'failed';
  }
  return null;
};

@Injectable()
export class MobilePushService {
  private readonly _log = new Logger('MobilePush');

  // tests replace this with a fake
  sender: PushSender = defaultSender;

  constructor(private _repo: MobileRepository) {}

  enabled() {
    return process.env.MOBILE_PUSH_ENABLED === 'true';
  }

  // Never throws: a push problem must not break publishing or notifications.
  async notifyOrganization(
    organizationId: string,
    kind: PushKind,
    url?: string
  ): Promise<void> {
    try {
      if (!this.enabled()) {
        return;
      }
      const devices = await this._repo.devicesForOrganization(organizationId);
      const tokens = Array.from(new Set(devices.map((d) => d.token)));
      if (!tokens.length) {
        return;
      }
      const t = TEXT[kind];
      const path = url && url.startsWith('/') && !url.startsWith('//') ? url : t.url;
      const dead: string[] = [];

      for (let i = 0; i < tokens.length; i += EXPO_BATCH_SIZE) {
        const batch = tokens.slice(i, i + EXPO_BATCH_SIZE);
        try {
          const tickets = await this.sender(
            batch.map((to) => ({
              to,
              title: t.title,
              body: t.body,
              sound: 'default' as const,
              data: { url: path },
            }))
          );
          tickets.forEach((ticket, idx) => {
            if (
              ticket?.status === 'error' &&
              ticket.details?.error === 'DeviceNotRegistered' &&
              batch[idx]
            ) {
              dead.push(batch[idx]);
            }
          });
        } catch (err: any) {
          this._log.warn(`push batch failed: ${err?.message || err}`);
        }
      }

      if (dead.length) {
        await this._repo.deleteTokens(dead);
      }
    } catch (err: any) {
      this._log.warn(`push failed: ${err?.message || err}`);
    }
  }
}
