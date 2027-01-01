import { IUploadProvider, UploadedStream } from './upload.interface';
import {
  createWriteStream,
  mkdirSync,
  readdirSync,
  statSync,
  unlink,
  writeFileSync,
} from 'fs';
import { resolve, sep } from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { isSafePublicHttpsUrl } from '@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator';
import { ssrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { parseDataUrl } from '@gitroom/nestjs-libraries/upload/data.url';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { fileTypeFromBuffer } = require('file-type');

const LOCAL_STORAGE_ALLOWED_MIME = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'image/tiff',
  'video/mp4',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/ogg',
]);
export class LocalStorage implements IUploadProvider {
  constructor(private uploadDirectory: string) {}

  // Files live under /YYYY/MM/DD with a random name; creates the folder
  private newFilePath(ext: string) {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');

    const innerPath = `/${year}/${month}/${day}`;
    const dir = `${this.uploadDirectory}${innerPath}`;
    mkdirSync(dir, { recursive: true });

    const randomName = Array(32)
      .fill(null)
      .map(() => Math.round(Math.random() * 16).toString(16))
      .join('');

    const filename = `${randomName}.${ext}`;
    return {
      filename,
      filePath: `${dir}/${filename}`,
      path: process.env.FRONTEND_URL + '/uploads' + `${innerPath}/${filename}`,
    };
  }

  async uploadSimple(path: string) {
    const dataUrl = path.startsWith('data:') ? parseDataUrl(path) : null;

    let body: Buffer;
    if (dataUrl) {
      body = dataUrl.buffer;
    } else {
      if (!(await isSafePublicHttpsUrl(path))) {
        throw new Error('Unsafe URL');
      }
      const loadImage = await fetch(path, {
        // @ts-ignore — undici option, not in lib.dom fetch types
        dispatcher: ssrfSafeDispatcher,
      });
      body = Buffer.from(await loadImage.arrayBuffer());
    }

    // Never trust the claimed mime/extension (data URL header, remote
    // content-type, or URL path): sniff the real type from the bytes and
    // only accept the allow-list, otherwise an attacker could write an
    // arbitrary file (e.g. .html/.svg with embedded script) into the
    // publicly served uploads directory on the app's own origin.
    const detected = await fileTypeFromBuffer(body);
    if (!detected || !LOCAL_STORAGE_ALLOWED_MIME.has(detected.mime)) {
      throw new Error('Unsupported file type.');
    }

    const { filePath, path: publicUrl } = this.newFilePath(detected.ext);
    // Logic to save the file to the filesystem goes here
    writeFileSync(filePath, body);

    return publicUrl;
  }

  async uploadFile(file: Express.Multer.File): Promise<any> {
    try {
      const detected = await fileTypeFromBuffer(file.buffer);
      if (!detected || !LOCAL_STORAGE_ALLOWED_MIME.has(detected.mime)) {
        throw new Error('Unsupported file type.');
      }
      const safeMime = detected.mime;

      const { filename, filePath, path } = this.newFilePath(detected.ext);
      writeFileSync(filePath, file.buffer);

      return {
        filename,
        path,
        mimetype: safeMime,
        originalname: filename,
      };
    } catch (err) {
      console.error('Error uploading file to Local Storage:', err);
      throw err;
    }
  }

  async uploadStream(
    stream: Readable,
    mimetype: string,
    ext: string
  ): Promise<UploadedStream> {
    try {
      if (!LOCAL_STORAGE_ALLOWED_MIME.has(mimetype)) {
        throw new Error('Unsupported file type.');
      }

      const { filename, filePath, path } = this.newFilePath(ext);
      try {
        await pipeline(stream, createWriteStream(filePath));
      } catch (err) {
        // Don't leave a truncated file behind (size cap hit, remote closed, ...)
        await this.removeFile(filePath).catch(() => {});
        throw err;
      }

      return {
        filename,
        path,
        mimetype,
        originalname: filename,
      };
    } catch (err) {
      console.error('Error streaming file to Local Storage:', err);
      throw err;
    }
  }

  // The same containment rule as removeFile: only a file inside the upload
  // directory is ever looked at
  private localPathOf(filePath: string) {
    const publicPrefix = process.env.FRONTEND_URL + '/uploads';
    const base = resolve(String(this.uploadDirectory));
    const localPath = resolve(
      filePath.startsWith(publicPrefix)
        ? this.uploadDirectory + filePath.slice(publicPrefix.length)
        : filePath
    );
    return localPath.startsWith(base + sep) ? localPath : undefined;
  }

  async sizeOf(filePath: string): Promise<number | undefined> {
    const localPath = this.localPathOf(filePath);
    if (!localPath) {
      return undefined;
    }
    try {
      return statSync(localPath).size;
    } catch (err) {
      return undefined;
    }
  }

  // Walks the upload directory (YYYY/MM/DD folders, small) in name order;
  // the cursor is the index to continue from
  async listObjects(cursor: string | undefined, limit: number) {
    const base = resolve(String(this.uploadDirectory));
    const all: { key: string; url: string; size: number; modified: Date }[] =
      [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true }).sort(
        (a, b) => a.name.localeCompare(b.name)
      )) {
        const full = resolve(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile()) {
          const stat = statSync(full);
          const key = full.slice(base.length + 1);
          all.push({
            key,
            url: `${process.env.FRONTEND_URL}/uploads/${key}`,
            size: stat.size,
            modified: stat.mtime,
          });
        }
      }
    };
    try {
      walk(base);
    } catch (err) {
      return { objects: [], next: undefined };
    }
    const from = Number(cursor || 0);
    const objects = all.slice(from, from + limit);
    return {
      objects,
      next: from + limit < all.length ? String(from + limit) : undefined,
    };
  }

  isStoredUrl(url: string) {
    const base = process.env.FRONTEND_URL;
    if (!base || /\\|%2e|%2f|%5c/i.test(url)) {
      return false;
    }

    // fetch rewrites an address before requesting it, so what is judged is the
    // rewritten form, and a link that changes on the way is not a file's link
    try {
      const parsed = new URL(url);
      const uploads = new URL(base + '/uploads/');
      return (
        parsed.href === url &&
        parsed.href.startsWith(uploads.href) &&
        !parsed.search &&
        !parsed.hash &&
        parsed.pathname
          .slice(uploads.pathname.length)
          .split('/')
          .every((part) => !!part)
      );
    } catch {
      return false;
    }
  }

  // Accepts either the public URL or the filesystem path. Callers can pass a
  // stored media name or path, so only a file inside the upload directory is
  // ever deleted: resolve() collapses any `..` segments before the comparison
  async removeFile(filePath: string): Promise<void> {
    const publicPrefix = process.env.FRONTEND_URL + '/uploads';
    const base = resolve(String(this.uploadDirectory));
    const localPath = resolve(
      filePath.startsWith(publicPrefix)
        ? this.uploadDirectory + filePath.slice(publicPrefix.length)
        : filePath
    );
    if (!localPath.startsWith(base + sep)) {
      throw new Error('Unsafe file path');
    }
    // Logic to remove the file from the filesystem goes here
    return new Promise((resolve, reject) => {
      unlink(localPath, (err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }
}
