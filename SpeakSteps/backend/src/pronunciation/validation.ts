import type { DifficultyLevel, LessonActivityType } from '../types.ts';

export const ACTIVITY_TYPES: LessonActivityType[] = ['WORD', 'PHONEME', 'MINIMAL_PAIR', 'SENTENCE'];
export const DIFFICULTY_LEVELS: DifficultyLevel[] = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];

export const LIMITS = {
  titleMin: 2,
  titleMax: 120,
  descriptionMax: 1000,
  targetTextMax: 80,
  guidanceMax: 1000,
  phonemeMax: 16,
  phonemesMaxCount: 30,
  classIdsMaxCount: 50,
  targetsPerActivity: 100,
} as const;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export type FieldErrors = Record<string, string>;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; fields: FieldErrors };

export interface ActivityInput {
  title: string;
  description: string;
  activityType: LessonActivityType;
  difficultyLevel: DifficultyLevel;
  classIds: string[];
}

export interface TargetInput {
  targetText: string;
  phonemes: string[];
  articulationGuidance: string;
}

type Body = Record<string, unknown>;

function asBody(raw: unknown): Body {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Body) : {};
}

function readText(
  body: Body,
  key: string,
  fields: FieldErrors,
  opts: { required: boolean; min?: number; max: number; label: string },
): string | undefined {
  const raw = body[key];
  if (raw === undefined || raw === null) {
    if (opts.required) fields[key] = `${opts.label} is required.`;
    return undefined;
  }
  if (typeof raw !== 'string') {
    fields[key] = `${opts.label} must be text.`;
    return undefined;
  }
  const value = raw.trim();
  const min = opts.min ?? (opts.required ? 1 : 0);
  if (value.length < min) {
    fields[key] =
      min <= 1 ? `${opts.label} is required.` : `${opts.label} must be at least ${min} characters.`;
    return undefined;
  }
  if (value.length > opts.max) {
    fields[key] = `${opts.label} must be ${opts.max} characters or fewer.`;
    return undefined;
  }
  return value;
}

function readEnum<T extends string>(
  body: Body,
  key: string,
  allowed: readonly T[],
  fields: FieldErrors,
  label: string,
): T | undefined {
  const raw = body[key];
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string' || !allowed.includes(raw as T)) {
    fields[key] = `${label} must be one of: ${allowed.join(', ')}.`;
    return undefined;
  }
  return raw as T;
}

function readClassIds(body: Body, fields: FieldErrors): string[] | undefined {
  const raw = body.classIds;
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.some((id) => typeof id !== 'string' || !id.trim())) {
    fields.classIds = 'Classes must be a list of class ids.';
    return undefined;
  }
  if (raw.length > LIMITS.classIdsMaxCount) {
    fields.classIds = `You can assign at most ${LIMITS.classIdsMaxCount} classes.`;
    return undefined;
  }
  return [...new Set((raw as string[]).map((id) => id.trim()))];
}

/** Accepts ["k","æ","t"] or "k æ t" / "k, æ, t". */
function readPhonemes(body: Body, fields: FieldErrors): string[] | undefined {
  const raw = body.phonemes;
  if (raw === undefined || raw === null) return undefined;
  let list: unknown[];
  if (typeof raw === 'string') {
    list = raw.split(/[\s,]+/);
  } else if (Array.isArray(raw)) {
    list = raw;
  } else {
    fields.phonemes = 'Phonemes must be a list of sounds.';
    return undefined;
  }
  if (list.some((p) => typeof p !== 'string')) {
    fields.phonemes = 'Phonemes must be a list of sounds.';
    return undefined;
  }
  const cleaned = (list as string[]).map((p) => p.trim()).filter(Boolean);
  if (cleaned.length > LIMITS.phonemesMaxCount) {
    fields.phonemes = `Use at most ${LIMITS.phonemesMaxCount} phonemes.`;
    return undefined;
  }
  if (cleaned.some((p) => p.length > LIMITS.phonemeMax)) {
    fields.phonemes = `Each phoneme must be ${LIMITS.phonemeMax} characters or fewer.`;
    return undefined;
  }
  return cleaned;
}

function finish<T>(fields: FieldErrors, value: T): ParseResult<T> {
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value };
}

export function parseActivityCreate(raw: unknown): ParseResult<ActivityInput> {
  const body = asBody(raw);
  const fields: FieldErrors = {};
  const title = readText(body, 'title', fields, {
    required: true,
    min: LIMITS.titleMin,
    max: LIMITS.titleMax,
    label: 'Title',
  });
  const description = readText(body, 'description', fields, {
    required: false,
    max: LIMITS.descriptionMax,
    label: 'Description',
  });
  const activityType = readEnum(body, 'activityType', ACTIVITY_TYPES, fields, 'Activity type');
  const difficultyLevel = readEnum(
    body,
    'difficultyLevel',
    DIFFICULTY_LEVELS,
    fields,
    'Difficulty level',
  );
  const classIds = readClassIds(body, fields);
  return finish(fields, {
    title: title ?? '',
    description: description ?? '',
    activityType: activityType ?? 'WORD',
    difficultyLevel: difficultyLevel ?? 'BEGINNER',
    classIds: classIds ?? [],
  });
}

export function parseActivityUpdate(raw: unknown): ParseResult<Partial<ActivityInput>> {
  const body = asBody(raw);
  const fields: FieldErrors = {};
  const value: Partial<ActivityInput> = {};
  if ('title' in body) {
    const title = readText(body, 'title', fields, {
      required: true,
      min: LIMITS.titleMin,
      max: LIMITS.titleMax,
      label: 'Title',
    });
    if (title !== undefined) value.title = title;
  }
  if ('description' in body) {
    const description = readText(body, 'description', fields, {
      required: false,
      max: LIMITS.descriptionMax,
      label: 'Description',
    });
    value.description = description ?? '';
  }
  const activityType = readEnum(body, 'activityType', ACTIVITY_TYPES, fields, 'Activity type');
  if (activityType) value.activityType = activityType;
  const difficultyLevel = readEnum(
    body,
    'difficultyLevel',
    DIFFICULTY_LEVELS,
    fields,
    'Difficulty level',
  );
  if (difficultyLevel) value.difficultyLevel = difficultyLevel;
  const classIds = readClassIds(body, fields);
  if (classIds) value.classIds = classIds;

  if (Object.keys(fields).length === 0 && Object.keys(value).length === 0) {
    return { ok: false, fields: { body: 'Nothing to update.' } };
  }
  return finish(fields, value);
}

export function parseTargetCreate(raw: unknown): ParseResult<TargetInput> {
  const body = asBody(raw);
  const fields: FieldErrors = {};
  const targetText = readText(body, 'targetText', fields, {
    required: true,
    max: LIMITS.targetTextMax,
    label: 'Target word or phrase',
  });
  const articulationGuidance = readText(body, 'articulationGuidance', fields, {
    required: true,
    max: LIMITS.guidanceMax,
    label: 'Articulation guidance',
  });
  const phonemes = readPhonemes(body, fields);
  return finish(fields, {
    targetText: targetText ?? '',
    articulationGuidance: articulationGuidance ?? '',
    phonemes: phonemes ?? [],
  });
}

export function parseTargetUpdate(raw: unknown): ParseResult<Partial<TargetInput>> {
  const body = asBody(raw);
  const fields: FieldErrors = {};
  const value: Partial<TargetInput> = {};
  if ('targetText' in body) {
    const v = readText(body, 'targetText', fields, {
      required: true,
      max: LIMITS.targetTextMax,
      label: 'Target word or phrase',
    });
    if (v !== undefined) value.targetText = v;
  }
  if ('articulationGuidance' in body) {
    const v = readText(body, 'articulationGuidance', fields, {
      required: true,
      max: LIMITS.guidanceMax,
      label: 'Articulation guidance',
    });
    if (v !== undefined) value.articulationGuidance = v;
  }
  if ('phonemes' in body) {
    const v = readPhonemes(body, fields);
    value.phonemes = v ?? [];
  }
  if (Object.keys(fields).length === 0 && Object.keys(value).length === 0) {
    return { ok: false, fields: { body: 'Nothing to update.' } };
  }
  return finish(fields, value);
}

export function parseTargetOrder(raw: unknown): ParseResult<string[]> {
  const body = asBody(raw);
  const ids = body.targetIds;
  if (!Array.isArray(ids) || ids.some((id) => !isUuid(id))) {
    return { ok: false, fields: { targetIds: 'targetIds must be a list of target ids.' } };
  }
  if (new Set(ids).size !== ids.length) {
    return { ok: false, fields: { targetIds: 'targetIds must not contain duplicates.' } };
  }
  return { ok: true, value: ids as string[] };
}
