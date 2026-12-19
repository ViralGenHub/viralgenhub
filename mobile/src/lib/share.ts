import { isSafeRelativePath } from './urls';

export type SharedFile = {
  path: string;
  mimeType: string;
  fileName: string;
  size?: number | null;
};

export type SharePayload = {
  text: string;
  files: SharedFile[];
};

export type ShareIntentLike = {
  text?: string | null;
  webUrl?: string | null;
  files?: SharedFile[] | null;
  meta?: { title?: string } | null;
};

const MAX_TEXT = 4000;

/** Combine title, text and url from the system share sheet without repeating the URL. */
export function buildShareText(intent: ShareIntentLike): string {
  const parts: string[] = [];
  const text = (intent.text ?? '').trim();
  const url = (intent.webUrl ?? '').trim();
  const title = (intent.meta?.title ?? '').trim();
  if (title && !text.includes(title)) parts.push(title);
  if (text) parts.push(text);
  if (url && !text.includes(url)) parts.push(url);
  return parts.join('\n').slice(0, MAX_TEXT);
}

const SUPPORTED_MIME = /^(image|video)\//i;

export function buildSharePayload(intent: ShareIntentLike | null | undefined): SharePayload | null {
  if (!intent) return null;
  const text = buildShareText(intent);
  const files = (intent.files ?? []).filter(
    (file) => file && typeof file.path === 'string' && SUPPORTED_MIME.test(file.mimeType ?? '')
  );
  if (!text && files.length === 0) return null;
  return { text, files };
}

/** /launches?compose=1&text=<urlencoded>&media=<comma separated ids> (contract item 6). */
export function buildComposePath(text: string, mediaIds: string[]): string {
  const params = [`compose=1`];
  if (text) params.push(`text=${encodeURIComponent(text)}`);
  const ids = mediaIds.filter((id) => /^[A-Za-z0-9_-]+$/.test(id));
  if (ids.length > 0) params.push(`media=${ids.join(',')}`);
  const path = `/launches?${params.join('&')}`;
  return isSafeRelativePath(path) ? path : '/launches?compose=1';
}

/** The upload endpoint returns the saved media row; its id goes in the compose link. */
export function extractMediaId(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const id = (body as Record<string, unknown>).id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

export function humanUploadError(status: number | null, message?: string): string {
  if (status === 413) return 'Your media library is full. Free up space on the web and try again.';
  if (status === 401 || status === 403) return 'You need to sign in again before sharing.';
  if (status === 429) return 'Too many uploads at once. Wait a moment and try again.';
  if (status !== null && status >= 500) return 'ViralGenHub had a problem saving that file. Try again in a minute.';
  if (message && /network|timed out|offline/i.test(message)) {
    return 'The connection dropped. Check your internet and try again.';
  }
  return 'That file could not be uploaded. Try again.';
}
