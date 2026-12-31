import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import type { RequestHandler } from 'express';
import type { UserRole } from '../types.ts';
import type { StudentScope } from '../shared/studentScope.ts';
import { createAccessibilityRouter, type AccessibilityRepository } from './routes.ts';
import { parseSettingsPatch, toRowUpdate, toSettings, type PreferenceRow } from './service.ts';

const STUDENT = crypto.randomUUID();
const OTHER = crypto.randomUUID();
const MINE = crypto.randomUUID(); // student in teacher's class
const TEACHER = crypto.randomUUID();

const prefs = new Map<string, PreferenceRow>();
const reset = () => {
  for (const id of [STUDENT, OTHER, MINE]) {
    prefs.set(id, {
      prefTextSize: 'Large (Recommended)',
      prefAudioSpeed: 'Slow & Clear (0.85x)',
      prefHighContrast: false,
      prefReducedMotion: true,
      prefSoundEnabled: true,
      prefTextToSpeech: true,
      prefAudioMode: 'BOTH',
      prefFontScale: 1.125,
    });
  }
};

const repo: AccessibilityRepository = {
  async getPreferences(id) {
    return prefs.get(id) ?? null;
  },
  async updatePreferences(id, data) {
    const next = { ...prefs.get(id)!, ...data };
    prefs.set(id, next);
    return next;
  },
};

const scope = {
  async canAccessStudent(auth: { sub: string; role: UserRole }, id: string) {
    if (auth.role === 'Student') return auth.sub === id;
    if (auth.role === 'Administrator') return true;
    return id === MINE;
  },
} as unknown as StudentScope;

const requireAuth = (_roles: UserRole[]): RequestHandler => (req, res, next) => {
  const who = req.header('x-test-user');
  if (!who) return void res.status(401).json({ error: 'Authentication required.' });
  const [role, sub] = who.split(':');
  (req as unknown as { auth: unknown }).auth = { sub, role, name: 'Tester' };
  next();
};

describe('accessibility service', () => {
  test('maps DB labels to API values and back', () => {
    const row = {
      prefTextSize: 'Extra Large',
      prefAudioSpeed: 'Normal Pace (1.0x)',
      prefHighContrast: true,
      prefReducedMotion: false,
      prefSoundEnabled: true,
      prefTextToSpeech: false,
      prefAudioMode: 'REFERENCE_AUDIO',
      prefFontScale: 1.35,
    };
    assert.deepEqual(toSettings(row), {
      textSize: 'extra-large',
      audioSpeed: 'Normal Pace (1.0x)',
      highContrast: true,
      reducedAnimation: false,
      soundEnabled: true,
      textToSpeechEnabled: false,
      preferredAudioMode: 'REFERENCE_AUDIO',
      fontScale: 1.35,
    });
    assert.deepEqual(
      toRowUpdate({
        textSize: 'normal',
        audioSpeed: 'Gentle Pitch + Slow',
        reducedAnimation: true,
        textToSpeechEnabled: false,
        preferredAudioMode: 'TEXT_TO_SPEECH',
        fontScale: 1.2,
      }),
      {
        prefTextSize: 'Standard',
        prefAudioSpeed: 'Gentle Pitch + Slow',
        prefReducedMotion: true,
        prefTextToSpeech: false,
        prefAudioMode: 'TEXT_TO_SPEECH',
        prefFontScale: 1.2,
      },
    );
  });

  test('rejects bad values', () => {
    assert.throws(() => parseSettingsPatch({ textSize: 'huge' }));
    assert.throws(() => parseSettingsPatch({ highContrast: 'yes' }));
    assert.throws(() => parseSettingsPatch({ textToSpeechEnabled: 'yes' }));
    assert.throws(() => parseSettingsPatch({ preferredAudioMode: 'INVALID' }));
    assert.throws(() => parseSettingsPatch({ fontScale: 2.5 }));
    assert.throws(() => parseSettingsPatch({}));
  });
});

describe('accessibility routes', () => {
  let server: ReturnType<express.Express['listen']>;
  let base = '';
  before(async () => {
    reset();
    const app = express();
    app.use(express.json());
    app.use('/api', createAccessibilityRouter({ repo, scope, requireAuth }));
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  });
  after(() => server.close());

  const call = (path: string, user: string | null, method = 'GET', body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': user } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });

  test('requires authentication', async () => {
    assert.equal((await call('/accessibility/me', null)).status, 401);
  });

  test('student reads and updates only their own settings', async () => {
    const me = `Student:${STUDENT}`;
    const put = await call('/accessibility/me', me, 'PUT', { textSize: 'extra-large', highContrast: true });
    assert.equal(put.status, 200);
    const body = (await (await call('/accessibility/me', me)).json()) as { settings: { textSize: string; highContrast: boolean } };
    assert.equal(body.settings.textSize, 'extra-large');
    assert.equal(body.settings.highContrast, true);
    assert.equal((await call(`/accessibility/${OTHER}`, me)).status, 403);
  });

  test('teacher can manage own students only', async () => {
    const t = `Teacher:${TEACHER}`;
    assert.equal((await call(`/accessibility/${MINE}`, t, 'PUT', { soundEnabled: false })).status, 200);
    assert.equal((await call(`/accessibility/${OTHER}`, t)).status, 404);
    assert.equal((await call('/accessibility/me', t)).status, 400);
  });
});
