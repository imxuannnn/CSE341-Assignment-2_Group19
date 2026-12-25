/**
 * Accessibility settings (M3) on top of M1's learner preference columns (Student.pref*).
 * The API speaks normal/large/extra-large; the DB keeps M1's existing labels so M1 is untouched.
 */
import { invalid, type FieldErrors } from '../shared/http.ts';

export type TextSize = 'normal' | 'large' | 'extra-large';

export interface AccessibilitySettings {
  textSize: TextSize;
  highContrast: boolean;
  reducedAnimation: boolean;
  soundEnabled: boolean;
}

export interface PreferenceRow {
  prefTextSize: string;
  prefHighContrast: boolean;
  prefReducedMotion: boolean;
  prefSoundEnabled: boolean;
}

export const TEXT_SIZES: readonly TextSize[] = ['normal', 'large', 'extra-large'];

const TEXT_TO_DB: Record<TextSize, string> = {
  normal: 'Standard',
  large: 'Large (Recommended)',
  'extra-large': 'Extra Large',
};

export function textSizeFromDb(value: string): TextSize {
  const found = (Object.entries(TEXT_TO_DB) as [TextSize, string][]).find(([, db]) => db === value);
  return found ? found[0] : 'large';
}

export function toSettings(row: PreferenceRow): AccessibilitySettings {
  return {
    textSize: textSizeFromDb(row.prefTextSize),
    highContrast: row.prefHighContrast,
    reducedAnimation: row.prefReducedMotion,
    soundEnabled: row.prefSoundEnabled,
  };
}

export function toRowUpdate(patch: Partial<AccessibilitySettings>): Partial<PreferenceRow> {
  const out: Partial<PreferenceRow> = {};
  if (patch.textSize !== undefined) out.prefTextSize = TEXT_TO_DB[patch.textSize];
  if (patch.highContrast !== undefined) out.prefHighContrast = patch.highContrast;
  if (patch.reducedAnimation !== undefined) out.prefReducedMotion = patch.reducedAnimation;
  if (patch.soundEnabled !== undefined) out.prefSoundEnabled = patch.soundEnabled;
  return out;
}

/** Validates a partial update. Unknown keys are ignored; wrong types are rejected. */
export function parseSettingsPatch(body: unknown): Partial<AccessibilitySettings> {
  const src = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const errors: FieldErrors = {};
  const patch: Partial<AccessibilitySettings> = {};

  if (src.textSize !== undefined) {
    if (TEXT_SIZES.includes(src.textSize as TextSize)) patch.textSize = src.textSize as TextSize;
    else errors.textSize = 'Text size must be normal, large or extra-large.';
  }
  for (const key of ['highContrast', 'reducedAnimation', 'soundEnabled'] as const) {
    if (src[key] === undefined) continue;
    if (typeof src[key] === 'boolean') patch[key] = src[key] as boolean;
    else errors[key] = `${key} must be true or false.`;
  }
  if (Object.keys(errors).length > 0) throw invalid(errors);
  if (Object.keys(patch).length === 0) {
    throw invalid({ settings: 'Provide at least one setting to update.' });
  }
  return patch;
}
