import fs from 'fs/promises';
import path from 'path';

export type MediaKind = 'audio' | 'image' | 'video';

export const MEDIA_LABELS: Record<MediaKind, string> = {
  audio: 'Audio',
  image: 'Image',
  video: 'Video',
};

export const MEDIA_LIMITS: Record<MediaKind, number> = {
  audio: 10 * 1024 * 1024,
  image: 5 * 1024 * 1024,
  // Short mouth-movement clips only: students' devices download these for offline use.
  video: 20 * 1024 * 1024,
};

interface MediaFormat {
  ext: string;
  /** Checks the file's leading bytes so a renamed/mislabelled file is rejected. */
  sniff: (b: Buffer) => boolean;
}

const ascii = (b: Buffer, start: number, text: string) =>
  b.length >= start + text.length && b.toString('latin1', start, start + text.length) === text;

const isMp3 = (b: Buffer) =>
  ascii(b, 0, 'ID3') || (b.length > 1 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0);
const isAdts = (b: Buffer) => b.length > 1 && b[0] === 0xff && (b[1]! & 0xf6) === 0xf0;
const isIsoMedia = (b: Buffer) => ascii(b, 4, 'ftyp');
const isWav = (b: Buffer) => ascii(b, 0, 'RIFF') && ascii(b, 8, 'WAVE');
const isOgg = (b: Buffer) => ascii(b, 0, 'OggS');
const isWebm = (b: Buffer) =>
  b.length > 3 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;

// SVG is deliberately not accepted: it can carry script.
export const ALLOWED_MEDIA: Record<MediaKind, Record<string, MediaFormat>> = {
  audio: {
    'audio/mpeg': { ext: 'mp3', sniff: isMp3 },
    'audio/mp3': { ext: 'mp3', sniff: isMp3 },
    'audio/mp4': { ext: 'm4a', sniff: isIsoMedia },
    'audio/x-m4a': { ext: 'm4a', sniff: isIsoMedia },
    'audio/aac': { ext: 'aac', sniff: (b) => isAdts(b) || isIsoMedia(b) },
    'audio/wav': { ext: 'wav', sniff: isWav },
    'audio/x-wav': { ext: 'wav', sniff: isWav },
    'audio/wave': { ext: 'wav', sniff: isWav },
    'audio/ogg': { ext: 'ogg', sniff: isOgg },
    'audio/webm': { ext: 'webm', sniff: isWebm },
  },
  image: {
    'image/png': {
      ext: 'png',
      sniff: (b) => b.length > 3 && b[0] === 0x89 && ascii(b, 1, 'PNG'),
    },
    'image/jpeg': {
      ext: 'jpg',
      sniff: (b) => b.length > 2 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    },
    'image/webp': { ext: 'webp', sniff: (b) => ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP') },
    'image/gif': { ext: 'gif', sniff: (b) => ascii(b, 0, 'GIF8') },
  },
  video: {
    'video/mp4': { ext: 'mp4', sniff: isIsoMedia },
    'video/webm': { ext: 'webm', sniff: isWebm },
  },
};

export type MediaCheck =
  | { ok: true; contentType: string; ext: string }
  | { ok: false; status: 400 | 413 | 415; error: string };

export function checkUpload(kind: MediaKind, rawContentType: string | undefined, body: unknown): MediaCheck {
  const contentType = (rawContentType || '').split(';')[0]!.trim().toLowerCase();
  const formats = ALLOWED_MEDIA[kind];
  const format = formats[contentType];
  const label = MEDIA_LABELS[kind];
  if (!format) {
    return {
      ok: false,
      status: 415,
      error: `${label} must be one of: ${[...new Set(Object.values(formats).map((f) => f.ext))].join(', ')}.`,
    };
  }
  if (!Buffer.isBuffer(body) || body.length === 0) {
    return { ok: false, status: 400, error: `Please choose ${kind === 'video' ? 'a' : 'an'} ${kind} file to upload.` };
  }
  if (body.length > MEDIA_LIMITS[kind]) {
    return {
      ok: false,
      status: 413,
      error: `${label} files must be ${MEDIA_LIMITS[kind] / (1024 * 1024)} MB or smaller.`,
    };
  }
  if (!format.sniff(body)) {
    return {
      ok: false,
      status: 415,
      error: `That file does not look like a valid ${format.ext.toUpperCase()} ${kind}.`,
    };
  }
  return { ok: true, contentType, ext: format.ext };
}

export interface StoredObject {
  url: string;
  path: string;
}

export interface MediaStorage {
  readonly name: string;
  put(objectPath: string, body: Buffer, contentType: string): Promise<StoredObject>;
  remove(objectPath: string): Promise<void>;
}

/** Supabase Storage via its REST API (no SDK dependency). The bucket must be public-read. */
export class SupabaseMediaStorage implements MediaStorage {
  readonly name = 'supabase';
  private readonly baseUrl: string;

  constructor(
    projectUrl: string,
    private readonly serviceKey: string,
    private readonly bucket: string,
  ) {
    this.baseUrl = projectUrl.replace(/\/+$/, '');
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${this.serviceKey}`, apikey: this.serviceKey, ...extra };
  }

  async put(objectPath: string, body: Buffer, contentType: string): Promise<StoredObject> {
    const res = await fetch(
      `${this.baseUrl}/storage/v1/object/${this.bucket}/${encodePath(objectPath)}`,
      {
        method: 'POST',
        headers: this.headers({
          'Content-Type': contentType,
          'x-upsert': 'true',
          // Object names are unique per upload, so they can be cached aggressively.
          'cache-control': 'max-age=31536000',
        }),
        body: new Uint8Array(body),
      },
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Supabase Storage upload failed (${res.status}): ${detail.slice(0, 200)}`);
    }
    return {
      path: objectPath,
      url: `${this.baseUrl}/storage/v1/object/public/${this.bucket}/${encodePath(objectPath)}`,
    };
  }

  async remove(objectPath: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/storage/v1/object/${this.bucket}`, {
      method: 'DELETE',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: [objectPath] }),
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`Supabase Storage delete failed (${res.status}).`);
    }
  }
}

/** Development fallback: files on local disk, served by the backend at `publicPrefix`. */
export class LocalDiskMediaStorage implements MediaStorage {
  readonly name = 'local-disk';

  constructor(
    readonly rootDir: string,
    private readonly publicPrefix = '/api/media',
  ) {}

  private resolve(objectPath: string): string {
    const full = path.resolve(this.rootDir, objectPath);
    if (!full.startsWith(path.resolve(this.rootDir) + path.sep)) {
      throw new Error('Invalid media path.');
    }
    return full;
  }

  async put(objectPath: string, body: Buffer): Promise<StoredObject> {
    const full = this.resolve(objectPath);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, body);
    return { path: objectPath, url: `${this.publicPrefix}/${encodePath(objectPath)}` };
  }

  async remove(objectPath: string): Promise<void> {
    await fs.rm(this.resolve(objectPath), { force: true });
  }
}

function encodePath(objectPath: string): string {
  return objectPath.split('/').map(encodeURIComponent).join('/');
}

/**
 * Supabase Storage when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set; otherwise local disk
 * outside production; otherwise null (uploads answer 503 until storage is configured).
 */
export function createMediaStorageFromEnv(localDir: string): MediaStorage | null {
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || 'pronunciation-media').trim();
  if (url && key) return new SupabaseMediaStorage(url, key, bucket);
  if (process.env.NODE_ENV !== 'production') return new LocalDiskMediaStorage(localDir);
  return null;
}
