import { Readable } from 'stream';

export interface UploadedStream {
  filename: string;
  originalname: string;
  path: string;
  mimetype: string;
  // bytes stored, set by uploadStreamToStorage
  size?: number;
}

export interface IUploadProvider {
  uploadSimple(path: string): Promise<string>;
  uploadFile(file: Express.Multer.File): Promise<any>;
  // Streams the body straight into storage without buffering it. The caller
  // has already sniffed the real type from the first bytes, so it passes the
  // detected mime/ext instead of the provider re-sniffing a buffer
  uploadStream(
    stream: Readable,
    mimetype: string,
    ext: string
  ): Promise<UploadedStream>;
  removeFile(filePath: string): Promise<void>;
  // true only for the exact public link of a file in this storage
  isStoredUrl(url: string): boolean;
  // Size in bytes of a stored file (public URL, key or path); undefined when
  // the file is not there. Used to fill in sizes the upload did not record.
  sizeOf?(filePath: string): Promise<number | undefined>;
  // One page of stored objects, oldest listing order of the provider, for the
  // orphan sweep. `cursor` is opaque; undefined next means the end.
  listObjects?(
    cursor: string | undefined,
    limit: number
  ): Promise<{
    objects: { key: string; url: string; size: number; modified: Date }[];
    next?: string;
  }>;
  // Presigned URLs handed to the media processor, which has no storage
  // credentials; only cloud storage can mint them
  signDownloadUrl?(fileName: string): Promise<string>;
  signUploadUrl?(fileName: string, contentType: string): Promise<string>;
  // Public URL of a key the media processor wrote through a presigned upload
  publicUrl?(fileName: string): string;
  // Small text files (a transcript) exchanged with the media processor under a
  // key both sides know, where uploadSimple would pick a random one
  readFile?(fileName: string): Promise<string>;
  writeFile?(
    fileName: string,
    body: string,
    contentType: string
  ): Promise<void>;
}
