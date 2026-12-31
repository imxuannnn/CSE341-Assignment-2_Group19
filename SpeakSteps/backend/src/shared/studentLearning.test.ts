import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { parseStudentLearningFields, toLearningLevel } from './studentLearning.ts';

describe('Student learning level & individual goals', () => {
  test('accepts both fields for saving and trims the goals', () => {
    assert.deepEqual(
      parseStudentLearningFields({
        learningLevel: 'INTERMEDIATE',
        individualGoals: '  Say /s/ clearly in short words  ',
      }),
      {
        ok: true,
        fields: {
          learningLevel: 'INTERMEDIATE',
          individualGoals: 'Say /s/ clearly in short words',
        },
      },
    );
  });

  test('accepts every allowed level, including not set', () => {
    for (const learningLevel of ['', 'BEGINNER', 'INTERMEDIATE', 'ADVANCED']) {
      assert.deepEqual(parseStudentLearningFields({ learningLevel }), {
        ok: true,
        fields: { learningLevel },
      });
    }
  });

  test('rejects an invalid level', () => {
    for (const learningLevel of ['EXPERT', 'beginner', 'Beginner', null, 1, ['BEGINNER']]) {
      assert.equal(parseStudentLearningFields({ learningLevel }).ok, false);
    }
  });

  test('limits goals to 1000 characters after trimming and rejects non-text', () => {
    assert.equal(parseStudentLearningFields({ individualGoals: ` ${'a'.repeat(1000)} ` }).ok, true);
    assert.equal(parseStudentLearningFields({ individualGoals: 'a'.repeat(1001) }).ok, false);
    assert.equal(parseStudentLearningFields({ individualGoals: null }).ok, false);
  });

  test('PATCH keeps old values for fields that are not sent', () => {
    const stored = { learningLevel: 'ADVANCED', individualGoals: 'Old goal' };
    const patch = (body: unknown) => {
      const result = parseStudentLearningFields(body);
      assert.ok(result.ok);
      return { ...stored, ...result.fields };
    };
    assert.deepEqual(patch({ name: 'Amina' }), stored);
    assert.deepEqual(patch({ learningLevel: 'BEGINNER' }), {
      learningLevel: 'BEGINNER',
      individualGoals: 'Old goal',
    });
    assert.deepEqual(patch({ individualGoals: '' }), {
      learningLevel: 'ADVANCED',
      individualGoals: '',
    });
  });

  test('treats an unrecognised stored level as not set', () => {
    assert.equal(toLearningLevel('ADVANCED'), 'ADVANCED');
    assert.equal(toLearningLevel('unknown'), '');
  });
});
