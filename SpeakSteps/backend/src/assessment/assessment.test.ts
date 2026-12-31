import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import express from 'express';
import type { RequestHandler } from 'express';
import type pg from 'pg';
import type { PrismaClient } from '../generated/prisma/client.ts';
import { createPrismaProgressRepository } from '../progress/repository.ts';
import { createProgressRouter } from '../progress/routes.ts';
import type {
  PaginatedAttemptsResponseDto,
  StudentAssessmentsResponseDto,
  StudentProgressResponseDto,
} from '../progress/types.ts';
import {
  advanceDailyGoalProgress,
  computeEffectiveDailyGoalState,
} from '../shared/studentDto.ts';
import type { StudentProfile, UserRole } from '../types.ts';
import { createAssessmentRouter } from './assessment.controller.ts';
import type {
  AssessmentRepository,
  PracticeAttemptWithResult,
} from './assessment.repository.ts';
import {
  AssessmentServiceError,
  createAssessmentService,
  handleFailedAssessment,
  toStudentFeedback,
  toTeacherDetail,
  type ActivityLookupRecord,
  type AssessmentDomainStore,
  type AssessmentRewardsPayload,
  type SubmitAudioAttemptResult,
} from './assessment.service.ts';
import type {
  AssessmentAttemptResponseDto,
  CreatePendingAttemptInput,
  ListStudentAttemptsOptions,
  MarkAssessedInput,
  MarkFailedInput,
  MarkInconclusiveInput,
  StoredRecordingResult,
  StudentFeedbackDto,
  SupportedAudioMimeType,
} from './assessment.types.ts';
import {
  AudioValidationError,
  buildSupabaseObjectPath,
  DEFAULT_RECORDINGS_BUCKET,
  isPublishableOrAnonSupabaseKey,
  MAX_AUDIO_BYTES,
  normalizeSupabaseUrl,
  resolveRecordingsBucketName,
  validateAudioBuffer,
} from './recording.service.ts';
import {
  AzureSpeechAdapter,
  createSpeechProviderAdapter,
  MockSpeechAdapter,
  type AssessmentProvider,
} from './speech_provider.adapter.ts';

/**
 * Helper to synthesize a valid 16-bit signed LE mono PCM WAV buffer.
 */
function buildPcm16MonoWav(params: {
  durationMs: number;
  amplitude: number; // 0.0 (silence) to 1.0 (full-scale)
  sampleRate?: number;
  frequencyHz?: number;
}): Buffer {
  const sampleRate = params.sampleRate ?? 16_000;
  const frequencyHz = params.frequencyHz ?? 440;
  const numSamples = Math.max(1, Math.round((sampleRate * params.durationMs) / 1000));
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // PCM fmt chunk size
  buffer.writeUInt16LE(1, 20); // PCM = 1
  buffer.writeUInt16LE(1, 22); // Mono = 1
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byteRate
  buffer.writeUInt16LE(2, 32); // blockAlign
  buffer.writeUInt16LE(16, 34); // bitsPerSample
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const sample = Math.sin(2 * Math.PI * frequencyHz * t) * params.amplitude;
    const intVal = Math.max(-32767, Math.min(32767, Math.round(sample * 32767)));
    buffer.writeInt16LE(intVal, 44 + i * 2);
  }

  return buffer;
}

function createInMemoryAssessmentRepo() {
  const attemptsById = new Map<string, PracticeAttemptWithResult>();

  const repo: AssessmentRepository = {
    async findByClientAttemptId(clientAttemptId, studentId) {
      const trimmed = clientAttemptId.trim();
      if (!trimmed) return null;
      for (const row of attemptsById.values()) {
        if (row.clientAttemptId === trimmed) {
          if (studentId && row.studentId !== studentId) {
            throw new Error('clientAttemptId belongs to another student.');
          }
          return row;
        }
      }
      return null;
    },

    async createPendingAttempt(input: CreatePendingAttemptInput) {
      const now = new Date();
      const id = input.id || `att-${crypto.randomUUID()}`;
      const phonemes = Array.isArray(input.targetPhonemes)
        ? input.targetPhonemes.join(' ')
        : input.targetPhonemes ?? null;

      const record: PracticeAttemptWithResult = {
        id,
        clientAttemptId: input.clientAttemptId?.trim() || null,
        studentId: input.studentId,
        activityId: input.activityId,
        word: input.word || input.targetText,
        targetText: input.targetText,
        targetPhonemes: phonemes,
        locale: input.locale ?? 'en-US',
        spokenText: input.spokenText ?? '',
        feedbackMessage: input.feedbackMessage ?? 'Evaluating your recording...',
        encouragementTip: input.encouragementTip ?? '',
        clarityLabel: input.clarityLabel ?? 'Checking Pronunciation...',
        starsEarned: 0,
        createdAt: now,
        audioUrl: input.audioUrl ?? null,
        recordingRef: input.recordingRef ?? null,
        audioMimeType: input.audioMimeType ?? null,
        durationMs: input.durationMs ?? null,
        accuracyScore: null,
        fluencyScore: null,
        completenessScore: null,
        pronunciationScore: null,
        attemptStatus: input.attemptStatus ?? 'Submitted',
        assessmentStatus: 'Pending Assessment',
        syncStatus: input.syncStatus ?? 'SYNCED',
        feedbackCode: null,
        aiProvider: null,
        providerVersion: null,
        wordScores: null,
        phonemeScores: null,
        recordedAt: input.recordedAt ?? now,
        submittedAt: input.submittedAt === undefined ? now : input.submittedAt,
        assessedAt: null,
        lastSyncedAt: input.lastSyncedAt === undefined ? now : input.lastSyncedAt,
        errorMessage: null,
        assessmentResult: null,
      };

      attemptsById.set(id, record);
      return record;
    },

    async markAssessed(attemptId: string, input: MarkAssessedInput) {
      const existing = attemptsById.get(attemptId);
      if (!existing) throw new Error(`Attempt ${attemptId} not found`);
      const assessedAt = input.assessedAt ?? new Date();
      const updated: PracticeAttemptWithResult = {
        ...existing,
        attemptStatus: 'Submitted',
        assessmentStatus: 'Assessed',
        syncStatus: 'SYNCED',
        spokenText: input.spokenText ?? existing.spokenText,
        accuracyScore: input.accuracyScore,
        fluencyScore: input.fluencyScore ?? null,
        completenessScore: input.completenessScore ?? null,
        pronunciationScore: input.pronunciationScore ?? null,
        wordScores: (input.wordScores ?? []) as unknown as PracticeAttemptWithResult['wordScores'],
        phonemeScores: (input.phonemeScores ?? []) as unknown as PracticeAttemptWithResult['phonemeScores'],
        clarityLabel: input.clarityLabel,
        feedbackMessage: input.feedbackMessage,
        encouragementTip: input.encouragementTip,
        feedbackCode: input.feedbackCode ?? null,
        starsEarned: input.starsEarned,
        aiProvider: input.aiProvider,
        providerVersion: input.providerVersion ?? null,
        assessedAt,
        lastSyncedAt: input.lastSyncedAt === undefined ? assessedAt : input.lastSyncedAt,
        errorMessage: null,
        assessmentResult: {
          id: `res-${attemptId}`,
          attemptId,
          studentId: existing.studentId,
          provider: input.aiProvider,
          providerVersion: input.providerVersion ?? null,
          overallAccuracy: input.accuracyScore,
          fluencyScore: input.fluencyScore ?? null,
          completenessScore: input.completenessScore ?? null,
          pronunciationScore: input.pronunciationScore ?? null,
          assessmentStatus: 'Assessed',
          feedbackCode: input.feedbackCode ?? null,
          wordScores: (input.wordScores ?? []) as unknown as PracticeAttemptWithResult['wordScores'],
          phonemeScores: (input.phonemeScores ?? []) as unknown as PracticeAttemptWithResult['phonemeScores'],
          rawSummary: (input.rawSummary ?? null) as unknown as PracticeAttemptWithResult['wordScores'],
          assessedAt,
        },
      };
      attemptsById.set(attemptId, updated);
      return updated;
    },

    async markInconclusive(attemptId: string, input: MarkInconclusiveInput) {
      const existing = attemptsById.get(attemptId);
      if (!existing) throw new Error(`Attempt ${attemptId} not found`);
      const assessedAt = input.assessedAt ?? new Date();
      const updated: PracticeAttemptWithResult = {
        ...existing,
        attemptStatus: 'Submitted',
        assessmentStatus: 'Inconclusive',
        syncStatus: 'SYNCED',
        spokenText: input.spokenText ?? existing.spokenText,
        accuracyScore: null,
        fluencyScore: null,
        completenessScore: null,
        pronunciationScore: null,
        wordScores: (input.wordScores ?? []) as unknown as PracticeAttemptWithResult['wordScores'],
        phonemeScores: (input.phonemeScores ?? []) as unknown as PracticeAttemptWithResult['phonemeScores'],
        clarityLabel: input.clarityLabel,
        feedbackMessage: input.feedbackMessage,
        encouragementTip: input.encouragementTip,
        feedbackCode: input.feedbackCode ?? null,
        starsEarned: input.starsEarned ?? 0,
        aiProvider: input.aiProvider ?? null,
        providerVersion: input.providerVersion ?? null,
        assessedAt,
        lastSyncedAt: input.lastSyncedAt === undefined ? assessedAt : input.lastSyncedAt,
        errorMessage: input.errorMessage ?? null,
        assessmentResult: input.aiProvider
          ? {
              id: `res-${attemptId}`,
              attemptId,
              studentId: existing.studentId,
              provider: input.aiProvider,
              providerVersion: input.providerVersion ?? null,
              overallAccuracy: null,
              fluencyScore: null,
              completenessScore: null,
              pronunciationScore: null,
              assessmentStatus: 'Inconclusive',
              feedbackCode: input.feedbackCode ?? null,
              wordScores: (input.wordScores ?? []) as unknown as PracticeAttemptWithResult['wordScores'],
              phonemeScores: (input.phonemeScores ?? []) as unknown as PracticeAttemptWithResult['phonemeScores'],
              rawSummary: (input.rawSummary ?? null) as unknown as PracticeAttemptWithResult['wordScores'],
              assessedAt,
            }
          : null,
      };
      attemptsById.set(attemptId, updated);
      return updated;
    },

    async markFailed(attemptId: string, input: MarkFailedInput) {
      const existing = attemptsById.get(attemptId);
      if (!existing) throw new Error(`Attempt ${attemptId} not found`);
      const assessedAt = input.assessedAt ?? new Date();
      const updated: PracticeAttemptWithResult = {
        ...existing,
        attemptStatus: input.attemptStatus ?? 'Failed',
        assessmentStatus: 'Failed',
        syncStatus: input.syncStatus ?? 'SYNCED',
        accuracyScore: null,
        fluencyScore: null,
        completenessScore: null,
        pronunciationScore: null,
        clarityLabel: input.clarityLabel ?? 'Could Not Check Yet',
        feedbackMessage:
          input.feedbackMessage ??
          'We saved your recording, but we could not check it right now.',
        encouragementTip: input.encouragementTip ?? 'Feel free to try again.',
        feedbackCode: input.feedbackCode ?? 'ASSESSMENT_UNAVAILABLE',
        starsEarned: 0,
        aiProvider: input.aiProvider ?? null,
        providerVersion: input.providerVersion ?? null,
        assessedAt,
        errorMessage: input.errorMessage,
      };
      attemptsById.set(attemptId, updated);
      return updated;
    },

    async listStudentAttempts(studentId, options?: ListStudentAttemptsOptions) {
      let rows = Array.from(attemptsById.values()).filter((r) => r.studentId === studentId);
      if (options?.activityId) {
        rows = rows.filter((r) => r.activityId === options.activityId);
      }
      if (options?.assessmentStatus) {
        rows = rows.filter((r) => r.assessmentStatus === options.assessmentStatus);
      }
      rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const offset = options?.offset ?? 0;
      const limit = options?.limit ?? 50;
      return rows.slice(offset, offset + limit);
    },
  };

  return { repo, attemptsById };
}

function makeStudentProfile(overrides: Partial<StudentProfile> & { id: string }): StudentProfile {
  return {
    studentId: 'STU-001',
    name: 'Amina Zahra',
    classId: 'cls-alpha',
    avatar: 'amina',
    pinSet: true,
    guardianContact: '012-3456789',
    teacherNotes: 'Practising initial sounds',
    learningLevel: 'BEGINNER',
    individualGoals: '',
    accessMethod: 'PICTURE_PIN',
    stars: 10,
    badges: ['First Word'],
    dailyGoalWords: 5,
    wordsCompletedToday: 1,
    currentStreak: 0,
    longestStreak: 0,
    lastGoalCompletedDate: '',
    lastAccessedAt: '2026-12-25T10:00:00.000Z',
    preferences: {
      textSize: 'Large (Recommended)',
      audioSpeed: 'Slow & Clear (0.85x)',
      soundEnabled: true,
      highContrast: false,
      reducedMotion: true,
      textToSpeechEnabled: true,
      preferredAudioMode: 'BOTH',
      fontScale: 1.125,
    },
    ...overrides,
  };
}

describe('Phase 2 Audio Validation (validateAudioBuffer)', () => {
  test('rejects missing, empty/small (<=1KB), oversized (>10MB), and unsupported format buffers', () => {
    assert.throws(
      () => validateAudioBuffer(null, 'audio/wav'),
      (err: unknown) => err instanceof AudioValidationError && err.code === 'AUDIO_MISSING',
    );

    assert.throws(
      () => validateAudioBuffer(Buffer.alloc(1024), 'audio/wav'),
      (err: unknown) => err instanceof AudioValidationError && err.code === 'AUDIO_TOO_SMALL',
    );

    assert.throws(
      () => validateAudioBuffer(Buffer.alloc(MAX_AUDIO_BYTES + 1), 'audio/wav'),
      (err: unknown) => err instanceof AudioValidationError && err.code === 'AUDIO_TOO_LARGE',
    );

    assert.throws(
      () => validateAudioBuffer(Buffer.alloc(2048), 'application/pdf'),
      (err: unknown) =>
        err instanceof AudioValidationError && err.code === 'UNSUPPORTED_AUDIO_FORMAT',
    );
  });

  test('rejects WAV shorter than 250ms, detects near-silent WAV, and accepts valid 16kHz PCM WAV', () => {
    // 120ms @ 16kHz 16-bit mono = 44 + 3840 = 3884 bytes (> 1KB, but < 250ms)
    const shortWav = buildPcm16MonoWav({ durationMs: 120, amplitude: 0.35 });
    assert.ok(shortWav.length > 1024);
    assert.throws(
      () => validateAudioBuffer(shortWav, 'audio/wav'),
      (err: unknown) => err instanceof AudioValidationError && err.code === 'AUDIO_TOO_SHORT',
    );

    // Near-silent 900ms WAV
    const silentWav = buildPcm16MonoWav({ durationMs: 900, amplitude: 0.0005 });
    const silentInspection = validateAudioBuffer(silentWav, 'audio/wav');
    assert.equal(silentInspection.isWav, true);
    assert.equal(silentInspection.durationMs, 900);
    assert.equal(silentInspection.isNearSilent, true);

    assert.throws(
      () => validateAudioBuffer(silentWav, 'audio/wav', { rejectNearSilence: true }),
      (err: unknown) => err instanceof AudioValidationError && err.code === 'AUDIO_NEAR_SILENT',
    );

    // Valid voiced 1100ms 16kHz PCM WAV
    const voicedWav = buildPcm16MonoWav({ durationMs: 1100, amplitude: 0.4 });
    const valid = validateAudioBuffer(voicedWav, 'audio/wav; codecs=pcm');
    assert.equal(valid.normalizedMimeType, 'audio/wav');
    assert.equal(valid.extension, 'wav');
    assert.equal(valid.isWav, true);
    assert.equal(valid.durationMs, 1100);
    assert.equal(valid.isNearSilent, false);
    assert.ok(valid.rmsAmplitude !== null && valid.rmsAmplitude > 0.2);
  });

  test('buildSupabaseObjectPath produces POSIX forward-slash URL-safe paths and normalizeSupabaseUrl strips /rest/v1/ and rejects dashboard/S3 URLs', () => {
    const objectPath = buildSupabaseObjectPath(
      'stu:104\\sub path',
      'att:2026 01/bad',
      'WAV',
    );
    assert.equal(objectPath.includes('\\'), false);
    assert.equal(objectPath.startsWith('/'), false);
    assert.equal(objectPath.includes('//'), false);
    assert.match(objectPath, /^[a-zA-Z0-9._/-]+$/);
    assert.equal(objectPath, 'stu_104_sub_path/att_2026_01_bad.wav');

    const normalized = normalizeSupabaseUrl('"https://demo123.supabase.co/rest/v1/"');
    assert.equal(normalized.url, 'https://demo123.supabase.co');
    assert.equal(normalized.host, 'demo123.supabase.co');

    assert.throws(
      () => normalizeSupabaseUrl('https://supabase.com/dashboard/project/demo123'),
      /Supabase Dashboard/,
    );
    assert.throws(
      () => normalizeSupabaseUrl('https://demo123.supabase.co/storage/v1/s3'),
      /S3 endpoint/,
    );

    assert.equal(isPublishableOrAnonSupabaseKey('sb_publishable_demo123'), true);
    assert.equal(isPublishableOrAnonSupabaseKey('sb_secret_demo123'), false);
    const anonJwt = `hdr.${Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url')}.sig`;
    const serviceJwt = `hdr.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.sig`;
    assert.equal(isPublishableOrAnonSupabaseKey(anonJwt), true);
    assert.equal(isPublishableOrAnonSupabaseKey(serviceJwt), false);

    // Ensure private student recordings bucket never falls back to public SUPABASE_STORAGE_BUCKET
    assert.equal(
      resolveRecordingsBucketName({
        SUPABASE_STORAGE_BUCKET: 'pronunciation-media',
      }),
      DEFAULT_RECORDINGS_BUCKET,
    );
    assert.equal(
      resolveRecordingsBucketName({
        SUPABASE_STORAGE_BUCKET: 'pronunciation-media',
        SUPABASE_RECORDINGS_BUCKET: ' "/custom-private-recordings/" ',
      }),
      'custom-private-recordings',
    );
  });
});

describe('Speech Provider Adapters (MockSpeechAdapter & AzureSpeechAdapter)', () => {
  test('MockSpeechAdapter scores voiced WAV deterministically and returns Inconclusive for silent WAV', async () => {
    const adapter = new MockSpeechAdapter();
    const voicedWav = buildPcm16MonoWav({ durationMs: 1200, amplitude: 0.35 });

    const res1 = await adapter.assess({
      audioBuffer: voicedWav,
      mimeType: 'audio/wav',
      targetText: 'Apple Pie',
      targetPhoneme: '/æ/ /p/ /əl/ /p/ /aɪ/',
      locale: 'en-US',
    });
    const res2 = await adapter.assess({
      audioBuffer: voicedWav,
      mimeType: 'audio/wav',
      targetText: 'Apple Pie',
      targetPhoneme: '/æ/ /p/ /əl/ /p/ /aɪ/',
      locale: 'en-US',
    });

    assert.equal(res1.status, 'Assessed');
    assert.equal(res1.provider, 'mock-speech');
    assert.equal(res1.recognizedText, 'Apple Pie');
    assert.ok(res1.overallAccuracy !== null && res1.overallAccuracy >= 0 && res1.overallAccuracy <= 100);
    assert.equal(res1.overallAccuracy, res2.overallAccuracy);
    assert.equal(res1.wordScores.length, 2);
    assert.equal(res1.phonemeScores.length, 5);

    const silentWav = buildPcm16MonoWav({ durationMs: 1000, amplitude: 0 });
    const silentRes = await adapter.assess({
      audioBuffer: silentWav,
      mimeType: 'audio/wav',
      targetText: 'Apple',
      locale: 'en-US',
    });
    assert.equal(silentRes.status, 'Inconclusive');
    assert.equal(silentRes.overallAccuracy, null);
    assert.equal(silentRes.fluencyScore, null);
    assert.equal(silentRes.feedbackCode, 'NO_SPEECH_DETECTED');
  });

  test('AzureSpeechAdapter sends proper headers and normalizes Assessed, NoMatch, and InitialSilenceTimeout', async () => {
    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};

    const voicedWav = buildPcm16MonoWav({ durationMs: 900, amplitude: 0.3 });

    const assessedAdapter = new AzureSpeechAdapter({
      apiKey: 'test-azure-key',
      region: 'southeastasia',
      fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(url);
        capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
        return new Response(
          JSON.stringify({
            RecognitionStatus: 'Success',
            DisplayText: 'Fish.',
            Duration: 9_000_000,
            NBest: [
              {
                Confidence: 0.96,
                Display: 'Fish.',
                PronunciationAssessment: {
                  AccuracyScore: 104.2, // should clamp to 100
                  FluencyScore: 88.44, // should round to 88.4
                  CompletenessScore: 100,
                  PronScore: 93.18, // should round to 93.2
                },
                Words: [
                  {
                    Word: 'fish',
                    PronunciationAssessment: {
                      AccuracyScore: 91.66,
                      ErrorType: 'None',
                    },
                    Phonemes: [
                      {
                        Phoneme: 'f',
                        PronunciationAssessment: { AccuracyScore: 95.2 },
                        Offset: 500_000,
                        Duration: 2_000_000,
                      },
                      {
                        Phoneme: 'ih',
                        AccuracyScore: 105, // clamp to 100
                      },
                      {
                        Phoneme: 'sh',
                        AccuracyScore: -4.5, // clamp to 0
                      },
                    ],
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch,
    });

    const result = await assessedAdapter.assess({
      audioBuffer: voicedWav,
      mimeType: 'audio/wav',
      targetText: 'Fish',
      locale: 'en-US',
    });

    assert.equal(
      capturedUrl,
      'https://southeastasia.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed',
    );
    assert.equal(capturedHeaders['Ocp-Apim-Subscription-Key'], 'test-azure-key');
    assert.equal(
      capturedHeaders['Content-Type'],
      'audio/wav; codecs=audio/pcm; samplerate=16000',
    );
    const decodedPronHeader = JSON.parse(
      Buffer.from(capturedHeaders['Pronunciation-Assessment']!, 'base64').toString('utf8'),
    );
    assert.deepEqual(decodedPronHeader, {
      ReferenceText: 'Fish',
      GradingSystem: 'HundredMark',
      Granularity: 'Phoneme',
      Dimension: 'Comprehensive',
      EnableMiscue: true,
    });

    assert.equal(result.status, 'Assessed');
    assert.equal(result.overallAccuracy, 100);
    assert.equal(result.fluencyScore, 88.4);
    assert.equal(result.completenessScore, 100);
    assert.equal(result.pronunciationScore, 93.2);
    assert.equal(result.recognizedText, 'Fish.');
    assert.equal(result.wordScores.length, 1);
    assert.equal(result.wordScores[0]!.accuracyScore, 91.7);
    assert.equal(result.phonemeScores.length, 3);
    assert.deepEqual(
      result.phonemeScores.map((p) => p.accuracyScore),
      [95.2, 100, 0],
    );
    assert.equal(result.phonemeScores[0]!.offsetMs, 50);
    assert.equal(result.phonemeScores[0]!.durationMs, 200);

    // NoMatch -> Inconclusive
    const noMatchAdapter = new AzureSpeechAdapter({
      apiKey: 'test-azure-key',
      region: 'eastus',
      fetchFn: (async () =>
        new Response(JSON.stringify({ RecognitionStatus: 'NoMatch', NBest: [] }), {
          status: 200,
        })) as typeof fetch,
    });
    const noMatchRes = await noMatchAdapter.assess({
      audioBuffer: voicedWav,
      mimeType: 'audio/wav',
      targetText: 'Fish',
      locale: 'en-US',
    });
    assert.equal(noMatchRes.status, 'Inconclusive');
    assert.equal(noMatchRes.overallAccuracy, null);

    // InitialSilenceTimeout -> Inconclusive
    const silenceAdapter = new AzureSpeechAdapter({
      apiKey: 'test-azure-key',
      region: 'eastus',
      fetchFn: (async () =>
        new Response(JSON.stringify({ RecognitionStatus: 'InitialSilenceTimeout' }), {
          status: 200,
        })) as typeof fetch,
    });
    const silenceRes = await silenceAdapter.assess({
      audioBuffer: voicedWav,
      mimeType: 'audio/wav',
      targetText: 'Fish',
      locale: 'en-US',
    });
    assert.equal(silenceRes.status, 'Inconclusive');
    assert.equal(silenceRes.feedbackCode, 'NO_SPEECH_DETECTED');

    // Non-2xx -> throws descriptive Error
    const errAdapter = new AzureSpeechAdapter({
      apiKey: 'bad-key',
      region: 'eastus',
      fetchFn: (async () =>
        new Response('Unauthorized subscription key', { status: 401 })) as typeof fetch,
    });
    await assert.rejects(
      () =>
        errAdapter.assess({
          audioBuffer: voicedWav,
          mimeType: 'audio/wav',
          targetText: 'Fish',
          locale: 'en-US',
        }),
      /HTTP 401/,
    );
  });

  test('createSpeechProviderAdapter selects Azure only when credentials exist and SPEECH_PROVIDER !== mock', () => {
    assert.ok(createSpeechProviderAdapter({ SPEECH_PROVIDER: 'mock', AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'r' }) instanceof MockSpeechAdapter);
    assert.ok(createSpeechProviderAdapter({}) instanceof MockSpeechAdapter);
    assert.ok(
      createSpeechProviderAdapter({
        SPEECH_PROVIDER: 'azure',
        AZURE_SPEECH_KEY: 'real-key',
        AZURE_SPEECH_REGION: 'southeastasia',
      }) instanceof AzureSpeechAdapter,
    );
  });
});

describe('Child-Friendly Feedback Rules (toStudentFeedback)', () => {
  test('maps >=85 to 3 stars, 60-84 to 2 stars, <60 to 1 star, and Inconclusive to 0 stars', () => {
    const tier3 = toStudentFeedback({
      status: 'Assessed',
      accuracyScore: 89.5,
      targetText: 'Banana',
    });
    assert.equal(tier3.starsEarned, 3);
    assert.equal(tier3.clarityLabel, 'Super Clear Voice!');
    assert.equal(tier3.feedbackCode, 'EXCELLENT_CLARITY');
    assert.equal(tier3.canRetry, true);

    const tier2 = toStudentFeedback({
      status: 'Assessed',
      accuracyScore: 72,
      targetText: 'Fish',
      phonemeScores: [
        { phoneme: '/f/', accuracyScore: 85 },
        { phoneme: '/ʃ/', accuracyScore: 58 },
      ],
    });
    assert.equal(tier2.starsEarned, 2);
    assert.equal(tier2.clarityLabel, 'Great Effort — Almost There!');
    assert.equal(tier2.feedbackCode, 'GOOD_EFFORT_ALMOST_THERE');
    assert.equal(tier2.canRetry, true);
    assert.ok(tier2.encouragementTip.includes('/ʃ/'));
    assert.deepEqual(tier2.focusPhonemes, ['/ʃ/']);

    const tier1 = toStudentFeedback({
      status: 'Assessed',
      accuracyScore: 42,
      targetText: 'Rabbit',
      articulationTip: 'Curl your tongue gently without touching the top.',
    });
    assert.equal(tier1.starsEarned, 1);
    assert.equal(tier1.clarityLabel, 'Nice Try — Keep Going!');
    assert.equal(tier1.feedbackCode, 'KEEP_PRACTISING');
    assert.equal(tier1.canRetry, true);

    const inconclusive = toStudentFeedback({
      status: 'Inconclusive',
      accuracyScore: null,
      targetText: 'Rabbit',
    });
    assert.equal(inconclusive.starsEarned, 0);
    assert.equal(inconclusive.clarityLabel, "Let's Try One More Time!");
    assert.equal(
      inconclusive.feedbackMessage,
      "We couldn't hear that clearly — let's try one more time!",
    );
    assert.equal(inconclusive.feedbackCode, 'NO_SPEECH_DETECTED');
    assert.equal(inconclusive.canRetry, true);
  });

  test('toTeacherDetail formats numeric/word/phoneme breakdown and handleFailedAssessment marks attempt Failed with recoverable 502 error', async () => {
    const repoBundle = createInMemoryAssessmentRepo();
    const stu = makeStudentProfile({
      id: crypto.randomUUID(),
      studentId: 'STU-HELPER-1',
      name: 'Farhan',
      classId: 'cls-alpha',
    });

    const pending = await repoBundle.repo.createPendingAttempt({
      studentId: stu.id,
      activityId: 'act-apple',
      word: 'Apple',
      targetText: 'Apple',
      audioUrl: '/api/assessments/recordings/att-helper-1',
      durationMs: 1100,
    });

    const err = await handleFailedAssessment({
      repo: repoBundle.repo,
      attemptId: pending.id,
      student: stu,
      error: new Error('Azure timeout'),
    });

    assert.ok(err instanceof AssessmentServiceError);
    assert.equal(err.statusCode, 502);
    assert.equal(err.recoverable, true);
    assert.equal(err.attempt?.assessmentStatus, 'Failed');
    assert.equal(err.attempt?.attemptStatus, 'Failed');
    assert.equal(err.feedback?.starsEarned, 0);

    const detail = toTeacherDetail({
      ...err.attempt!,
      assessmentStatus: 'Assessed',
      accuracyScore: 91,
      pronunciationScore: 92,
      fluencyScore: 90,
      completenessScore: 100,
      wordScores: [{ word: 'Apple', accuracyScore: 91, errorType: 'None' }],
      phonemeScores: [{ phoneme: 'ae', accuracyScore: 94 }],
      aiProvider: 'azure-speech',
      providerVersion: 'v1',
    });

    assert.equal(detail.attemptId, pending.id);
    assert.equal(detail.overallAccuracy, 91);
    assert.equal(detail.pronunciationScore, 92);
    assert.equal(detail.fluencyScore, 90);
    assert.equal(detail.completenessScore, 100);
    assert.equal(detail.wordScores.length, 1);
    assert.equal(detail.phonemeScores.length, 1);
    assert.equal(detail.aiProvider, 'azure-speech');
    assert.equal(detail.audioUrl, '/api/assessments/recordings/att-helper-1');
  });
});

describe('Assessment Service Idempotency & Express Controller Routes (/api/assessments)', () => {
  const ADMIN_ID = crypto.randomUUID();
  const TEACHER_A_ID = crypto.randomUUID();
  const TEACHER_B_ID = crypto.randomUUID();
  const STUDENT_1_ID = crypto.randomUUID();
  const STUDENT_2_ID = crypto.randomUUID();

  let tempDir = '';
  let baseUrl = '';
  let server: ReturnType<express.Express['listen']>;

  const students = new Map<string, StudentProfile>();
  const activities = new Map<string, ActivityLookupRecord>();
  const foreignActivityIds = new Set<string>();
  const localFiles = new Map<string, { filePath: string; mimeType: SupportedAudioMimeType }>();

  let providerCalls = 0;
  let shouldProviderFail = false;
  let rewardsEvalCalls = 0;
  let repoBundle = createInMemoryAssessmentRepo();

  const mockProvider: AssessmentProvider = {
    async assess(input) {
      providerCalls += 1;
      if (shouldProviderFail) {
        throw new Error('Simulated upstream speech timeout');
      }
      const delegate = new MockSpeechAdapter();
      return delegate.assess(input);
    },
  };

  const domainStore: AssessmentDomainStore = {
    async findStudentById(studentId) {
      return students.get(studentId) ?? null;
    },
    async findActivityById(activityId) {
      return activities.get(activityId) ?? null;
    },
    async isActivityForStudent(activityId) {
      return !foreignActivityIds.has(activityId);
    },
    async awardStarsAndCompleteWord(studentId, starsEarned) {
      const existing = students.get(studentId);
      if (!existing) throw new Error('Student not found');
      const updated: StudentProfile = {
        ...existing,
        stars: existing.stars + starsEarned,
        wordsCompletedToday: existing.wordsCompletedToday + 1,
        lastAccessedAt: new Date().toISOString(),
      };
      students.set(studentId, updated);
      return updated;
    },
    async findAttemptById(attemptId) {
      return repoBundle.attemptsById.get(attemptId) ?? null;
    },
    async isTeacherAssignedToStudent(teacherId, studentId) {
      const stu = students.get(studentId);
      if (!stu) return false;
      if (teacherId === TEACHER_A_ID) return stu.classId === 'cls-alpha';
      if (teacherId === TEACHER_B_ID) return stu.classId === 'cls-beta';
      return false;
    },
  };

  function fakeRequireAuth(allowedRoles?: UserRole[]): RequestHandler {
    return (req, res, next) => {
      const header = req.headers['x-test-auth'];
      if (typeof header !== 'string') {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const [sub, role] = header.split(':') as [string, UserRole];
      if (allowedRoles && !allowedRoles.includes(role)) {
        res.status(403).json({ error: 'You do not have permission to perform this action.' });
        return;
      }
      (req as unknown as { auth: { sub: string; role: UserRole; name: string; exp: number } }).auth =
        {
          sub,
          role,
          name: 'Test Caller',
          exp: Date.now() + 60_000,
        };
      next();
    };
  }

  async function fakeStoreRecording(params: {
    studentId: string;
    attemptId: string;
    buffer: Buffer;
    mimeType: string;
  }): Promise<StoredRecordingResult> {
    const validated = validateAudioBuffer(params.buffer, params.mimeType);
    const filePath = path.join(tempDir, `${params.attemptId}.${validated.extension}`);
    await fs.writeFile(filePath, params.buffer);
    localFiles.set(params.attemptId, {
      filePath,
      mimeType: validated.normalizedMimeType,
    });
    return {
      ...validated,
      audioUrl: `/api/assessments/recordings/${encodeURIComponent(params.attemptId)}`,
      recordingRef: `local://${params.attemptId}.${validated.extension}`,
      storageBackend: 'local',
    };
  }

  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'speaksteps-assessment-test-'));

    // Build dynamic service wrapper delegating to current repoBundle per test
    const dynamicRepo: AssessmentRepository = {
      findByClientAttemptId: (...args) => repoBundle.repo.findByClientAttemptId(...args),
      createPendingAttempt: (...args) => repoBundle.repo.createPendingAttempt(...args),
      markAssessed: (...args) => repoBundle.repo.markAssessed(...args),
      markInconclusive: (...args) => repoBundle.repo.markInconclusive(...args),
      markFailed: (...args) => repoBundle.repo.markFailed(...args),
      listStudentAttempts: (...args) => repoBundle.repo.listStudentAttempts(...args),
    };

    const service = createAssessmentService({
      repo: dynamicRepo,
      provider: mockProvider,
      store: domainStore,
      storeRecordingFn: fakeStoreRecording,
      evaluateRewardsFn: async (studentId): Promise<AssessmentRewardsPayload> => {
        rewardsEvalCalls += 1;
        const stu = students.get(studentId)!;
        return {
          studentId: stu.id,
          stars: stu.stars,
          completions: 1,
          pointsPerActivity: 3,
          earnedBadges: stu.badges.map((name) => ({ name, description: '' })),
          lockedBadges: [],
          recent: [],
        };
      },
    });

    const app = express();
    app.use(express.json());
    app.use(
      '/api/assessments',
      createAssessmentRouter({
        service,
        requireAuth: fakeRequireAuth,
        resolveLocalRecordingFn: async (attemptId) => localFiles.get(attemptId) ?? null,
        fetchSupabaseRecordingFn: async ({ bucket, objectKey, redirectOnly }) => {
          if (bucket === 'recordings' && objectKey === 'supa/sample.wav') {
            if (redirectOnly) {
              return { signedUrl: 'https://example.supabase.co/storage/v1/signed/sample.wav' };
            }
            return {
              buffer: buildPcm16MonoWav({ durationMs: 500, amplitude: 0.25 }),
              mimeType: 'audio/wav',
            };
          }
          return null;
        },
      }),
    );

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  beforeEach(() => {
    providerCalls = 0;
    shouldProviderFail = false;
    rewardsEvalCalls = 0;
    repoBundle = createInMemoryAssessmentRepo();
    students.clear();
    activities.clear();
    foreignActivityIds.clear();
    localFiles.clear();

    students.set(
      STUDENT_1_ID,
      makeStudentProfile({
        id: STUDENT_1_ID,
        studentId: 'STU-001',
        name: 'Amina Zahra',
        classId: 'cls-alpha',
        stars: 10,
      }),
    );
    students.set(
      STUDENT_2_ID,
      makeStudentProfile({
        id: STUDENT_2_ID,
        studentId: 'STU-002',
        name: 'Daniel Lim',
        classId: 'cls-beta',
        stars: 4,
      }),
    );

    activities.set('act-apple', {
      id: 'act-apple',
      word: 'Apple',
      phonetic: '/æ/ /p/ /əl/',
      articulationTip: 'Open your mouth wide for /æ/, then press lips gently for /p/.',
    });
  });

  test('POST /api/assessments/attempts assesses audio, awards stars, and replays idempotent clientAttemptId without double-awarding', async () => {
    const voicedWav = buildPcm16MonoWav({ durationMs: 1000, amplitude: 0.4 });
    const clientAttemptId = `client-${crypto.randomUUID()}`;

    const buildForm = () => {
      const fd = new FormData();
      fd.append('audio', new Blob([voicedWav], { type: 'audio/wav' }), 'attempt.wav');
      fd.append('activityId', 'act-apple');
      fd.append('clientAttemptId', clientAttemptId);
      fd.append('locale', 'en-US');
      return fd;
    };

    // First submission
    const res1 = await fetch(`${baseUrl}/api/assessments/attempts`, {
      method: 'POST',
      headers: { 'x-test-auth': `${STUDENT_1_ID}:Student` },
      body: buildForm(),
    });
    assert.equal(res1.status, 201);
    const body1 = (await res1.json()) as SubmitAudioAttemptResult;

    assert.equal(body1.idempotentReplay, false);
    assert.equal(body1.assessment.status, 'Assessed');
    assert.ok(typeof body1.assessment.overallAccuracy === 'number');
    assert.ok(body1.feedback.starsEarned >= 1 && body1.feedback.starsEarned <= 3);
    const expectedStars = 10 + body1.feedback.starsEarned;
    assert.equal(body1.student.stars, expectedStars);
    assert.equal(body1.rewards?.stars, expectedStars);
    assert.equal(providerCalls, 1);
    assert.equal(rewardsEvalCalls, 1);

    // Second submission with identical clientAttemptId -> idempotent replay!
    const res2 = await fetch(`${baseUrl}/api/assessments/attempts`, {
      method: 'POST',
      headers: { 'x-test-auth': `${STUDENT_1_ID}:Student` },
      body: buildForm(),
    });
    assert.equal(res2.status, 200);
    const body2 = (await res2.json()) as SubmitAudioAttemptResult;

    assert.equal(body2.idempotentReplay, true);
    assert.equal(body2.attempt.attemptId, body1.attempt.attemptId);
    assert.equal(body2.student.stars, expectedStars); // NOT double-awarded!
    assert.equal(students.get(STUDENT_1_ID)!.stars, expectedStars);
    assert.equal(providerCalls, 1); // speech provider NOT called a second time
    assert.equal(rewardsEvalCalls, 1); // rewards NOT re-synced
  });

  test("rejects a recording for another teacher's activity without storing or scoring it", async () => {
    foreignActivityIds.add('act-apple');
    const fd = new FormData();
    const wav = buildPcm16MonoWav({ durationMs: 1000, amplitude: 0.4 });
    fd.append('audio', new Blob([wav], { type: 'audio/wav' }), 'attempt.wav');
    fd.append('activityId', 'act-apple');
    const res = await fetch(`${baseUrl}/api/assessments/attempts`, {
      method: 'POST',
      headers: { 'x-test-auth': `${STUDENT_1_ID}:Student` },
      body: fd,
    });
    assert.equal(res.status, 403);
    assert.equal(((await res.json()) as { code: string }).code, 'ACTIVITY_NOT_ASSIGNED');
    assert.equal(providerCalls, 0);
    assert.equal(repoBundle.attemptsById.size, 0);
  });

  test('near-silent WAV returns Inconclusive with 0 stars and skips external speech provider', async () => {
    const silentWav = buildPcm16MonoWav({ durationMs: 1000, amplitude: 0 });
    const fd = new FormData();
    fd.append('audio', new Blob([silentWav], { type: 'audio/wav' }), 'silent.wav');
    fd.append('activityId', 'act-apple');

    const res = await fetch(`${baseUrl}/api/assessments/attempts`, {
      method: 'POST',
      headers: { 'x-test-auth': `${STUDENT_1_ID}:Student` },
      body: fd,
    });
    assert.equal(res.status, 201);
    const body = (await res.json()) as SubmitAudioAttemptResult;

    assert.equal(body.assessment.status, 'Inconclusive');
    assert.equal(body.assessment.overallAccuracy, null);
    assert.equal(body.feedback.starsEarned, 0);
    assert.equal(
      body.feedback.feedbackMessage,
      "We couldn't hear that clearly — let's try one more time!",
    );
    assert.equal(body.student.stars, 10);
    assert.equal(providerCalls, 0);
  });

  test('handles MulterError cleanly as HTTP 400 JSON and provider failure as recoverable HTTP 502 JSON', async () => {
    // Unexpected field name triggers MulterError('LIMIT_UNEXPECTED_FILE')
    const badFieldForm = new FormData();
    badFieldForm.append('wrong_field', new Blob([Buffer.alloc(2048)], { type: 'audio/wav' }), 'a.wav');
    badFieldForm.append('activityId', 'act-apple');

    const multerRes = await fetch(`${baseUrl}/api/assessments/attempts`, {
      method: 'POST',
      headers: { 'x-test-auth': `${STUDENT_1_ID}:Student` },
      body: badFieldForm,
    });
    assert.equal(multerRes.status, 400);
    const multerBody = (await multerRes.json()) as { code: string; childMessage: string };
    assert.equal(multerBody.code, 'LIMIT_UNEXPECTED_FILE');
    assert.equal(typeof multerBody.childMessage, 'string');

    // Provider outage -> persists Failed attempt and returns recoverable 502 JSON
    shouldProviderFail = true;
    const voicedWav = buildPcm16MonoWav({ durationMs: 900, amplitude: 0.35 });
    const fd = new FormData();
    fd.append('audio', new Blob([voicedWav], { type: 'audio/wav' }), 'voiced.wav');
    fd.append('activityId', 'act-apple');

    const failRes = await fetch(`${baseUrl}/api/assessments/attempts`, {
      method: 'POST',
      headers: { 'x-test-auth': `${STUDENT_1_ID}:Student` },
      body: fd,
    });
    assert.equal(failRes.status, 502);
    const failBody = (await failRes.json()) as {
      recoverable: boolean;
      attempt: AssessmentAttemptResponseDto;
      feedback: StudentFeedbackDto;
    };
    assert.equal(failBody.recoverable, true);
    assert.equal(failBody.attempt.assessmentStatus, 'Failed');
    assert.equal(failBody.attempt.attemptStatus, 'Failed');
    assert.equal(failBody.feedback.starsEarned, 0);
  });

  test('enforces Student, Teacher, and Administrator authorization across history, attempt detail, and recording stream endpoints', async () => {
    const voicedWav = buildPcm16MonoWav({ durationMs: 800, amplitude: 0.35 });
    const fd = new FormData();
    fd.append('audio', new Blob([voicedWav], { type: 'audio/wav' }), 'apple.wav');
    fd.append('activityId', 'act-apple');

    const createRes = await fetch(`${baseUrl}/api/assessments/attempts`, {
      method: 'POST',
      headers: { 'x-test-auth': `${STUDENT_1_ID}:Student` },
      body: fd,
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as SubmitAudioAttemptResult;
    const attemptId = created.attempt.attemptId;

    // GET /api/assessments/history for Student 1
    const histRes = await fetch(
      `${baseUrl}/api/assessments/history?activityId=act-apple&limit=5`,
      {
        headers: { 'x-test-auth': `${STUDENT_1_ID}:Student` },
      },
    );
    assert.equal(histRes.status, 200);
    const histBody = (await histRes.json()) as { attempts: AssessmentAttemptResponseDto[] };
    assert.equal(histBody.attempts.length, 1);
    assert.equal(histBody.attempts[0]!.attemptId, attemptId);

    // Student 2 cannot access Student 1's attempt or recording
    const stu2Attempt = await fetch(`${baseUrl}/api/assessments/attempts/${attemptId}`, {
      headers: { 'x-test-auth': `${STUDENT_2_ID}:Student` },
    });
    assert.equal(stu2Attempt.status, 403);

    const stu2Rec = await fetch(`${baseUrl}/api/assessments/recordings/${attemptId}`, {
      headers: { 'x-test-auth': `${STUDENT_2_ID}:Student` },
    });
    assert.equal(stu2Rec.status, 403);

    // Teacher A (Class Alpha) CAN access Student 1's attempt & recording; Teacher B (Class Beta) CANNOT
    const teacherAView = await fetch(`${baseUrl}/api/assessments/attempts/${attemptId}`, {
      headers: { 'x-test-auth': `${TEACHER_A_ID}:Teacher` },
    });
    assert.equal(teacherAView.status, 200);

    const teacherBView = await fetch(`${baseUrl}/api/assessments/attempts/${attemptId}`, {
      headers: { 'x-test-auth': `${TEACHER_B_ID}:Teacher` },
    });
    assert.equal(teacherBView.status, 403);

    // Administrator CAN access any attempt and stream the WAV recording
    const adminView = await fetch(`${baseUrl}/api/assessments/attempts/${attemptId}`, {
      headers: { 'x-test-auth': `${ADMIN_ID}:Administrator` },
    });
    assert.equal(adminView.status, 200);

    const recRes = await fetch(`${baseUrl}/api/assessments/recordings/${attemptId}`, {
      headers: { 'x-test-auth': `${STUDENT_1_ID}:Student` },
    });
    assert.equal(recRes.status, 200);
    assert.equal(recRes.headers.get('content-type'), 'audio/wav');
    assert.equal(recRes.headers.get('content-length'), String(voicedWav.length));
    const streamedBytes = Buffer.from(await recRes.arrayBuffer());
    assert.equal(streamedBytes.equals(voicedWav), true);

    // Verify Supabase Storage recording streaming & signed-URL redirect fallback
    const storedRecord = repoBundle.attemptsById.get(attemptId)!;
    storedRecord.recordingRef = 'supabase://recordings/supa/sample.wav';

    const supaStreamRes = await fetch(`${baseUrl}/api/assessments/recordings/${attemptId}`, {
      headers: { 'x-test-auth': `${TEACHER_A_ID}:Teacher` },
    });
    assert.equal(supaStreamRes.status, 200);
    assert.equal(supaStreamRes.headers.get('content-type'), 'audio/wav');
    const supaBytes = Buffer.from(await supaStreamRes.arrayBuffer());
    assert.ok(supaBytes.length > 1024);

    const supaRedirectRes = await fetch(
      `${baseUrl}/api/assessments/recordings/${attemptId}?redirect=true`,
      {
        headers: { 'x-test-auth': `${ADMIN_ID}:Administrator` },
        redirect: 'manual',
      },
    );
    assert.equal(supaRedirectRes.status, 302);
    assert.equal(
      supaRedirectRes.headers.get('location'),
      'https://example.supabase.co/storage/v1/signed/sample.wav',
    );
  });
});

describe('End-to-End Integration with Progress & Reports (repository.ts + routes.ts)', () => {
  test('excludes Pending Sync from averages, includes Assessed 0-100 accuracy, and preserves Inconclusive and Failed statuses', async () => {
    const TEACHER_ID = crypto.randomUUID();
    const STUDENT_UUID = crypto.randomUUID();
    const CLASS_ID = 'cls-e2e-alpha';
    const ACTIVITY_ID = 'act-e2e-apple';
    const FIXED_TIME = new Date('2026-12-26T02:00:00.000Z');

    const repoBundle = createInMemoryAssessmentRepo();

    // 1. Create two Assessed attempts (80% and 90% -> expected average 85%)
    const assessed1 = await repoBundle.repo.createPendingAttempt({
      studentId: STUDENT_UUID,
      activityId: ACTIVITY_ID,
      word: 'Apple',
      targetText: 'Apple',
      targetPhonemes: ['/æ/', '/p/', '/əl/'],
      audioUrl: '/api/assessments/recordings/att-assessed-1',
      audioMimeType: 'audio/wav',
      durationMs: 1200,
      recordedAt: FIXED_TIME,
    });
    await repoBundle.repo.markAssessed(assessed1.id, {
      spokenText: 'Apple',
      accuracyScore: 80,
      fluencyScore: 82,
      completenessScore: 100,
      pronunciationScore: 84,
      wordScores: [{ word: 'Apple', accuracyScore: 80, errorType: 'None' }],
      phonemeScores: [
        { phoneme: 'æ', accuracyScore: 78 },
        { phoneme: 'p', accuracyScore: 82 },
      ],
      clarityLabel: 'Great Effort — Almost There!',
      feedbackMessage: 'Warm effort saying Apple!',
      encouragementTip: 'Open wide on /æ/.',
      feedbackCode: 'GOOD_EFFORT_ALMOST_THERE',
      starsEarned: 2,
      aiProvider: 'azure-speech',
      providerVersion: 'v1',
      assessedAt: FIXED_TIME,
    });

    const assessed2 = await repoBundle.repo.createPendingAttempt({
      studentId: STUDENT_UUID,
      activityId: ACTIVITY_ID,
      word: 'Apple',
      targetText: 'Apple',
      targetPhonemes: ['/æ/', '/p/', '/əl/'],
      audioUrl: '/api/assessments/recordings/att-assessed-2',
      audioMimeType: 'audio/wav',
      durationMs: 1400,
      recordedAt: new Date(FIXED_TIME.getTime() + 60_000),
    });
    await repoBundle.repo.markAssessed(assessed2.id, {
      spokenText: 'Apple',
      accuracyScore: 90,
      fluencyScore: 91,
      completenessScore: 100,
      pronunciationScore: 92,
      wordScores: [{ word: 'Apple', accuracyScore: 90, errorType: 'None' }],
      phonemeScores: [
        { phoneme: 'æ', accuracyScore: 90 },
        { phoneme: 'p', accuracyScore: 90 },
      ],
      clarityLabel: 'Super Clear Voice!',
      feedbackMessage: 'Awesome job saying Apple!',
      encouragementTip: 'Keep shining!',
      feedbackCode: 'EXCELLENT_CLARITY',
      starsEarned: 3,
      aiProvider: 'azure-speech',
      providerVersion: 'v1',
      assessedAt: new Date(FIXED_TIME.getTime() + 60_000),
    });

    // 2. Create an Inconclusive attempt (accuracyScore = null, must NOT be averaged as 0%)
    const inconclusive = await repoBundle.repo.createPendingAttempt({
      studentId: STUDENT_UUID,
      activityId: ACTIVITY_ID,
      word: 'Apple',
      targetText: 'Apple',
      durationMs: 900,
      recordedAt: new Date(FIXED_TIME.getTime() + 120_000),
    });
    await repoBundle.repo.markInconclusive(inconclusive.id, {
      clarityLabel: "Let's Try One More Time!",
      feedbackMessage: "We couldn't hear that clearly — let's try one more time!",
      encouragementTip: 'Move closer to the microphone.',
      feedbackCode: 'NO_SPEECH_DETECTED',
      aiProvider: 'azure-speech',
      assessedAt: new Date(FIXED_TIME.getTime() + 120_000),
    });

    // 3. Create a Failed attempt (attemptStatus = 'Failed', assessmentStatus = 'Failed', accuracyScore = null)
    const failed = await repoBundle.repo.createPendingAttempt({
      studentId: STUDENT_UUID,
      activityId: ACTIVITY_ID,
      word: 'Apple',
      targetText: 'Apple',
      durationMs: 1000,
      recordedAt: new Date(FIXED_TIME.getTime() + 180_000),
    });
    await repoBundle.repo.markFailed(failed.id, {
      attemptStatus: 'Failed',
      aiProvider: 'azure-speech',
      errorMessage: 'Upstream provider timeout',
      assessedAt: new Date(FIXED_TIME.getTime() + 180_000),
    });

    // 4. Create an unsynced Pending Sync attempt (even if a raw row existed with Pending Sync, it must be excluded!)
    const pendingSync = await repoBundle.repo.createPendingAttempt({
      studentId: STUDENT_UUID,
      activityId: ACTIVITY_ID,
      word: 'Apple',
      targetText: 'Apple',
      attemptStatus: 'Pending Sync',
      syncStatus: 'PENDING',
      durationMs: 1100,
      recordedAt: new Date(FIXED_TIME.getTime() + 240_000),
    });

    // Wire real createPrismaProgressRepository against fake PrismaClient + pg.Pool exposing our schema & rows
    const allAttemptRows = () =>
      Array.from(repoBundle.attemptsById.values()).filter(
        (r) => r.studentId === STUDENT_UUID,
      );

    const fakePrisma = {
      rolePermission: {
        findMany: async () => [],
      },
      staffUser: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === TEACHER_ID
            ? {
                id: TEACHER_ID,
                name: 'Cikgu Hana',
                email: 'hana@ppdk.usm.my',
                role: 'Teacher',
                status: 'Active',
                assignedClassIds: [CLASS_ID],
                registeredAt: '2026-12-01',
                passwordHash: '',
                createdAt: FIXED_TIME,
              }
            : null,
        findMany: async () => [
          {
            id: TEACHER_ID,
            name: 'Cikgu Hana',
            email: 'hana@ppdk.usm.my',
            role: 'Teacher',
            status: 'Active',
            assignedClassIds: [CLASS_ID],
            registeredAt: '2026-12-01',
            passwordHash: '',
            createdAt: FIXED_TIME,
          },
        ],
      },
      classroom: {
        findMany: async () => [
          {
            id: CLASS_ID,
            classCode: 'PPDK-E2E',
            name: 'Starlight Room',
            teacherId: TEACHER_ID,
            createdAt: FIXED_TIME,
          },
        ],
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === CLASS_ID
            ? {
                id: CLASS_ID,
                classCode: 'PPDK-E2E',
                name: 'Starlight Room',
                teacherId: TEACHER_ID,
                createdAt: FIXED_TIME,
              }
            : null,
      },
      student: {
        findUnique: async ({ where }: { where: { id?: string } }) =>
          where.id === STUDENT_UUID
            ? {
                id: STUDENT_UUID,
                studentId: 'STU-E2E-01',
                name: 'Amina Zahra',
                status: 'Active',
                authReference: 'STU-E2E-01',
                classId: CLASS_ID,
                avatar: 'amina',
                pinSet: true,
                pinHash: 'hash',
                guardianContact: '',
                teacherNotes: '',
                stars: 15,
                badges: ['First Word'],
                dailyGoalWords: 5,
                wordsCompletedToday: 2,
                dailyGoalDate: '',
                currentStreak: 0,
                longestStreak: 0,
                lastGoalCompletedDate: '',
                createdAt: FIXED_TIME,
                lastAccessedAt: FIXED_TIME,
                prefTextSize: 'Large (Recommended)',
                prefAudioSpeed: 'Slow & Clear (0.85x)',
                prefSoundEnabled: true,
                prefHighContrast: false,
                prefReducedMotion: true,
                prefTextToSpeech: true,
                prefAudioMode: 'BOTH',
                prefFontScale: 1.125,
                learningLevel: 'BEGINNER',
                individualGoals: '',
                accessMethod: 'PICTURE_PIN',
              }
            : null,
        findFirst: async () => null,
        findMany: async () => [],
      },
      practiceAttempt: {
        findMany: async () => allAttemptRows(),
      },
      activityLog: {
        findMany: async () => [],
      },
    } as unknown as PrismaClient;

    const fakePool = {
      query: async (sql: string) => {
        if (sql.includes('information_schema.columns')) {
          const paCols = [
            'id',
            'studentId',
            'activityId',
            'accuracyScore',
            'assessmentStatus',
            'attemptStatus',
            'audioUrl',
            'durationMs',
            'wordScores',
            'phonemeScores',
            'aiProvider',
            'targetPhonemes',
          ].map((column_name) => ({
            table_name: 'practice_attempts',
            column_name,
          }));
          const assessCols = [
            'id',
            'attemptId',
            'studentId',
            'provider',
            'overallAccuracy',
            'assessmentStatus',
            'wordScores',
            'phonemeScores',
            'assessedAt',
          ].map((column_name) => ({
            table_name: 'pronunciation_assessments',
            column_name,
          }));
          const lessonCols = [
            'id',
            'title',
            'activityType',
            'difficultyLevel',
            'isPublished',
            'classIds',
            'createdAt',
          ].map((column_name) => ({
            table_name: 'lesson_activities',
            column_name,
          }));
          const targetCols = ['lessonActivityId', 'targetText', 'phonemes', 'orderIndex'].map(
            (column_name) => ({
              table_name: 'pronunciation_targets',
              column_name,
            }),
          );
          return { rows: [...paCols, ...assessCols, ...lessonCols, ...targetCols] };
        }

        if (sql.includes('FROM "lesson_activities"')) {
          return {
            rows: [
              {
                id: ACTIVITY_ID,
                title: 'Apple',
                activityType: 'WORD',
                difficultyLevel: 'BEGINNER',
                isPublished: true,
                classIds: [CLASS_ID],
                createdBy: TEACHER_ID,
                createdAt: FIXED_TIME,
              },
            ],
          };
        }

        if (sql.includes('FROM "pronunciation_targets"')) {
          return {
            rows: [
              {
                lessonActivityId: ACTIVITY_ID,
                targetText: 'Apple',
                phonemes: ['/æ/', '/p/', '/əl/'],
                orderIndex: 0,
              },
            ],
          };
        }

        if (sql.includes('FROM "practice_attempts"')) {
          return {
            rows: allAttemptRows().map((r) => ({
              id: r.id,
              accuracyScore: r.accuracyScore,
              assessmentStatus: r.assessmentStatus,
              attemptStatus: r.attemptStatus,
              audioUrl: r.audioUrl,
              durationMs: r.durationMs,
              wordScores: r.wordScores,
              phonemeScores: r.phonemeScores,
              aiProvider: r.aiProvider,
              targetPhonemes: r.targetPhonemes,
            })),
          };
        }

        if (sql.includes('FROM "pronunciation_assessments"')) {
          return {
            rows: allAttemptRows()
              .filter((r) => r.assessmentResult !== null)
              .map((r) => {
                const ar = r.assessmentResult!;
                return {
                  rec_id: ar.id,
                  linked_attempt_id: ar.attemptId,
                  act_id: null,
                  word_val: null,
                  acc_val: ar.overallAccuracy,
                  status_val: ar.assessmentStatus,
                  att_status_val: null,
                  feedback_val: null,
                  audio_val: null,
                  dur_sec: null,
                  dur_ms: null,
                  word_acc: ar.wordScores,
                  phoneme_acc: ar.phonemeScores,
                  provider_val: ar.provider,
                  stars_val: null,
                  created_val: ar.assessedAt,
                };
              }),
          };
        }

        return { rows: [] };
      },
    } as unknown as pg.Pool;

    const progressRepo = createPrismaProgressRepository(
      () => fakePrisma,
      () => fakePool,
    );

    const app = express();
    app.use(
      '/api',
      createProgressRouter({
        repo: progressRepo,
        requireAuth: () => (req, _res, next) => {
          (
            req as unknown as {
              auth: { sub: string; role: UserRole; name: string; exp: number };
            }
          ).auth = {
            sub: TEACHER_ID,
            role: 'Teacher',
            name: 'Cikgu Hana',
            exp: Date.now() + 60_000,
          };
          next();
        },
        now: () => new Date('2026-12-26T03:00:00.000Z'),
      }),
    );

    const srv = await new Promise<ReturnType<express.Express['listen']>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const port = (srv.address() as AddressInfo).port;
      const urlBase = `http://127.0.0.1:${port}`;

      // A. GET /api/students/:studentId/progress
      const progRes = await fetch(`${urlBase}/api/students/${STUDENT_UUID}/progress`);
      assert.equal(progRes.status, 200);
      const progBody = (await progRes.json()) as StudentProgressResponseDto;

      // 4 synced attempts (Pending Sync excluded!), 2 valid Assessed attempts averaging (80 + 90)/2 = 85%
      assert.equal(progBody.summary.totalPracticeAttempts, 4);
      assert.equal(progBody.summary.validAssessmentCount, 2);
      assert.equal(progBody.summary.averagePronunciationAccuracy, 85);

      // B. GET /api/students/:studentId/attempts
      const attRes = await fetch(`${urlBase}/api/students/${STUDENT_UUID}/attempts`);
      assert.equal(attRes.status, 200);
      const attBody = (await attRes.json()) as PaginatedAttemptsResponseDto;

      assert.equal(attBody.totalItems, 4);
      assert.equal(
        attBody.items.some((i) => i.id === pendingSync.id),
        false,
        'Pending Sync attempt must not appear in synced teacher attempt reports',
      );

      const byId = new Map(attBody.items.map((item) => [item.id, item]));
      assert.equal(byId.get(assessed1.id)?.assessmentStatus, 'Assessed');
      assert.equal(byId.get(assessed1.id)?.accuracyScore, 80);
      assert.equal(byId.get(assessed1.id)?.wordLevelAccuracy?.[0]?.accuracy, 80);
      assert.equal(byId.get(assessed1.id)?.phonemeLevelAccuracy?.length, 2);
      assert.equal(byId.get(assessed2.id)?.assessmentStatus, 'Assessed');
      assert.equal(byId.get(assessed2.id)?.accuracyScore, 90);

      // Inconclusive & Failed preserve exact statuses and null accuracyScore (never 0%)
      assert.equal(byId.get(inconclusive.id)?.assessmentStatus, 'Inconclusive');
      assert.equal(byId.get(inconclusive.id)?.accuracyScore, null);
      assert.equal(byId.get(failed.id)?.assessmentStatus, 'Failed');
      assert.equal(byId.get(failed.id)?.attemptStatus, 'Failed');
      assert.equal(byId.get(failed.id)?.accuracyScore, null);

      // C. GET /api/students/:studentId/assessments
      const assRes = await fetch(`${urlBase}/api/students/${STUDENT_UUID}/assessments`);
      assert.equal(assRes.status, 200);
      const assBody = (await assRes.json()) as StudentAssessmentsResponseDto;

      assert.equal(assBody.validAssessmentCount, 2);
      assert.equal(assBody.averageAccuracy, 85);
      assert.equal(assBody.assessments.length, 4);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });
});

describe('Daily Goal Progress & Continuous Streak (studentDto)', () => {
  test('increments continuous streak on consecutive days completing daily goal and resets after missed day', () => {
    const day1 = new Date(2026, 11, 28, 10, 0, 0);
    const day2 = new Date(2026, 11, 29, 10, 0, 0);
    const day4 = new Date(2026, 11, 31, 10, 0, 0);

    let state = {
      dailyGoalWords: 2,
      wordsCompletedToday: 0,
      dailyGoalDate: '',
      currentStreak: 0,
      longestStreak: 0,
      lastGoalCompletedDate: '',
    };

    // Day 1: 1st word -> goal not reached yet
    state = advanceDailyGoalProgress(state, day1);
    assert.equal(state.wordsCompletedToday, 1);
    assert.equal(state.currentStreak, 0);

    // Day 1: 2nd word -> goal reached -> streak = 1
    state = advanceDailyGoalProgress(state, day1);
    assert.equal(state.wordsCompletedToday, 2);
    assert.equal(state.currentStreak, 1);
    assert.equal(state.longestStreak, 1);
    assert.equal(state.lastGoalCompletedDate, '2026-12-28');

    // Day 1: 3rd extra word -> does not double-increment streak on the same day
    state = advanceDailyGoalProgress(state, day1);
    assert.equal(state.wordsCompletedToday, 3);
    assert.equal(state.currentStreak, 1);

    // Day 2 morning before practice: wordsCompletedToday resets to 0, streak stays 1
    const day2Start = computeEffectiveDailyGoalState(state, day2);
    assert.equal(day2Start.wordsCompletedToday, 0);
    assert.equal(day2Start.currentStreak, 1);

    // Day 2: complete 2 words -> consecutive day -> streak = 2
    state = advanceDailyGoalProgress(state, day2);
    assert.equal(state.wordsCompletedToday, 1);
    assert.equal(state.currentStreak, 1);
    state = advanceDailyGoalProgress(state, day2);
    assert.equal(state.wordsCompletedToday, 2);
    assert.equal(state.currentStreak, 2);
    assert.equal(state.longestStreak, 2);

    // Day 4 (missed Day 3): effective currentStreak resets to 0, longestStreak stays 2
    const day4Start = computeEffectiveDailyGoalState(state, day4);
    assert.equal(day4Start.wordsCompletedToday, 0);
    assert.equal(day4Start.currentStreak, 0);
    assert.equal(day4Start.longestStreak, 2);

    // Day 4: completing daily goal starts a fresh 1-day streak while preserving longestStreak = 2
    state = advanceDailyGoalProgress(state, day4);
    state = advanceDailyGoalProgress(state, day4);
    assert.equal(state.currentStreak, 1);
    assert.equal(state.longestStreak, 2);
  });
});
