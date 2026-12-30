/**
 * Placeholder pronunciation activities, used only while M2 has nothing to offer
 * (see activityCatalog.ts). Ids are prefixed `mock-` so they can never clash with M2 uuids.
 */
export interface ActivitySummary {
  id: string;
  title: string;
  description: string;
  targetWords: string[];
  source: 'm2' | 'placeholder';
}

export const MOCK_ACTIVITY_PREFIX = 'mock-';

export const MOCK_ACTIVITIES: readonly ActivitySummary[] = [
  { id: 'mock-cat', title: 'Say "cat"', description: 'Basic /k/ sound.', targetWords: ['cat'], source: 'placeholder' },
  { id: 'mock-dog', title: 'Say "dog"', description: 'Basic /d/ sound.', targetWords: ['dog'], source: 'placeholder' },
  { id: 'mock-apple', title: 'Say "apple"', description: 'Open /a/ sound.', targetWords: ['apple'], source: 'placeholder' },
  { id: 'mock-ball', title: 'Say "ball"', description: 'Lips together for /b/.', targetWords: ['ball'], source: 'placeholder' },
  { id: 'mock-sun', title: 'Say "sun"', description: 'Smooth /s/ sound.', targetWords: ['sun'], source: 'placeholder' },
  { id: 'mock-colours', title: 'Colour words', description: 'red, blue, green', targetWords: ['red', 'blue', 'green'], source: 'placeholder' },
];
