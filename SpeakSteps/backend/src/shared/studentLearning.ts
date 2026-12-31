/** Validation for a student's learning level and individual goals (information only). */
import type { LearningLevel } from '../types.ts';

/** '' means "not set". */
export const LEARNING_LEVELS: readonly LearningLevel[] = [
  '',
  'BEGINNER',
  'INTERMEDIATE',
  'ADVANCED',
];
export const MAX_INDIVIDUAL_GOALS_LENGTH = 1000;

export interface StudentLearningFields {
  learningLevel?: LearningLevel;
  individualGoals?: string;
}

export type StudentLearningResult =
  | { ok: true; fields: StudentLearningFields }
  | { ok: false; error: string };

function isLearningLevel(value: unknown): value is LearningLevel {
  return (LEARNING_LEVELS as readonly unknown[]).includes(value);
}

/** Reads a stored level; anything unrecognised counts as "not set". */
export function toLearningLevel(value: unknown): LearningLevel {
  return isLearningLevel(value) ? value : '';
}

/** Returns only the fields present in the request, so a PATCH leaves the others unchanged. */
export function parseStudentLearningFields(body: unknown): StudentLearningResult {
  const { learningLevel, individualGoals } = (body ?? {}) as Record<string, unknown>;
  const fields: StudentLearningFields = {};

  if (learningLevel !== undefined) {
    if (!isLearningLevel(learningLevel)) {
      return {
        ok: false,
        error: 'Learning level must be Beginner, Intermediate, Advanced or not set.',
      };
    }
    fields.learningLevel = learningLevel;
  }

  if (individualGoals !== undefined) {
    if (typeof individualGoals !== 'string') {
      return { ok: false, error: 'Individual goals must be text.' };
    }
    const goals = individualGoals.trim();
    if (goals.length > MAX_INDIVIDUAL_GOALS_LENGTH) {
      return {
        ok: false,
        error: `Individual goals must be ${MAX_INDIVIDUAL_GOALS_LENGTH} characters or fewer.`,
      };
    }
    fields.individualGoals = goals;
  }

  return { ok: true, fields };
}
