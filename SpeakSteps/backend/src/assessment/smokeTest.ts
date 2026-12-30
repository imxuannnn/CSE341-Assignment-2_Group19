/**
 * Standalone Automated Smoke Test for the Audio Recording & AI Pronunciation Assessment module.
 *
 * Usage:
 *   npm run test:smoke
 *
 * Configurable env vars:
 *   BASE_URL           (default: http://localhost:3000)
 *   SMOKE_STUDENT_ID   (default: STU-104)
 *   SMOKE_STUDENT_PIN  (default: 1234)
 */

import crypto from 'node:crypto';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const BASE_URL = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const STUDENT_CODE = (process.env.SMOKE_STUDENT_ID || 'STU-104').trim();
const STUDENT_PIN = (process.env.SMOKE_STUDENT_PIN || '1234').trim();

interface CheckResult {
  step: string;
  status: 'PASS' | 'FAIL';
  detail: string;
}

const results: CheckResult[] = [];

function recordPass(step: string, detail: string): void {
  results.push({ step, status: 'PASS', detail });
}

function recordFail(step: string, detail: string): void {
  results.push({ step, status: 'FAIL', detail });
}

/**
 * Synthesize a valid 16kHz, 16-bit signed LE mono PCM WAV buffer in memory.
 */
function buildPcm16MonoWav(params: {
  durationMs: number;
  amplitude: number;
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
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // Mono (1 channel)
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byteRate
  buffer.writeUInt16LE(2, 32); // blockAlign
  buffer.writeUInt16LE(16, 34); // bitsPerSample
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    // Slight pitch modulation + envelope so voiced buffer has realistic energy
    const freq = frequencyHz + Math.sin(2 * Math.PI * 3 * t) * 25;
    const env = Math.min(1, t / 0.05) * Math.min(1, (params.durationMs / 1000 - t) / 0.05);
    const sample = Math.sin(2 * Math.PI * freq * t) * params.amplitude * Math.max(0.2, env);
    const intVal = Math.max(-32767, Math.min(32767, Math.round(sample * 32767)));
    buffer.writeInt16LE(intVal, 44 + i * 2);
  }

  return buffer;
}

function inferStorageBackend(audioUrl: string | null | undefined): string {
  if (!audioUrl) return 'none';
  if (/^https?:\/\//i.test(audioUrl)) return 'supabase';
  if (audioUrl.startsWith('/api/assessments/recordings/')) return 'local';
  return 'unknown';
}

function printSummaryTable(meta: {
  provider: string;
  storageBackend: string;
  accuracyScore: string;
  assessmentStatus: string;
  attemptId: string;
}): void {
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;

  console.log('\n======================================================================');
  console.log(' SpeakSteps Assessment Smoke Test Summary');
  console.log('======================================================================');
  console.log(` Target Server     : ${BASE_URL}`);
  console.log(` Student           : ${STUDENT_CODE}`);
  console.log(` Attempt ID        : ${meta.attemptId}`);
  console.log(` Speech Provider   : ${meta.provider}`);
  console.log(` Storage Backend   : ${meta.storageBackend}`);
  console.log(` Assessment Status : ${meta.assessmentStatus}`);
  console.log(` Accuracy Score    : ${meta.accuracyScore}`);
  console.log('----------------------------------------------------------------------');
  console.log(`${'STATUS'.padEnd(8)} | ${'CHECK'.padEnd(32)} | DETAIL`);
  console.log('----------------------------------------------------------------------');
  for (const row of results) {
    console.log(`${row.status.padEnd(8)} | ${row.step.padEnd(32)} | ${row.detail}`);
  }
  console.log('----------------------------------------------------------------------');
  console.log(` Result: ${passed} PASSED, ${failed} FAILED`);
  console.log('======================================================================\n');
}

async function run(): Promise<number> {
  const summaryMeta = {
    provider: 'n/a',
    storageBackend: 'n/a',
    accuracyScore: 'n/a',
    assessmentStatus: 'n/a',
    attemptId: 'n/a',
  };

  try {
    // 0. Health check
    const healthRes = await fetch(`${BASE_URL}/api/health`);
    if (!healthRes.ok) {
      throw new Error(`Health endpoint returned HTTP ${healthRes.status}`);
    }
    recordPass('Server Health Check', `GET /api/health -> HTTP ${healthRes.status}`);

    // 1a. Lookup student by code
    const lookupRes = await fetch(`${BASE_URL}/api/auth/student-lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: STUDENT_CODE }),
    });
    const lookupBody = (await lookupRes.json().catch(() => ({}))) as {
      student?: { id: string; studentId: string; name: string };
      error?: string;
    };
    if (!lookupRes.ok || !lookupBody.student?.id) {
      throw new Error(
        `Student lookup failed for "${STUDENT_CODE}" (HTTP ${lookupRes.status}): ${lookupBody.error ?? 'Unknown error'}`,
      );
    }
    const studentRecordId = lookupBody.student.id;

    // 1b. Student PIN login
    const loginRes = await fetch(`${BASE_URL}/api/auth/student-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentRecordId, pin: STUDENT_PIN }),
    });
    const loginBody = (await loginRes.json().catch(() => ({}))) as {
      token?: string;
      student?: { id: string; name: string; stars: number };
      error?: string;
    };
    if (!loginRes.ok || !loginBody.token || !loginBody.student) {
      throw new Error(
        `Student login failed (HTTP ${loginRes.status}): ${loginBody.error ?? 'Check SMOKE_STUDENT_PIN'}`,
      );
    }
    const token = loginBody.token;
    const authHeaders = { Authorization: `Bearer ${token}` };
    recordPass(
      'Student PIN Login',
      `Logged in as ${loginBody.student.name} (${STUDENT_CODE}, stars=${loginBody.student.stars})`,
    );

    // 1c. Fetch /api/student/dashboard to pick an assigned activity
    const dashRes = await fetch(`${BASE_URL}/api/student/dashboard`, {
      headers: authHeaders,
    });
    const dashBody = (await dashRes.json().catch(() => ({}))) as {
      activities?: Array<{ id: string; word: string; category: string }>;
      error?: string;
    };
    if (!dashRes.ok || !Array.isArray(dashBody.activities) || dashBody.activities.length === 0) {
      throw new Error(
        `Dashboard returned 0 assigned activities for ${STUDENT_CODE} (HTTP ${dashRes.status}). Assign a class or global activity first.`,
      );
    }
    const activity = dashBody.activities[0]!;
    recordPass(
      'Fetch Student Dashboard',
      `Picked activity "${activity.word}" (${activity.id}) from ${dashBody.activities.length} activities`,
    );

    // 2. Generate two valid 16kHz 16-bit mono PCM WAV buffers in memory
    const voicedWav = buildPcm16MonoWav({ durationMs: 1200, amplitude: 0.4 });
    const silentWav = buildPcm16MonoWav({ durationMs: 800, amplitude: 0.0004 });
    const clientAttemptId = `smoke-${crypto.randomUUID()}`;
    const recordedAt = new Date().toISOString();

    const makeAttemptForm = (wav: Buffer, clientId: string, durationMs: number): FormData => {
      const fd = new FormData();
      fd.append('audio', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), `${clientId}.wav`);
      fd.append('activityId', activity.id);
      fd.append('clientAttemptId', clientId);
      fd.append('durationMs', String(durationMs));
      fd.append('recordedAt', recordedAt);
      fd.append('locale', 'en-US');
      return fd;
    };

    // 2a. First voiced submission
    const submitRes = await fetch(`${BASE_URL}/api/assessments/attempts`, {
      method: 'POST',
      headers: authHeaders,
      body: makeAttemptForm(voicedWav, clientAttemptId, 1200),
    });
    const submitBody = (await submitRes.json().catch(() => ({}))) as {
      attempt?: {
        attemptId: string;
        assessmentStatus: string;
        accuracyScore: number | null;
        audioUrl: string | null;
        aiProvider: string | null;
      };
      feedback?: { starsEarned: number; clarityLabel: string };
      student?: { stars: number };
      idempotentReplay?: boolean;
      error?: string;
    };

    if (!submitRes.ok || !submitBody.attempt?.attemptId) {
      throw new Error(
        `POST /api/assessments/attempts failed (HTTP ${submitRes.status}): ${submitBody.error ?? JSON.stringify(submitBody)}`,
      );
    }

    const attemptId = submitBody.attempt.attemptId;
    const starsAfterFirst = submitBody.student?.stars;
    summaryMeta.attemptId = attemptId;
    summaryMeta.provider = submitBody.attempt.aiProvider ?? 'none (near-silent gate)';
    summaryMeta.storageBackend = inferStorageBackend(submitBody.attempt.audioUrl);
    summaryMeta.assessmentStatus = submitBody.attempt.assessmentStatus;
    summaryMeta.accuracyScore =
      submitBody.attempt.accuracyScore !== null
        ? `${submitBody.attempt.accuracyScore}%`
        : 'null';

    recordPass(
      'POST /attempts (Voiced WAV)',
      `HTTP ${submitRes.status} | status=${submitBody.attempt.assessmentStatus} | starsEarned=${submitBody.feedback?.starsEarned ?? 0}`,
    );

    // 2b. Re-submit exact same clientAttemptId -> assert idempotency (no duplicate row / no double stars)
    const replayRes = await fetch(`${BASE_URL}/api/assessments/attempts`, {
      method: 'POST',
      headers: authHeaders,
      body: makeAttemptForm(voicedWav, clientAttemptId, 1200),
    });
    const replayBody = (await replayRes.json().catch(() => ({}))) as {
      attempt?: { attemptId: string };
      student?: { stars: number };
      idempotentReplay?: boolean;
      error?: string;
    };

    if (
      !replayRes.ok ||
      replayBody.attempt?.attemptId !== attemptId ||
      replayBody.idempotentReplay !== true ||
      replayBody.student?.stars !== starsAfterFirst
    ) {
      throw new Error(
        `Idempotent replay failed: HTTP ${replayRes.status}, replay=${replayBody.idempotentReplay}, id=${replayBody.attempt?.attemptId} vs ${attemptId}, stars=${replayBody.student?.stars} vs ${starsAfterFirst}`,
      );
    }
    recordPass(
      'Idempotent Replay Check',
      `HTTP ${replayRes.status} | same attemptId & stars=${replayBody.student?.stars} (no double award)`,
    );

    // 2c. Submit second valid 16kHz WAV (near-silent) -> assert Inconclusive with 0 stars
    const silentClientId = `smoke-silent-${crypto.randomUUID()}`;
    const silentRes = await fetch(`${BASE_URL}/api/assessments/attempts`, {
      method: 'POST',
      headers: authHeaders,
      body: makeAttemptForm(silentWav, silentClientId, 800),
    });
    const silentBody = (await silentRes.json().catch(() => ({}))) as {
      attempt?: { attemptId: string; assessmentStatus: string };
      feedback?: { starsEarned: number };
      error?: string;
    };
    if (
      !silentRes.ok ||
      silentBody.attempt?.assessmentStatus !== 'Inconclusive' ||
      silentBody.feedback?.starsEarned !== 0
    ) {
      throw new Error(
        `Near-silent WAV check failed: HTTP ${silentRes.status}, status=${silentBody.attempt?.assessmentStatus}, stars=${silentBody.feedback?.starsEarned}`,
      );
    }
    recordPass(
      'POST /attempts (Silent WAV)',
      `HTTP ${silentRes.status} | status=Inconclusive | starsEarned=0`,
    );

    // 3a. GET /api/assessments/history
    const histRes = await fetch(
      `${BASE_URL}/api/assessments/history?activityId=${encodeURIComponent(activity.id)}`,
      { headers: authHeaders },
    );
    const histBody = (await histRes.json().catch(() => ({}))) as {
      attempts?: Array<{ attemptId: string }>;
      error?: string;
    };
    const matchingRows = (histBody.attempts ?? []).filter((a) => a.attemptId === attemptId);
    if (histRes.status !== 200 || matchingRows.length !== 1) {
      throw new Error(
        `GET /api/assessments/history failed: HTTP ${histRes.status}, matchingRows=${matchingRows.length}`,
      );
    }
    recordPass(
      'GET /assessments/history',
      `HTTP 200 | found exactly 1 row for ${attemptId} (total=${histBody.attempts?.length ?? 0})`,
    );

    // 3b. GET /api/assessments/attempts/:id
    const detailRes = await fetch(
      `${BASE_URL}/api/assessments/attempts/${encodeURIComponent(attemptId)}`,
      { headers: authHeaders },
    );
    const detailBody = (await detailRes.json().catch(() => ({}))) as {
      attempt?: { attemptId: string; assessmentStatus: string };
      error?: string;
    };
    if (detailRes.status !== 200 || detailBody.attempt?.attemptId !== attemptId) {
      throw new Error(
        `GET /api/assessments/attempts/${attemptId} failed: HTTP ${detailRes.status}`,
      );
    }
    recordPass(
      'GET /assessments/attempts/:id',
      `HTTP 200 | status=${detailBody.attempt.assessmentStatus}`,
    );

    // 3c. GET /api/assessments/recordings/:id
    const recRes = await fetch(
      `${BASE_URL}/api/assessments/recordings/${encodeURIComponent(attemptId)}`,
      { headers: authHeaders },
    );
    const recBytes = Buffer.from(await recRes.arrayBuffer());
    const contentType = recRes.headers.get('content-type') || '';
    if (recRes.status !== 200 || recBytes.length === 0) {
      throw new Error(
        `GET /api/assessments/recordings/${attemptId} failed: HTTP ${recRes.status}, bytes=${recBytes.length}`,
      );
    }
    recordPass(
      'GET /assessments/recordings/:id',
      `HTTP 200 | ${contentType || 'audio/wav'} | ${recBytes.length} bytes`,
    );

    printSummaryTable(summaryMeta);
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    recordFail('Smoke Test Execution', message);
    printSummaryTable(summaryMeta);
    return 1;
  }
}

run().then((code) => process.exit(code));
