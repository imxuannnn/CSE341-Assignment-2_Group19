import crypto from 'node:crypto';
import type { PhonemeScoreDto, WordScoreDto } from './assessment.types.ts';
import {
  inspectWavBuffer,
  NEAR_SILENCE_RMS_THRESHOLD,
  normalizeAudioMimeType,
} from './recording.service.ts';

export interface NormalizedAssessmentResult {
  status: 'Assessed' | 'Inconclusive';
  provider: string;
  providerVersion: string | null;
  recognizedText: string;
  overallAccuracy: number | null;
  fluencyScore: number | null;
  completenessScore: number | null;
  pronunciationScore: number | null;
  wordScores: WordScoreDto[];
  phonemeScores: PhonemeScoreDto[];
  feedbackCode?: string | null;
  rawSummary: Record<string, unknown> | null;
}

export interface AssessmentProviderInput {
  audioBuffer: Buffer;
  mimeType: string;
  targetText: string;
  targetPhoneme?: string;
  locale: string;
}

export interface AssessmentProvider {
  assess(input: AssessmentProviderInput): Promise<NormalizedAssessmentResult>;
}

export interface AzureSpeechAdapterOptions {
  apiKey?: string;
  region?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

const DEFAULT_AZURE_TIMEOUT_MS = 15_000;

const INCONCLUSIVE_RECOGNITION_STATUSES: ReadonlySet<string> = new Set([
  'NoMatch',
  'InitialSilenceTimeout',
  'BabbleTimeout',
  'EndOfDictation',
]);

function clampScore(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  const clamped = Math.max(0, Math.min(100, value));
  return Math.round(clamped * 10) / 10;
}

function ticksToMs(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return Math.round(value / 10_000);
}

function hasRiffWaveSignature(buffer: Buffer): boolean {
  return (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WAVE'
  );
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

export class AzureSpeechAdapter implements AssessmentProvider {
  private readonly apiKey: string;
  private readonly region: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options?: AzureSpeechAdapterOptions) {
    this.apiKey = (options?.apiKey ?? process.env.AZURE_SPEECH_KEY ?? '').trim();
    this.region = (options?.region ?? process.env.AZURE_SPEECH_REGION ?? '').trim();
    this.fetchFn = options?.fetchFn ?? globalThis.fetch;
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_AZURE_TIMEOUT_MS;
  }

  async assess(input: AssessmentProviderInput): Promise<NormalizedAssessmentResult> {
    if (!this.apiKey || !this.region) {
      throw new Error(
        'Azure Speech credentials are missing (AZURE_SPEECH_KEY and AZURE_SPEECH_REGION are required).',
      );
    }

    const locale = (input.locale || 'en-US').trim() || 'en-US';
    const targetText = input.targetText.trim();
    const url = `https://${encodeURIComponent(this.region)}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${encodeURIComponent(locale)}&format=detailed`;

    const normalizedMime = normalizeAudioMimeType(input.mimeType);
    const isWav =
      normalizedMime === 'audio/wav' ||
      normalizedMime === 'audio/x-wav' ||
      hasRiffWaveSignature(input.audioBuffer);

    const contentType = isWav
      ? 'audio/wav; codecs=audio/pcm; samplerate=16000'
      : normalizedMime ?? (input.mimeType.trim() || 'application/octet-stream');

    const pronunciationConfig = {
      ReferenceText: targetText,
      GradingSystem: 'HundredMark',
      Granularity: 'Phoneme',
      Dimension: 'Comprehensive',
      EnableMiscue: true,
    };
    const pronunciationHeader = Buffer.from(
      JSON.stringify(pronunciationConfig),
      'utf8',
    ).toString('base64');

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': this.apiKey,
          'Content-Type': contentType,
          Accept: 'application/json',
          'Pronunciation-Assessment': pronunciationHeader,
        },
        body: new Uint8Array(input.audioBuffer),
        signal: controller.signal,
      });
    } catch (err) {
      if (timedOut || (err instanceof Error && err.name === 'AbortError')) {
        throw new Error(`Azure Speech assessment timed out after ${this.timeoutMs}ms.`);
      }
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`Azure Speech assessment network error: ${message}`);
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      const detail = errorBody.trim() || response.statusText || 'Unknown error';
      throw new Error(`Azure Speech assessment HTTP ${response.status}: ${detail}`);
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch {
      throw new Error('Azure Speech assessment returned an invalid JSON payload.');
    }

    const payload = asRecord(rawJson);
    if (!payload) {
      throw new Error('Azure Speech assessment returned an unexpected response structure.');
    }

    const recognitionStatus =
      typeof payload.RecognitionStatus === 'string' ? payload.RecognitionStatus : '';
    const nbestArray = Array.isArray(payload.NBest) ? payload.NBest : [];
    const topCandidate = asRecord(nbestArray[0]);
    const topPron = asRecord(topCandidate?.PronunciationAssessment);

    const overallAccuracy = clampScore(
      topCandidate?.AccuracyScore ?? topPron?.AccuracyScore,
    );

    const rawRecognizedText =
      (typeof payload.DisplayText === 'string' && payload.DisplayText.trim()) ||
      (typeof topCandidate?.Display === 'string' && topCandidate.Display.trim()) ||
      (typeof topCandidate?.Lexical === 'string' && topCandidate.Lexical.trim()) ||
      '';

    if (
      INCONCLUSIVE_RECOGNITION_STATUSES.has(recognitionStatus) ||
      !topCandidate ||
      overallAccuracy === null
    ) {
      const feedbackCode =
        recognitionStatus === 'InitialSilenceTimeout' || recognitionStatus === 'NoMatch'
          ? 'NO_SPEECH_DETECTED'
          : recognitionStatus === 'BabbleTimeout'
            ? 'BACKGROUND_NOISE'
            : 'INCONCLUSIVE_SPEECH';

      return {
        status: 'Inconclusive',
        provider: 'azure-speech',
        providerVersion: 'cognitiveservices-v1',
        recognizedText: rawRecognizedText,
        overallAccuracy: null,
        fluencyScore: null,
        completenessScore: null,
        pronunciationScore: null,
        wordScores: [],
        phonemeScores: [],
        feedbackCode,
        rawSummary: {
          recognitionStatus: recognitionStatus || 'Unknown',
          durationTicks: typeof payload.Duration === 'number' ? payload.Duration : null,
          offsetTicks: typeof payload.Offset === 'number' ? payload.Offset : null,
        },
      };
    }

    const fluencyScore = clampScore(topCandidate.FluencyScore ?? topPron?.FluencyScore);
    const completenessScore = clampScore(
      topCandidate.CompletenessScore ?? topPron?.CompletenessScore,
    );
    const pronunciationScore = clampScore(
      topCandidate.PronScore ??
        topCandidate.PronunciationScore ??
        topPron?.PronScore ??
        topPron?.PronunciationScore,
    );

    const wordScores: WordScoreDto[] = [];
    const phonemeScores: PhonemeScoreDto[] = [];

    const rawWords = Array.isArray(topCandidate.Words) ? topCandidate.Words : [];
    for (const rawWordEntry of rawWords) {
      const wordObj = asRecord(rawWordEntry);
      if (!wordObj) continue;

      const wordText = typeof wordObj.Word === 'string' ? wordObj.Word.trim() : '';
      if (!wordText) continue;

      const wordPron = asRecord(wordObj.PronunciationAssessment);
      const wordAccuracy = clampScore(wordObj.AccuracyScore ?? wordPron?.AccuracyScore);
      const rawErrorType = wordObj.ErrorType ?? wordPron?.ErrorType;
      const errorType =
        typeof rawErrorType === 'string' && rawErrorType.trim()
          ? rawErrorType.trim()
          : undefined;

      const wordPhonemes: PhonemeScoreDto[] = [];
      const rawPhonemes = Array.isArray(wordObj.Phonemes) ? wordObj.Phonemes : [];
      for (const rawPhEntry of rawPhonemes) {
        const phObj = asRecord(rawPhEntry);
        if (!phObj) continue;
        const phonemeSymbol =
          typeof phObj.Phoneme === 'string' ? phObj.Phoneme.trim() : '';
        if (!phonemeSymbol) continue;

        const phPron = asRecord(phObj.PronunciationAssessment);
        const phAccuracy = clampScore(phObj.AccuracyScore ?? phPron?.AccuracyScore);
        const offsetMs = ticksToMs(phObj.Offset);
        const durationMs = ticksToMs(phObj.Duration);

        const phonemeDto: PhonemeScoreDto = {
          phoneme: phonemeSymbol,
          accuracyScore: phAccuracy,
          ...(offsetMs !== undefined ? { offsetMs } : {}),
          ...(durationMs !== undefined ? { durationMs } : {}),
        };
        wordPhonemes.push(phonemeDto);
        phonemeScores.push(phonemeDto);
      }

      wordScores.push({
        word: wordText,
        accuracyScore: wordAccuracy,
        ...(errorType !== undefined ? { errorType } : {}),
        ...(wordPhonemes.length > 0 ? { phonemes: wordPhonemes } : {}),
      });
    }

    if (phonemeScores.length === 0 && Array.isArray(topCandidate.Phonemes)) {
      for (const rawPhEntry of topCandidate.Phonemes) {
        const phObj = asRecord(rawPhEntry);
        if (!phObj) continue;
        const phonemeSymbol =
          typeof phObj.Phoneme === 'string' ? phObj.Phoneme.trim() : '';
        if (!phonemeSymbol) continue;
        const phPron = asRecord(phObj.PronunciationAssessment);
        const phAccuracy = clampScore(phObj.AccuracyScore ?? phPron?.AccuracyScore);
        const offsetMs = ticksToMs(phObj.Offset);
        const durationMs = ticksToMs(phObj.Duration);
        phonemeScores.push({
          phoneme: phonemeSymbol,
          accuracyScore: phAccuracy,
          ...(offsetMs !== undefined ? { offsetMs } : {}),
          ...(durationMs !== undefined ? { durationMs } : {}),
        });
      }
    }

    return {
      status: 'Assessed',
      provider: 'azure-speech',
      providerVersion: 'cognitiveservices-v1',
      recognizedText: rawRecognizedText,
      overallAccuracy,
      fluencyScore,
      completenessScore,
      pronunciationScore,
      wordScores,
      phonemeScores,
      feedbackCode: null,
      rawSummary: {
        recognitionStatus: recognitionStatus || 'Success',
        confidence:
          typeof topCandidate.Confidence === 'number' ? topCandidate.Confidence : null,
        durationTicks: typeof payload.Duration === 'number' ? payload.Duration : null,
        wordCount: wordScores.length,
        phonemeCount: phonemeScores.length,
      },
    };
  }
}

function computeNonWavByteEnergy(buffer: Buffer): number {
  const start = Math.min(64, buffer.length);
  const length = buffer.length - start;
  if (length <= 0) return 0;

  let sum = 0;
  for (let i = start; i < buffer.length; i += 1) {
    sum += buffer[i]!;
  }
  const mean = sum / length;

  let varianceSum = 0;
  for (let i = start; i < buffer.length; i += 1) {
    const diff = (buffer[i]! - mean) / 128;
    varianceSum += diff * diff;
  }
  return Math.sqrt(varianceSum / length);
}

function derivePhonemeTokens(targetText: string, targetPhoneme?: string): string[] {
  if (targetPhoneme && targetPhoneme.trim()) {
    const slashTokens = targetPhoneme.match(/\/[^/\s]+\//g);
    if (slashTokens && slashTokens.length > 0) {
      return slashTokens;
    }
    const splitTokens = targetPhoneme
      .trim()
      .split(/[\s,.-]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (splitTokens.length > 0) {
      return splitTokens;
    }
  }

  const cleaned = targetText.toLowerCase().replace(/[^a-z]/g, '');
  if (!cleaned) return ['/ə/'];

  const digraphs = ['sh', 'ch', 'th', 'ph', 'wh', 'ck', 'ng', 'ee', 'oo', 'ai', 'ea', 'oa'];
  const tokens: string[] = [];
  let idx = 0;
  while (idx < cleaned.length && tokens.length < 10) {
    const pair = cleaned.slice(idx, idx + 2);
    if (pair.length === 2 && digraphs.includes(pair)) {
      tokens.push(`/${pair}/`);
      idx += 2;
    } else {
      tokens.push(`/${cleaned[idx]}/`);
      idx += 1;
    }
  }
  return tokens.length > 0 ? tokens : [`/${cleaned}/`];
}

export class MockSpeechAdapter implements AssessmentProvider {
  async assess(input: AssessmentProviderInput): Promise<NormalizedAssessmentResult> {
    const normalizedMime = normalizeAudioMimeType(input.mimeType);
    const isWav =
      normalizedMime === 'audio/wav' ||
      normalizedMime === 'audio/x-wav' ||
      hasRiffWaveSignature(input.audioBuffer);

    let rmsAmplitude = 0;
    let durationMs = 1000;
    let isNearSilent = false;

    if (isWav) {
      const inspection = inspectWavBuffer(input.audioBuffer);
      rmsAmplitude = inspection.rmsAmplitude ?? 0;
      durationMs = inspection.durationMs;
      isNearSilent =
        inspection.isNearSilent ||
        (inspection.rmsAmplitude !== null &&
          inspection.rmsAmplitude < NEAR_SILENCE_RMS_THRESHOLD);
    } else {
      rmsAmplitude = computeNonWavByteEnergy(input.audioBuffer);
      durationMs = Math.max(400, Math.min(15_000, Math.round(input.audioBuffer.length / 16)));
      isNearSilent = rmsAmplitude < NEAR_SILENCE_RMS_THRESHOLD;
    }

    if (isNearSilent) {
      return {
        status: 'Inconclusive',
        provider: 'mock-speech',
        providerVersion: 'mock-v1',
        recognizedText: '',
        overallAccuracy: null,
        fluencyScore: null,
        completenessScore: null,
        pronunciationScore: null,
        wordScores: [],
        phonemeScores: [],
        feedbackCode: 'NO_SPEECH_DETECTED',
        rawSummary: {
          mock: true,
          reason: 'near_silent',
          rmsAmplitude: Math.round(rmsAmplitude * 10000) / 10000,
          durationMs,
        },
      };
    }

    const cleanTarget = input.targetText.trim() || 'practice';
    const digest = crypto
      .createHash('sha256')
      .update(cleanTarget.toLowerCase())
      .update(input.locale || 'en-US')
      .update(input.audioBuffer)
      .digest();

    const energyFactor = Math.min(1, Math.max(0, (rmsAmplitude - NEAR_SILENCE_RMS_THRESHOLD) / 0.14));
    const durationFactor = durationMs >= 450 && durationMs <= 12_000 ? 1 : 0.7;

    const baseScore =
      68 +
      energyFactor * 16 +
      durationFactor * 4 +
      ((digest[0]! % 11) - 3);

    const words = cleanTarget.split(/\s+/).filter(Boolean);
    const phonemeTokens = derivePhonemeTokens(cleanTarget, input.targetPhoneme);

    const phonemeScores: PhonemeScoreDto[] = phonemeTokens.map((ph, idx) => {
      const jitter = ((digest[(idx + 3) % digest.length]! % 13) - 6) * 1.1;
      const score = clampScore(baseScore + jitter) ?? 78;
      const phDuration = Math.max(60, Math.round(durationMs / Math.max(1, phonemeTokens.length)));
      return {
        phoneme: ph,
        accuracyScore: score,
        targetPhoneme: ph,
        offsetMs: idx * phDuration,
        durationMs: phDuration,
      };
    });

    const wordScores: WordScoreDto[] = words.map((word, wordIdx) => {
      const startPh = Math.floor((wordIdx * phonemeScores.length) / words.length);
      const endPh = Math.max(
        startPh + 1,
        Math.floor(((wordIdx + 1) * phonemeScores.length) / words.length),
      );
      const slice = phonemeScores.slice(startPh, endPh);
      const sliceAvg =
        slice.length > 0
          ? slice.reduce((acc, p) => acc + (p.accuracyScore ?? baseScore), 0) / slice.length
          : baseScore;
      const wordAccuracy = clampScore(sliceAvg) ?? 80;
      return {
        word,
        accuracyScore: wordAccuracy,
        errorType: wordAccuracy >= 60 ? 'None' : 'Mispronunciation',
        ...(slice.length > 0 ? { phonemes: slice } : {}),
      };
    });

    const overallAccuracy =
      wordScores.length > 0
        ? clampScore(
            wordScores.reduce((acc, w) => acc + (w.accuracyScore ?? baseScore), 0) /
              wordScores.length,
          ) ?? 80
        : clampScore(baseScore) ?? 80;

    const fluencyJitter = ((digest[1]! % 9) - 4) * 0.9;
    const completenessScore = clampScore(Math.max(85, overallAccuracy + (digest[2]! % 8))) ?? 92;
    const fluencyScore = clampScore(overallAccuracy + fluencyJitter) ?? overallAccuracy;
    const pronunciationScore =
      clampScore(overallAccuracy * 0.6 + fluencyScore * 0.2 + completenessScore * 0.2) ??
      overallAccuracy;

    return {
      status: 'Assessed',
      provider: 'mock-speech',
      providerVersion: 'mock-v1',
      recognizedText: cleanTarget,
      overallAccuracy,
      fluencyScore,
      completenessScore,
      pronunciationScore,
      wordScores,
      phonemeScores,
      feedbackCode: null,
      rawSummary: {
        mock: true,
        rmsAmplitude: Math.round(rmsAmplitude * 10000) / 10000,
        durationMs,
      },
    };
  }
}

export function createSpeechProviderAdapter(
  env: NodeJS.ProcessEnv = process.env,
): AssessmentProvider {
  const mode = (env.SPEECH_PROVIDER ?? '').trim().toLowerCase();
  const apiKey = (env.AZURE_SPEECH_KEY ?? '').trim();
  const region = (env.AZURE_SPEECH_REGION ?? '').trim();

  if (mode !== 'mock' && apiKey.length > 0 && region.length > 0) {
    return new AzureSpeechAdapter({ apiKey, region });
  }

  return new MockSpeechAdapter();
}
