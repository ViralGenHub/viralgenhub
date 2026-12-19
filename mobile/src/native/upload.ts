import { API_URL, QA_BASIC_AUTH } from '../lib/config';

const qaHeader = (): Record<string, string> =>
  QA_BASIC_AUTH ? { Authorization: `Basic ${btoa(`${QA_BASIC_AUTH.username}:${QA_BASIC_AUTH.password}`)}` } : {};
import { extractMediaId, humanUploadError, type SharedFile } from '../lib/share';
import { readSessionHeaders } from './cookies';

export class UploadError extends Error {
  constructor(message: string, public readonly signedOut = false) {
    super(message);
  }
}

/** Upload one shared file to the existing media endpoint. Returns the media id. */
export async function uploadSharedFile(file: SharedFile): Promise<string> {
  const session = await readSessionHeaders();
  if (!session) throw new UploadError(humanUploadError(401), true);

  const form = new FormData();
  // React Native's FormData accepts a { uri, name, type } descriptor.
  form.append('file', {
    uri: file.path,
    name: file.fileName || 'upload',
    type: file.mimeType || 'application/octet-stream',
  } as unknown as Blob);

  let response: Response;
  try {
    response = await fetch(`${API_URL}/media/upload-simple`, {
      method: 'POST',
      headers: { ...session, ...qaHeader() },
      body: form,
    });
  } catch (error) {
    throw new UploadError(humanUploadError(null, error instanceof Error ? error.message : undefined));
  }

  if (!response.ok) {
    throw new UploadError(humanUploadError(response.status), response.status === 401 || response.status === 403);
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const id = extractMediaId(body);
  if (!id) throw new UploadError(humanUploadError(500));
  return id;
}
