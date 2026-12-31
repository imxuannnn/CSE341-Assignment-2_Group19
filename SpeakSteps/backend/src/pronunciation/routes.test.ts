import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, test } from 'node:test';
import express from 'express';
import type { RequestHandler } from 'express';
import type { UserRole } from '../types.ts';
import type { MediaStorage } from './media.ts';
import type {
  ActivityWithTargets,
  LessonActivityRow,
  PronunciationRepository,
  TargetRow,
} from './repository.ts';
import { createPronunciationRouter } from './routes.ts';
import { normalizeVideoLink } from './validation.ts';

// ---------- In-memory fakes ----------

const TEACHER_A = crypto.randomUUID();
const TEACHER_B = crypto.randomUUID();
const STUDENT_IN_CLASS = crypto.randomUUID();
const STUDENT_OTHER_CLASS = crypto.randomUUID();
const STUDENT_NO_CLASS = crypto.randomUUID();

const db = {
  activities: new Map<string, LessonActivityRow>(),
  targets: new Map<string, TargetRow>(),
  students: new Map<string, string>(),
  teacherClasses: new Map<string, string[]>(),
};

function withTargets(a: LessonActivityRow): ActivityWithTargets {
  const targets = [...db.targets.values()]
    .filter((t) => t.lessonActivityId === a.id)
    .sort((x, y) => x.orderIndex - y.orderIndex);
  return { ...a, targets };
}

const repo: PronunciationRepository = {
  async listActivitiesByCreator(createdBy) {
    return [...db.activities.values()].filter((a) => a.createdBy === createdBy).map(withTargets);
  },
  async listAllActivities() {
    return [...db.activities.values()].map(withTargets);
  },
  async findActivity(id) {
    const a = db.activities.get(id);
    return a ? withTargets(a) : null;
  },
  async createActivity(data) {
    const now = new Date();
    const row: LessonActivityRow = {
      id: crypto.randomUUID(),
      isPublished: false,
      publishedAt: null,
      approvedBy: null,
      approvedAt: null,
      createdAt: now,
      updatedAt: now,
      ...data,
    };
    db.activities.set(row.id, row);
    return row;
  },
  async updateActivity(id, data) {
    const row = { ...db.activities.get(id)!, ...data, updatedAt: new Date() };
    db.activities.set(id, row);
    return row;
  },
  async deleteActivity(id) {
    db.activities.delete(id);
    for (const t of [...db.targets.values()]) if (t.lessonActivityId === id) db.targets.delete(t.id);
  },
  async findTarget(id) {
    return db.targets.get(id) ?? null;
  },
  async createTarget(data) {
    const now = new Date();
    const row: TargetRow = {
      id: crypto.randomUUID(),
      articulationImageUrl: '',
      articulationImagePath: '',
      referenceVideoUrl: '',
      referenceVideoPath: '',
      createdAt: now,
      updatedAt: now,
      ...data,
    };
    db.targets.set(row.id, row);
    return row;
  },
  async updateTarget(id, data) {
    const row = { ...db.targets.get(id)!, ...data, updatedAt: new Date() };
    db.targets.set(id, row);
    return row;
  },
  async deleteTarget(id) {
    db.targets.delete(id);
  },
  async reorderTargets(_activityId, orderedIds) {
    orderedIds.forEach((id, i) => db.targets.set(id, { ...db.targets.get(id)!, orderIndex: i }));
  },
  async touchActivity(id) {
    db.activities.set(id, {
      ...db.activities.get(id)!,
      updatedAt: new Date(),
      approvedBy: null,
      approvedAt: null,
    });
  },
  async listClassTeacherIds(classId) {
    return [...db.teacherClasses].filter(([, ids]) => ids.includes(classId)).map(([id]) => id);
  },
  // Ignores authorIds on purpose: the route must enforce authorship itself.
  async listPublishedForClass(classId) {
    return [...db.activities.values()]
      .filter((a) => a.isPublished && (a.classIds.length === 0 || a.classIds.includes(classId)))
      .map(withTargets);
  },
  async findStudentClassId(studentId) {
    return db.students.has(studentId) ? db.students.get(studentId)! : null;
  },
  async listTeacherClassIds(teacherId) {
    return db.teacherClasses.get(teacherId) ?? [];
  },
};

const stored = new Map<string, Buffer>();
const removed: string[] = [];
const storage: MediaStorage = {
  name: 'memory',
  async put(objectPath, body) {
    stored.set(objectPath, body);
    return { path: objectPath, url: `https://cdn.test/${objectPath}` };
  },
  async remove(objectPath) {
    removed.push(objectPath);
    stored.delete(objectPath);
  },
};

/** Mirrors server.ts requireAuth: 401 without a session, 403 for the wrong role. */
const fakeRequireAuth =
  (roles: UserRole[]): RequestHandler =>
  (req, res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const [role, sub] = header.slice(7).split(':') as [UserRole, string];
    if (!roles.includes(role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    (req as typeof req & { auth: unknown }).auth = { role, sub, name: `${role} ${sub.slice(0, 4)}` };
    next();
  };

// ---------- HTTP helpers ----------

let baseUrl = '';
let server: ReturnType<express.Express['listen']>;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', createPronunciationRouter({ repo, storage, requireAuth: fakeRequireAuth }));
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(() => {
  server.close();
});

beforeEach(() => {
  db.activities.clear();
  db.targets.clear();
  db.students.clear();
  db.teacherClasses.clear();
  stored.clear();
  removed.length = 0;
  db.students.set(STUDENT_IN_CLASS, 'cls-a');
  db.students.set(STUDENT_OTHER_CLASS, 'cls-b');
  db.students.set(STUDENT_NO_CLASS, '');
  db.teacherClasses.set(TEACHER_A, ['cls-a']);
  db.teacherClasses.set(TEACHER_B, ['cls-b']);
});

const as = (role: UserRole, sub: string) => `${role}:${sub}`;
const teacherA = as('Teacher', TEACHER_A);
const teacherB = as('Teacher', TEACHER_B);

async function call(
  method: string,
  path: string,
  who?: string,
  body?: unknown,
  contentType = 'application/json',
) {
  const headers: Record<string, string> = {};
  if (who) headers.Authorization = `Bearer ${who}`;
  let payload: Uint8Array | string | undefined;
  if (body !== undefined) {
    headers['Content-Type'] = contentType;
    payload = Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${path}`, { method, headers, body: payload });
  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, body: json };
}

// Minimal valid file headers for content sniffing.
const PNG = Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG\r\n\x1a\n'), Buffer.alloc(32)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(32)]);

async function createActivity(who = teacherA, extra: Record<string, unknown> = {}) {
  const res = await call('POST', '/staff/pronunciation/activities', who, {
    title: 'Sounds of S',
    description: 'Practise the S sound',
    activityType: 'WORD',
    difficultyLevel: 'BEGINNER',
    ...extra,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.activity;
}

async function addTarget(activityId: string, text = 'sun', who = teacherA) {
  const res = await call('POST', `/staff/pronunciation/activities/${activityId}/targets`, who, {
    targetText: text,
    phonemes: 's ʌ n',
    articulationGuidance: 'Teeth close together, tongue behind the top teeth, blow air.',
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.target;
}

async function uploadImage(targetId: string, who = teacherA) {
  return call('PUT', `/staff/pronunciation/targets/${targetId}/image`, who, PNG, 'image/png');
}

async function publishedActivityWithOneTarget(extra: Record<string, unknown> = {}) {
  const activity = await createActivity(teacherA, extra);
  const target = await addTarget(activity.id);
  const pub = await call('POST', `/staff/pronunciation/activities/${activity.id}/publish`, teacherA);
  assert.equal(pub.status, 200, JSON.stringify(pub.body));
  return { activity, target };
}

// ---------- Tests ----------

describe('auth and roles', () => {
  test('rejects requests without a session', async () => {
    assert.equal((await call('GET', '/staff/pronunciation/activities')).status, 401);
    assert.equal((await call('GET', '/student/pronunciation/activities')).status, 401);
  });

  test('students cannot use teacher routes and teachers cannot use student routes', async () => {
    const student = as('Student', STUDENT_IN_CLASS);
    assert.equal((await call('GET', '/staff/pronunciation/activities', student)).status, 403);
    assert.equal(
      (await call('POST', '/staff/pronunciation/activities', student, { title: 'Hack' })).status,
      403,
    );
    assert.equal((await call('GET', '/student/pronunciation/activities', teacherA)).status, 403);
  });

  test('administrators are not authors in this module', async () => {
    const admin = as('Administrator', crypto.randomUUID());
    assert.equal((await call('GET', '/staff/pronunciation/activities', admin)).status, 403);
  });
});

describe('teacher activity CRUD', () => {
  test('validates input and returns field errors', async () => {
    const res = await call('POST', '/staff/pronunciation/activities', teacherA, {
      title: 'x',
      activityType: 'DANCE',
      classIds: 'cls-a',
    });
    assert.equal(res.status, 400);
    assert.equal(typeof res.body.error, 'string');
    assert.ok(res.body.fields.title);
    assert.ok(res.body.fields.activityType);
    assert.ok(res.body.fields.classIds);
  });

  test('creates, reads, lists, updates and deletes an activity', async () => {
    const created = await createActivity();
    assert.equal(created.isPublished, false);
    assert.equal(created.createdBy, TEACHER_A);
    assert.deepEqual(created.targets, []);

    const list = await call('GET', '/staff/pronunciation/activities', teacherA);
    assert.equal(list.status, 200);
    assert.equal(list.body.activities.length, 1);
    assert.equal(list.body.activities[0].targets, undefined, 'list omits targets');

    const patched = await call('PATCH', `/staff/pronunciation/activities/${created.id}`, teacherA, {
      title: 'Snake sounds',
      difficultyLevel: 'ADVANCED',
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.activity.title, 'Snake sounds');
    assert.equal(patched.body.activity.difficultyLevel, 'ADVANCED');

    const empty = await call('PATCH', `/staff/pronunciation/activities/${created.id}`, teacherA, {});
    assert.equal(empty.status, 400);

    const del = await call('DELETE', `/staff/pronunciation/activities/${created.id}`, teacherA);
    assert.equal(del.status, 200);
    assert.equal((await call('GET', `/staff/pronunciation/activities/${created.id}`, teacherA)).status, 404);
  });

  test("teachers cannot see or change another teacher's activity", async () => {
    const mine = await createActivity(teacherA);
    const target = await addTarget(mine.id);
    assert.equal((await call('GET', `/staff/pronunciation/activities/${mine.id}`, teacherB)).status, 404);
    assert.equal(
      (await call('PATCH', `/staff/pronunciation/activities/${mine.id}`, teacherB, { title: 'Mine now' })).status,
      404,
    );
    assert.equal((await call('DELETE', `/staff/pronunciation/targets/${target.id}`, teacherB)).status, 404);
    assert.equal((await uploadImage(target.id, teacherB)).status, 404);
    assert.equal((await call('GET', '/staff/pronunciation/activities', teacherB)).body.activities.length, 0);
  });

  test("another teacher's published activity stays private too", async () => {
    const { activity } = await publishedActivityWithOneTarget();
    assert.equal((await call('GET', `/staff/pronunciation/activities/${activity.id}`, teacherB)).status, 404);
    assert.equal((await call('GET', '/staff/pronunciation/activities', teacherB)).body.activities.length, 0);
  });

  test('only allows assigning the teacher’s own classes', async () => {
    const res = await call('POST', '/staff/pronunciation/activities', teacherA, {
      title: 'Other class',
      classIds: ['cls-b'],
    });
    assert.equal(res.status, 400);
    assert.ok(res.body.fields.classIds);
    const ok = await createActivity(teacherA, { classIds: ['cls-a'] });
    assert.deepEqual(ok.classIds, ['cls-a']);
  });

  test('returns 404 for malformed ids', async () => {
    assert.equal((await call('GET', '/staff/pronunciation/activities/not-a-uuid', teacherA)).status, 404);
    assert.equal((await call('PATCH', '/staff/pronunciation/targets/123', teacherA, { targetText: 'a' })).status, 404);
  });
});

describe('targets', () => {
  test('adds targets in order, edits and reorders them', async () => {
    const activity = await createActivity();
    const a = await addTarget(activity.id, 'sun');
    const b = await addTarget(activity.id, 'sock');
    const c = await addTarget(activity.id, 'sea');
    assert.deepEqual([a.orderIndex, b.orderIndex, c.orderIndex], [0, 1, 2]);
    assert.deepEqual(a.phonemes, ['s', 'ʌ', 'n']);

    const edit = await call('PATCH', `/staff/pronunciation/targets/${b.id}`, teacherA, {
      targetText: 'socks',
      phonemes: ['s', 'ɒ', 'k', 's'],
    });
    assert.equal(edit.status, 200);
    assert.equal(edit.body.target.targetText, 'socks');

    const bad = await call('PUT', `/staff/pronunciation/activities/${activity.id}/targets/order`, teacherA, {
      targetIds: [c.id, a.id],
    });
    assert.equal(bad.status, 400, 'must list every target');

    const reordered = await call('PUT', `/staff/pronunciation/activities/${activity.id}/targets/order`, teacherA, {
      targetIds: [c.id, a.id, b.id],
    });
    assert.equal(reordered.status, 200);
    assert.deepEqual(
      reordered.body.activity.targets.map((t: { targetText: string }) => t.targetText),
      ['sea', 'sun', 'socks'],
    );
  });

  test('saves, normalizes, clears and rejects video links', async () => {
    const activity = await createActivity();
    const target = await addTarget(activity.id);
    assert.equal(target.referenceVideoLink, '', 'link is optional');
    const url = `/staff/pronunciation/targets/${target.id}`;

    const saved = await call('PATCH', url, teacherA, { referenceVideoLink: ' https://youtu.be/dQw4w9WgXcQ?si=x ' });
    assert.equal(saved.body.target.referenceVideoLink, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    const bad = await call('PATCH', url, teacherA, { referenceVideoLink: 'https://example.com/page' });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.fields.referenceVideoLink);

    const cleared = await call('PATCH', url, teacherA, { referenceVideoLink: '' });
    assert.equal(cleared.body.target.referenceVideoLink, '');
  });

  test('normalizeVideoLink accepts only playable links', () => {
    const yt = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    const drive = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view';
    const cases: [string, string | null][] = [
      ['youtube.com/watch?v=dQw4w9WgXcQ&t=5s', yt],
      ['http://m.youtube.com/shorts/dQw4w9WgXcQ', yt],
      ['https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', yt],
      [yt, yt],
      ['https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view?usp=sharing', drive],
      ['https://drive.google.com/open?id=1AbCdEfGhIjKlMn', drive],
      ['https://cdn.example.com/a/sun.MP4?x=1', 'https://cdn.example.com/a/sun.MP4?x=1'],
      ['http://cdn.example.com/sun.mp4', null],
      ['https://www.youtube.com/@channel', null],
      ['https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ', null],
      ['https://user:pw@example.com/a.mp4', null],
      ['javascript:alert(1)//.mp4', null],
      ['not a link', null],
    ];
    for (const [input, expected] of cases) assert.equal(normalizeVideoLink(input), expected, input);
  });

  test('requires target text and guidance', async () => {
    const activity = await createActivity();
    const res = await call('POST', `/staff/pronunciation/activities/${activity.id}/targets`, teacherA, {
      targetText: '   ',
    });
    assert.equal(res.status, 400);
    assert.ok(res.body.fields.targetText);
    assert.ok(res.body.fields.articulationGuidance);
  });

  test('deleting a target removes its stored media', async () => {
    const activity = await createActivity();
    const target = await addTarget(activity.id);
    const up = await uploadImage(target.id);
    assert.equal(up.status, 200);
    assert.equal((await call('DELETE', `/staff/pronunciation/targets/${target.id}`, teacherA)).status, 200);
    await new Promise((r) => setImmediate(r));
    assert.equal(removed.length, 1);
    assert.equal(stored.size, 0);
  });
});

describe('media uploads', () => {
  test('accepts valid images and replaces old files', async () => {
    const activity = await createActivity();
    const target = await addTarget(activity.id);
    const first = await uploadImage(target.id);
    assert.equal(first.status, 200);
    assert.match(first.body.target.articulationImageUrl, /^https:\/\/cdn\.test\/lessons\/.+\.png$/);

    const second = await uploadImage(target.id);
    assert.notEqual(second.body.target.articulationImageUrl, first.body.target.articulationImageUrl);
    await new Promise((r) => setImmediate(r));
    assert.equal(removed.length, 1, 'old image removed');

    const cleared = await call('DELETE', `/staff/pronunciation/targets/${target.id}/image`, teacherA);
    assert.equal(cleared.body.target.articulationImageUrl, '');
  });

  test('accepts, replaces and removes a reference video', async () => {
    const activity = await createActivity();
    const target = await addTarget(activity.id);
    const url = `/staff/pronunciation/targets/${target.id}/video`;
    const settle = () => new Promise((r) => setImmediate(r));

    const first = await call('PUT', url, teacherA, MP4, 'video/mp4');
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.match(first.body.target.referenceVideoUrl, /\/video-.+\.mp4$/);

    const second = await call('PUT', url, teacherA, MP4, 'video/mp4');
    assert.notEqual(second.body.target.referenceVideoUrl, first.body.target.referenceVideoUrl);
    await settle();
    assert.equal(removed.length, 1, 'old video removed');

    const cleared = await call('DELETE', url, teacherA);
    assert.equal(cleared.body.target.referenceVideoUrl, '');
    await settle();
    assert.equal(stored.size, 0);

    // Deleting the target or the whole activity also removes its video.
    await call('PUT', url, teacherA, MP4, 'video/mp4');
    await call('DELETE', `/staff/pronunciation/targets/${target.id}`, teacherA);
    await settle();
    assert.equal(stored.size, 0);
    const other = await addTarget(activity.id);
    await call('PUT', `/staff/pronunciation/targets/${other.id}/video`, teacherA, MP4, 'video/mp4');
    await call('DELETE', `/staff/pronunciation/activities/${activity.id}`, teacherA);
    await settle();
    assert.equal(stored.size, 0);
  });

  test('rejects unsupported, spoofed, oversized and foreign videos', async () => {
    const activity = await createActivity();
    const target = await addTarget(activity.id);
    const url = `/staff/pronunciation/targets/${target.id}/video`;
    assert.equal((await call('PUT', url, teacherA, MP4, 'video/quicktime')).status, 415);
    assert.equal((await call('PUT', url, teacherA, PNG, 'video/mp4')).status, 415, 'sniffed');
    assert.equal((await call('PUT', url, teacherB, MP4, 'video/mp4')).status, 404);
    const big = await call('PUT', url, teacherA, Buffer.concat([MP4, Buffer.alloc(20 * 1024 * 1024)]), 'video/mp4');
    assert.equal(big.status, 413);
    assert.match(big.body.error, /Video files must be 20 MB/);
    assert.equal(stored.size, 0);
  });

  test('rejects wrong types, spoofed content, empty and oversized files', async () => {
    const activity = await createActivity();
    const target = await addTarget(activity.id);
    const url = `/staff/pronunciation/targets/${target.id}`;

    assert.equal((await call('PUT', `${url}/image`, teacherA, PNG, 'video/mp4')).status, 415);
    assert.equal((await call('PUT', `${url}/image`, teacherA, MP4, 'image/png')).status, 415, 'sniffed');
    assert.equal(
      (await call('PUT', `${url}/image`, teacherA, Buffer.from('<svg/>'), 'image/svg+xml')).status,
      415,
    );
    assert.equal((await call('PUT', `${url}/image`, teacherA, Buffer.alloc(0), 'image/png')).status, 400);

    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    const tooBig = await call('PUT', `${url}/image`, teacherA, big, 'image/png');
    assert.equal(tooBig.status, 413);
    assert.match(tooBig.body.error, /5 MB/);
    assert.equal(stored.size, 0);
  });
});

describe('publishing', () => {
  test('cannot publish without targets, and needs no audio upload', async () => {
    const activity = await createActivity();
    const url = `/staff/pronunciation/activities/${activity.id}/publish`;
    assert.equal((await call('POST', url, teacherA)).status, 422);

    await addTarget(activity.id, 'sun');
    assert.equal((await call('POST', url, teacherA)).status, 200);
  });

  test('publishes and unpublishes', async () => {
    const { activity } = await publishedActivityWithOneTarget();
    const detail = await call('GET', `/staff/pronunciation/activities/${activity.id}`, teacherA);
    assert.equal(detail.body.activity.isPublished, true);
    assert.ok(detail.body.activity.publishedAt);

    const unpub = await call('POST', `/staff/pronunciation/activities/${activity.id}/unpublish`, teacherA);
    assert.equal(unpub.status, 200);
    assert.equal(unpub.body.activity.isPublished, false);
    assert.equal(unpub.body.activity.publishedAt, null);
  });
});

describe('student access', () => {
  const student = as('Student', STUDENT_IN_CLASS);
  const admin = as('Administrator', crypto.randomUUID());

  async function approvedActivityWithOneTarget(overrides: Record<string, unknown> = {}) {
    const res = await publishedActivityWithOneTarget(overrides);
    const approved = await call('POST', `/admin/pronunciation/activities/${res.activity.id}/approve`, admin);
    assert.equal(approved.status, 200);
    return res;
  }

  test('never exposes unpublished or unapproved activities', async () => {
    const draft = await createActivity();
    await addTarget(draft.id);

    const unapproved = await publishedActivityWithOneTarget();

    const list = await call('GET', '/student/pronunciation/activities', student);
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.activities, []);
    assert.equal((await call('GET', `/student/pronunciation/activities/${draft.id}`, student)).status, 404);
    assert.equal(
      (await call('GET', `/student/pronunciation/activities/${unapproved.activity.id}`, student)).status,
      404,
    );
  });

  test('lists published and approved activities and returns targets with guidance', async () => {
    const { activity, target } = await approvedActivityWithOneTarget();

    const list = await call('GET', '/student/pronunciation/activities', student);
    assert.equal(list.body.activities.length, 1);
    const summary = list.body.activities[0];
    assert.equal(summary.targetCount, 1);
    assert.equal(summary.classIds, undefined, 'no authoring metadata for students');
    assert.equal(summary.createdBy, undefined);
    assert.equal(summary.isPublished, undefined);

    const detail = await call('GET', `/student/pronunciation/activities/${activity.id}`, student);
    assert.equal(detail.status, 200);
    const [t] = detail.body.activity.targets;
    assert.equal(t.id, target.id);
    assert.equal(t.referenceVideoUrl, '', 'video is optional');
    assert.ok(t.articulationGuidance);
  });

  test('respects class assignment', async () => {
    const { activity } = await approvedActivityWithOneTarget({ classIds: ['cls-a'] });
    const inClass = await call('GET', `/student/pronunciation/activities/${activity.id}`, student);
    assert.equal(inClass.status, 200);

    for (const other of [STUDENT_OTHER_CLASS, STUDENT_NO_CLASS]) {
      const who = as('Student', other);
      assert.deepEqual((await call('GET', '/student/pronunciation/activities', who)).body.activities, []);
      assert.equal((await call('GET', `/student/pronunciation/activities/${activity.id}`, who)).status, 404);
    }
  });

  test('an activity open to all classes only reaches the students of its author', async () => {
    const { activity } = await approvedActivityWithOneTarget();
    assert.equal((await call('GET', `/student/pronunciation/activities/${activity.id}`, student)).status, 200);
    for (const other of [STUDENT_OTHER_CLASS, STUDENT_NO_CLASS]) {
      const who = as('Student', other);
      assert.deepEqual((await call('GET', '/student/pronunciation/activities', who)).body.activities, []);
      assert.equal((await call('GET', `/student/pronunciation/activities/${activity.id}`, who)).status, 404);
    }
  });

  test('editing an approved activity or adding a word resets approval until re-approved', async () => {
    const { activity } = await approvedActivityWithOneTarget();
    await addTarget(activity.id, 'snake');
    assert.equal((await call('GET', `/student/pronunciation/activities/${activity.id}`, student)).status, 404);

    // Re-approving makes the updated 2-word activity visible again.
    await call('POST', `/admin/pronunciation/activities/${activity.id}/approve`, admin);
    const detail = await call('GET', `/student/pronunciation/activities/${activity.id}`, student);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.activity.targets.length, 2);
    assert.equal(detail.body.activity.targetCount, 2);

    // Updating lesson metadata also resets approval.
    const edited = await call('PATCH', `/staff/pronunciation/activities/${activity.id}`, teacherA, {
      title: 'Updated title',
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.activity.approvedAt, null);
    assert.equal((await call('GET', `/student/pronunciation/activities/${activity.id}`, student)).status, 404);
  });

  test('unpublishing removes the activity from students', async () => {
    const { activity } = await approvedActivityWithOneTarget();
    await call('POST', `/staff/pronunciation/activities/${activity.id}/unpublish`, teacherA);
    assert.equal((await call('GET', `/student/pronunciation/activities/${activity.id}`, student)).status, 404);
  });

  test('unknown student profile is rejected', async () => {
    const ghost = as('Student', crypto.randomUUID());
    assert.equal((await call('GET', '/student/pronunciation/activities', ghost)).status, 403);
  });
});

describe('administrator content approval', () => {
  test('administrator lists, approves, and revokes approval for teacher pronunciation content', async () => {
    const adminId = crypto.randomUUID();
    const admin = as('Administrator', adminId);
    const { activity } = await publishedActivityWithOneTarget();

    // Teachers cannot use admin approval routes
    assert.equal((await call('GET', '/admin/pronunciation/activities', teacherA)).status, 403);
    assert.equal((await call('POST', `/admin/pronunciation/activities/${activity.id}/approve`, teacherA)).status, 403);

    const listRes = await call('GET', '/admin/pronunciation/activities', admin);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.activities.length, 1);
    assert.equal(listRes.body.activities[0].approvedBy, null);

    const approveRes = await call('POST', `/admin/pronunciation/activities/${activity.id}/approve`, admin);
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.activity.approvedBy, adminId);
    assert.ok(approveRes.body.activity.approvedAt);

    const unapproveRes = await call('POST', `/admin/pronunciation/activities/${activity.id}/unapprove`, admin);
    assert.equal(unapproveRes.status, 200);
    assert.equal(unapproveRes.body.activity.approvedBy, null);
    assert.equal(unapproveRes.body.activity.approvedAt, null);
  });
});
