// File storage for audio and cover pictures. Any S3-compatible service works: SeaweedFS on a laptop,
// Cloudflare R2 in production.
//
// The API never carries audio itself. It hands the browser a short-lived,
// signed upload link, the browser sends the file straight to storage, and the
// API later checks that the file arrived before saving the layer.
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  NotFound,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/** How long an upload link works, in seconds. */
export const UPLOAD_URL_SECONDS = 5 * 60;
/** How long a download link works, in seconds: long enough to load a jam. */
export const DOWNLOAD_URL_SECONDS = 60 * 60;

export interface Storage {
  client: S3Client;
  bucket: string;
}

/** Connects to storage using the S3_* settings from .env. */
export function createStorage(env: NodeJS.ProcessEnv = process.env): Storage {
  const need = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value;
  };
  const client = new S3Client({
    endpoint: need("S3_ENDPOINT"),
    region: need("S3_REGION"),
    // SeaweedFS expects the bucket in the path (host/bucket/key), not in the
    // host name (bucket.host/key). R2 accepts both.
    forcePathStyle: true,
    // Otherwise the SDK signs a checksum of an empty file into upload links,
    // and storage rejects the real file.
    requestChecksumCalculation: "WHEN_REQUIRED",
    credentials: {
      accessKeyId: need("S3_ACCESS_KEY_ID"),
      secretAccessKey: need("S3_SECRET_ACCESS_KEY"),
    },
  });
  return { client, bucket: need("S3_BUCKET") };
}

/** Where a new audio file is stored, such as "audio/6f1c….wav". */
export function newAudioKey(): string {
  return `audio/${crypto.randomUUID()}.wav`;
}

/** Where a new cover picture is stored, such as "covers/6f1c….jpg". */
export function newCoverKey(): string {
  return `covers/${crypto.randomUUID()}.jpg`;
}

/**
 * A signed PUT link for uploading exactly `byteSize` bytes of `contentType`
 * to `key`. Size and type are signed, so storage rejects anything else.
 */
export async function createUploadUrl(
  storage: Storage,
  key: string,
  byteSize: number,
  contentType = "audio/wav",
): Promise<string> {
  const command = new PutObjectCommand({
    Bucket: storage.bucket,
    Key: key,
    ContentType: contentType,
    ContentLength: byteSize,
  });
  return getSignedUrl(storage.client, command, {
    expiresIn: UPLOAD_URL_SECONDS,
    signableHeaders: new Set(["content-type", "content-length"]),
  });
}

/** Size in bytes of the file at `key`, or null if there's none. */
export async function getAudioSize(storage: Storage, key: string): Promise<number | null> {
  const command = new HeadObjectCommand({ Bucket: storage.bucket, Key: key });
  try {
    const result = await storage.client.send(command);
    return result.ContentLength ?? null;
  } catch (error) {
    if (error instanceof NotFound) {
      return null;
    }
    throw error;
  }
}

/** A signed GET link for downloading the file at `key`. */
export async function createDownloadUrl(storage: Storage, key: string): Promise<string> {
  const command = new GetObjectCommand({ Bucket: storage.bucket, Key: key });
  return getSignedUrl(storage.client, command, { expiresIn: DOWNLOAD_URL_SECONDS });
}

/** The whole file at `key`. */
export async function readFile(storage: Storage, key: string): Promise<Uint8Array> {
  const result = await storage.client.send(
    new GetObjectCommand({ Bucket: storage.bucket, Key: key }),
  );
  if (!result.Body) throw new Error(`${key} is empty`);
  return result.Body.transformToByteArray();
}

/** The first `byteCount` bytes of the file at `key`, or null if there's none. */
export async function readStart(
  storage: Storage,
  key: string,
  byteCount: number,
): Promise<Uint8Array | null> {
  try {
    const result = await storage.client.send(
      new GetObjectCommand({ Bucket: storage.bucket, Key: key, Range: `bytes=0-${byteCount - 1}` }),
    );
    return result.Body ? await result.Body.transformToByteArray() : null;
  } catch (error) {
    if (error instanceof NoSuchKey) return null;
    throw error;
  }
}

/** Stores `bytes` at `key`, replacing any file already there. */
export async function writeFile(
  storage: Storage,
  key: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  await storage.client.send(
    new PutObjectCommand({
      Bucket: storage.bucket,
      Key: key,
      Body: bytes,
      ContentType: contentType,
    }),
  );
}

/** One stored file, as listed. */
export interface StoredFile {
  key: string;
  lastModified: Date;
}

/** Every file whose key starts with `prefix`, a page of up to 1000 at a time. */
export async function* listFiles(storage: Storage, prefix: string): AsyncGenerator<StoredFile[]> {
  let token: string | undefined;
  do {
    const page = await storage.client.send(
      new ListObjectsV2Command({
        Bucket: storage.bucket,
        Prefix: prefix,
        ContinuationToken: token,
      }),
    );
    yield (page.Contents ?? []).flatMap((item) =>
      item.Key && item.LastModified ? [{ key: item.Key, lastModified: item.LastModified }] : [],
    );
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
}

/** Deletes the files at `keys`. Keys with no file are skipped. */
export async function deleteFiles(storage: Storage, keys: string[]): Promise<void> {
  // S3 deletes at most 1000 files per request.
  for (let i = 0; i < keys.length; i += 1000) {
    const batch = keys.slice(i, i + 1000);
    const result = await storage.client.send(
      new DeleteObjectsCommand({
        Bucket: storage.bucket,
        Delete: { Objects: batch.map((key) => ({ Key: key })), Quiet: true },
      }),
    );
    const failed = result.Errors ?? [];
    if (failed.length > 0) {
      throw new Error(`Couldn't delete ${failed.length} file(s): ${failed[0]?.Message ?? ""}`);
    }
  }
}

/**
 * Everything the routes need from storage. Routes depend on this instead of
 * on S3 directly, so tests can pass an in-memory version.
 */
export interface AudioStore {
  newKey(): string;
  uploadUrl(key: string, byteSize: number): Promise<string>;
  downloadUrl(key: string): Promise<string>;
  /** Size in bytes of the file at `key`, or null if there's none. */
  size(key: string): Promise<number | null>;
  newCoverKey(): string;
  coverUploadUrl(key: string, byteSize: number): Promise<string>;
  /** The first `byteCount` bytes of the file at `key`, or null if there's none. */
  readStart(key: string, byteCount: number): Promise<Uint8Array | null>;
}

export function s3AudioStore(storage: Storage): AudioStore {
  return {
    newKey: newAudioKey,
    uploadUrl: (key, byteSize) => createUploadUrl(storage, key, byteSize),
    downloadUrl: (key) => createDownloadUrl(storage, key),
    size: (key) => getAudioSize(storage, key),
    newCoverKey,
    coverUploadUrl: (key, byteSize) => createUploadUrl(storage, key, byteSize, "image/jpeg"),
    readStart: (key, byteCount) => readStart(storage, key, byteCount),
  };
}
