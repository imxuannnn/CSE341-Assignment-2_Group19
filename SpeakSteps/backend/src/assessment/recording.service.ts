import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AudioFileExtension,
  AudioValidationErrorCode,
  StoredRecordingResult,
  SupportedAudioMimeType,
  ValidatedAudioBuffer,
  WavInspectionResult,
} from './assessment.types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MIN_AUDIO_BYTES = 1024; // strictly > 1KB required
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10MB
export const MIN_WAV_DURATION_MS = 250;
export const MAX_WAV_DURATION_MS = 30_000;
export const NEAR_SILENCE_RMS_THRESHOLD = 0.005; // approx -46 dBFS
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export const LOCAL_RECORDINGS_DIR = path.resolve(__dirname, '../../uploads/recordings');

const MIME_TO_EXTENSION: Record<SupportedAudioMimeType, AudioFileExtension> = {
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
};

const EXTENSION_TO_MIME: Record<AudioFileExtension, SupportedAudioMimeType> = {
  wav: 'audio/wav',
  webm: 'audio/webm',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
};

const ALLOWED_EXTENSIONS: AudioFileExtension[] = ['wav', 'webm', 'm4a', 'ogg'];

export class AudioValidationError extends Error {
  readonly code: AudioValidationErrorCode;
  readonly statusCode: number;

  constructor(code: AudioValidationErrorCode, message: string, statusCode = 400) {
    super(message);
    this.name = 'AudioValidationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function normalizeAudioMimeType(mimeType: string | null | undefined): SupportedAudioMimeType | null {
  if (typeof mimeType !== 'string') return null;
  const base = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base in MIME_TO_EXTENSION) {
    return base as SupportedAudioMimeType;
  }
  return null;
}

function hasRiffWaveHeader(buffer: Buffer): boolean {
  return (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WAVE'
  );
}

function computeNormalizedRms(
  buffer: Buffer,
  dataOffset: number,
  dataSize: number,
  audioFormat: number,
  bitsPerSample: number,
): number | null {
  const safeEnd = Math.min(buffer.length, dataOffset + dataSize);
  const availableBytes = safeEnd - dataOffset;
  if (availableBytes <= 0) return null;

  let sumSquares = 0;
  let sampleCount = 0;

  if (audioFormat === 3 && bitsPerSample === 32) {
    // IEEE 32-bit float LE
    for (let offset = dataOffset; offset + 4 <= safeEnd; offset += 4) {
      const sample = buffer.readFloatLE(offset);
      if (Number.isFinite(sample)) {
        const clamped = Math.max(-1, Math.min(1, sample));
        sumSquares += clamped * clamped;
        sampleCount += 1;
      }
    }
  } else if (audioFormat === 1 && bitsPerSample === 8) {
    // Unsigned 8-bit PCM
    for (let offset = dataOffset; offset < safeEnd; offset += 1) {
      const normalized = (buffer.readUInt8(offset) - 128) / 128;
      sumSquares += normalized * normalized;
      sampleCount += 1;
    }
  } else if (audioFormat === 1 && bitsPerSample === 16) {
    // Signed 16-bit PCM LE
    for (let offset = dataOffset; offset + 2 <= safeEnd; offset += 2) {
      const normalized = buffer.readInt16LE(offset) / 32768;
      sumSquares += normalized * normalized;
      sampleCount += 1;
    }
  } else if (audioFormat === 1 && bitsPerSample === 24) {
    // Signed 24-bit PCM LE
    for (let offset = dataOffset; offset + 3 <= safeEnd; offset += 3) {
      const intVal = buffer.readIntLE(offset, 3);
      const normalized = intVal / 8388608;
      sumSquares += normalized * normalized;
      sampleCount += 1;
    }
  } else if (audioFormat === 1 && bitsPerSample === 32) {
    // Signed 32-bit PCM LE
    for (let offset = dataOffset; offset + 4 <= safeEnd; offset += 4) {
      const normalized = buffer.readInt32LE(offset) / 2147483648;
      sumSquares += normalized * normalized;
      sampleCount += 1;
    }
  } else {
    return null;
  }

  if (sampleCount === 0) return null;
  return Math.sqrt(sumSquares / sampleCount);
}

export function inspectWavBuffer(buffer: Buffer): WavInspectionResult {
  if (!hasRiffWaveHeader(buffer)) {
    throw new AudioValidationError(
      'INVALID_WAV_HEADER',
      'The uploaded WAV file has an invalid or corrupted RIFF/WAVE header.',
    );
  }

  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let byteRate = 0;
  let bitsPerSample = 0;
  let foundFmt = false;

  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkDataOffset = offset + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && chunkDataOffset + 16 <= buffer.length) {
      audioFormat = buffer.readUInt16LE(chunkDataOffset);
      numChannels = buffer.readUInt16LE(chunkDataOffset + 2);
      sampleRate = buffer.readUInt32LE(chunkDataOffset + 4);
      byteRate = buffer.readUInt32LE(chunkDataOffset + 8);
      bitsPerSample = buffer.readUInt16LE(chunkDataOffset + 14);
      foundFmt = true;
    } else if (chunkId === 'data') {
      dataOffset = chunkDataOffset;
      dataSize = Math.min(chunkSize, Math.max(0, buffer.length - chunkDataOffset));
      break;
    }

    // RIFF chunks are padded to an even byte boundary
    const nextOffset = chunkDataOffset + chunkSize + (chunkSize % 2);
    if (nextOffset <= offset) {
      break;
    }
    offset = nextOffset;
  }

  if (!foundFmt || dataOffset === -1) {
    throw new AudioValidationError(
      'INVALID_WAV_HEADER',
      'The uploaded WAV file is missing required fmt or data chunks.',
    );
  }

  const effectiveByteRate =
    byteRate > 0 ? byteRate : sampleRate * numChannels * (bitsPerSample / 8);

  if (!Number.isFinite(effectiveByteRate) || effectiveByteRate <= 0) {
    throw new AudioValidationError(
      'INVALID_WAV_HEADER',
      'The uploaded WAV file has invalid sample rate or channel metadata.',
    );
  }

  const durationMs = Math.round((dataSize / effectiveByteRate) * 1000);
  if (durationMs < MIN_WAV_DURATION_MS) {
    throw new AudioValidationError(
      'AUDIO_TOO_SHORT',
      `Recording is too short (${durationMs}ms). Please record for at least ${MIN_WAV_DURATION_MS}ms.`,
    );
  }
  if (durationMs > MAX_WAV_DURATION_MS) {
    throw new AudioValidationError(
      'AUDIO_TOO_LONG',
      `Recording is too long (${Math.round(durationMs / 1000)}s). Maximum allowed length is ${MAX_WAV_DURATION_MS / 1000} seconds.`,
    );
  }

  const rmsAmplitude = computeNormalizedRms(
    buffer,
    dataOffset,
    dataSize,
    audioFormat,
    bitsPerSample,
  );
  const isNearSilent = rmsAmplitude !== null && rmsAmplitude < NEAR_SILENCE_RMS_THRESHOLD;

  return {
    durationMs,
    sampleRate,
    numChannels,
    bitsPerSample,
    rmsAmplitude,
    isNearSilent,
  };
}

export function validateAudioBuffer(
  buffer: Buffer | null | undefined,
  mimeType: string | null | undefined,
  options?: { rejectNearSilence?: boolean },
): ValidatedAudioBuffer {
  if (!buffer || !Buffer.isBuffer(buffer)) {
    throw new AudioValidationError('AUDIO_MISSING', 'No audio recording was provided.');
  }

  if (buffer.length <= MIN_AUDIO_BYTES) {
    throw new AudioValidationError(
      'AUDIO_TOO_SMALL',
      'The audio recording is empty or too small. Please try recording again.',
    );
  }

  if (buffer.length > MAX_AUDIO_BYTES) {
    throw new AudioValidationError(
      'AUDIO_TOO_LARGE',
      'The audio recording exceeds the maximum allowed size of 10MB.',
    );
  }

  const normalizedMimeType = normalizeAudioMimeType(mimeType);
  if (!normalizedMimeType) {
    throw new AudioValidationError(
      'UNSUPPORTED_AUDIO_FORMAT',
      `Unsupported audio format "${mimeType || 'unknown'}". Allowed formats: WAV, WebM, MP4, OGG.`,
    );
  }

  const isDeclaredWav =
    normalizedMimeType === 'audio/wav' || normalizedMimeType === 'audio/x-wav';
  const isWav = isDeclaredWav || hasRiffWaveHeader(buffer);

  let durationMs: number | null = null;
  let rmsAmplitude: number | null = null;
  let isNearSilent = false;

  if (isWav) {
    const inspection = inspectWavBuffer(buffer);
    durationMs = inspection.durationMs;
    rmsAmplitude = inspection.rmsAmplitude;
    isNearSilent = inspection.isNearSilent;

    if (options?.rejectNearSilence && isNearSilent) {
      throw new AudioValidationError(
        'AUDIO_NEAR_SILENT',
        'We could not hear a clear voice in this recording. Please speak closer to the microphone and try again.',
      );
    }
  }

  return {
    normalizedMimeType,
    extension: MIME_TO_EXTENSION[normalizedMimeType],
    sizeBytes: buffer.length,
    isWav,
    durationMs,
    rmsAmplitude,
    isNearSilent,
  };
}

let cachedSupabaseClient: SupabaseClient | null = null;
let cachedSupabaseKey = '';
let warnedPublishableKey = false;

export function cleanEnvValue(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function isPublishableOrAnonSupabaseKey(key: string): boolean {
  const cleaned = cleanEnvValue(key);
  if (!cleaned) return false;
  if (cleaned.startsWith('sb_publishable_')) return true;
  const parts = cleaned.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(
        Buffer.from(parts[1]!, 'base64url').toString('utf8'),
      ) as { role?: unknown };
      if (payload.role === 'anon') return true;
    } catch {
      // Non-JWT key format
    }
  }
  return false;
}

export function normalizeSupabaseUrl(rawUrl: string): {
  url: string;
  host: string;
} {
  const cleaned = cleanEnvValue(rawUrl).replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new Error(
      'Invalid SUPABASE_URL: expected a standard project URL like https://<project-ref>.supabase.co',
    );
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.replace(/\/+$/, '');

  if (host === 'supabase.com' || pathname.startsWith('/dashboard')) {
    throw new Error(
      `Invalid SUPABASE_URL (host=${host}): points to the Supabase Dashboard instead of the project API URL (https://<project-ref>.supabase.co).`,
    );
  }

  if (pathname.includes('/storage/v1/s3')) {
    throw new Error(
      `Invalid SUPABASE_URL (host=${host}): points to the S3 endpoint (/storage/v1/s3). Use the project root URL (https://<project-ref>.supabase.co).`,
    );
  }

  // If a REST/Storage subpath (e.g. /rest/v1 or /storage/v1) was accidentally pasted into SUPABASE_URL,
  // normalize back to the project origin so @supabase/supabase-js builds valid /storage/v1/object/... URLs.
  if (pathname === '/rest/v1' || pathname === '/storage/v1' || pathname === '/auth/v1') {
    console.warn(
      `[recording.service] SUPABASE_URL contained subpath "${pathname}". Normalized to "${parsed.origin}". Update SUPABASE_URL in backend/.env to "${parsed.origin}".`,
    );
    return { url: parsed.origin, host };
  }

  return {
    url: `${parsed.origin}${pathname}`,
    host,
  };
}

export const DEFAULT_RECORDINGS_BUCKET = 'pronunciation-recordings';

export function resolveRecordingsBucketName(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const configured = cleanEnvValue(env.SUPABASE_RECORDINGS_BUCKET).replace(
    /^\/+|\/+$/g,
    '',
  );
  return configured || DEFAULT_RECORDINGS_BUCKET;
}

function getSupabaseStorageConfig(): {
  url: string;
  host: string;
  serviceRoleKey: string;
  bucket: string;
} | null {
  const rawUrl = cleanEnvValue(process.env.SUPABASE_URL);
  const serviceRoleKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  // Deliberately reads SUPABASE_RECORDINGS_BUCKET (never SUPABASE_STORAGE_BUCKET)
  // so private student recordings are never sent to the public pronunciation-media bucket.
  const bucket = resolveRecordingsBucketName(process.env);
  if (!rawUrl || !serviceRoleKey || !bucket) {
    return null;
  }
  if (isPublishableOrAnonSupabaseKey(serviceRoleKey)) {
    if (!warnedPublishableKey) {
      warnedPublishableKey = true;
      console.warn(
        '[recording.service] SUPABASE_SERVICE_ROLE_KEY is a publishable/anon key (subject to Supabase Storage RLS). Falling back to local storage under backend/uploads/recordings/. Replace it with your Supabase Secret / service_role key (sb_secret_... or service_role JWT) to enable cloud storage uploads.',
      );
    }
    return null;
  }
  const { url, host } = normalizeSupabaseUrl(rawUrl);
  return { url, host, serviceRoleKey, bucket };
}

export function isSupabaseStorageConfigured(): boolean {
  return getSupabaseStorageConfig() !== null;
}

function getSupabaseClient(url: string, serviceRoleKey: string): SupabaseClient {
  const cacheKey = `${url}|${serviceRoleKey}`;
  if (cachedSupabaseClient && cachedSupabaseKey === cacheKey) {
    return cachedSupabaseClient;
  }
  cachedSupabaseClient = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  cachedSupabaseKey = cacheKey;
  return cachedSupabaseClient;
}

function sanitizeSegment(value: string): string {
  const cleaned = value.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!cleaned) {
    throw new Error('Invalid identifier for recording storage path.');
  }
  return cleaned;
}

/**
 * Build a strictly POSIX forward-slash Supabase Storage object path (never path.join),
 * with no leading slash, no double slashes, and only URL-safe characters [a-zA-Z0-9._/-].
 */
export function buildSupabaseObjectPath(
  studentId: string,
  attemptId: string,
  extension: string,
): string {
  const safeStudentId = sanitizeSegment(studentId);
  const safeAttemptId = sanitizeSegment(attemptId);
  const safeExt = extension.trim().replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  if (!safeExt) {
    throw new Error('Invalid file extension for recording storage path.');
  }
  return `${safeStudentId}/${safeAttemptId}.${safeExt}`
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+/, '');
}

export async function storeRecording(params: {
  studentId: string;
  attemptId: string;
  buffer: Buffer;
  mimeType: string;
  rejectNearSilence?: boolean;
}): Promise<StoredRecordingResult> {
  const validated = validateAudioBuffer(params.buffer, params.mimeType, {
    rejectNearSilence: params.rejectNearSilence,
  });

  const safeAttemptId = sanitizeSegment(params.attemptId);
  const filename = `${safeAttemptId}.${validated.extension}`;

  const supabaseConfig = getSupabaseStorageConfig();
  if (supabaseConfig) {
    const client = getSupabaseClient(supabaseConfig.url, supabaseConfig.serviceRoleKey);
    const objectPath = buildSupabaseObjectPath(
      params.studentId,
      params.attemptId,
      validated.extension,
    );

    const { error: uploadError } = await client.storage
      .from(supabaseConfig.bucket)
      .upload(objectPath, params.buffer, {
        contentType: validated.normalizedMimeType,
        upsert: true,
      });

    if (!uploadError) {
      let audioUrl: string;
      const { data: signedData } = await client.storage
        .from(supabaseConfig.bucket)
        .createSignedUrl(objectPath, SIGNED_URL_TTL_SECONDS);

      if (signedData?.signedUrl) {
        audioUrl = signedData.signedUrl;
      } else {
        const { data: publicData } = client.storage
          .from(supabaseConfig.bucket)
          .getPublicUrl(objectPath);
        audioUrl = publicData.publicUrl;
      }

      return {
        ...validated,
        audioUrl,
        recordingRef: `supabase://${supabaseConfig.bucket}/${objectPath}`,
        storageBackend: 'supabase',
      };
    }

    console.warn(
      `[recording.service] Supabase Storage upload failed (host=${supabaseConfig.host}, bucket=${supabaseConfig.bucket}, path=${objectPath}): ${uploadError.message}. Falling back to local storage.`,
    );
  }

  // Fallback to local filesystem storage under backend/uploads/recordings/
  await fs.mkdir(LOCAL_RECORDINGS_DIR, { recursive: true });
  const filePath = path.join(LOCAL_RECORDINGS_DIR, filename);
  await fs.writeFile(filePath, params.buffer);

  return {
    ...validated,
    audioUrl: `/api/assessments/recordings/${encodeURIComponent(safeAttemptId)}`,
    recordingRef: `local://${filename}`,
    storageBackend: 'local',
  };
}

export const saveRecording = storeRecording;

export async function resolveLocalRecording(attemptId: string): Promise<{
  filePath: string;
  mimeType: SupportedAudioMimeType;
} | null> {
  let safeAttemptId: string;
  try {
    safeAttemptId = sanitizeSegment(attemptId);
  } catch {
    return null;
  }

  for (const ext of ALLOWED_EXTENSIONS) {
    const filePath = path.join(LOCAL_RECORDINGS_DIR, `${safeAttemptId}.${ext}`);
    try {
      const stat = await fs.stat(filePath);
      if (stat.isFile()) {
        return {
          filePath,
          mimeType: EXTENSION_TO_MIME[ext],
        };
      }
    } catch {
      // File with this extension does not exist; check next extension
    }
  }

  return null;
}
