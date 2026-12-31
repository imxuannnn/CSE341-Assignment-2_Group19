/**
 * Accessibility settings (M3) on top of M1's learner preference columns (Student.pref*).
 * The API speaks normal/large/extra-large; the DB keeps M1's existing labels so M1 is untouched.
 * Also supports LearnerPreference.textToSpeechEnabled, preferredAudioMode, and continuous fontScale.
 */
import { invalid, type FieldErrors } from '../shared/http.ts';
import type { AudioSpeedPref, PreferredAudioMode } from '../types.ts';

export type TextSize = 'normal' | 'large' | 'extra-large';

export interface AccessibilitySettings {
  textSize: TextSize;
  audioSpeed: AudioSpeedPref;
  highContrast: boolean;
  reducedAnimation: boolean;
  soundEnabled: boolean;
  textToSpeechEnabled: boolean;
  preferredAudioMode: PreferredAudioMode;
  fontScale: number;
}

export interface PreferenceRow {
  prefTextSize: string;
  prefAudioSpeed?: string;
  prefHighContrast: boolean;
  prefReducedMotion: boolean;
  prefSoundEnabled: boolean;
  prefTextToSpeech?: boolean;
  prefAudioMode?: string;
  prefFontScale?: number;
}

export const TEXT_SIZES: readonly TextSize[] = ['normal', 'large', 'extra-large'];
export const AUDIO_SPEEDS: readonly AudioSpeedPref[] = [
  'Slow & Clear (0.85x)',
  'Normal Pace (1.0x)',
  'Gentle Pitch + Slow',
];
export const PREFERRED_AUDIO_MODES: readonly PreferredAudioMode[] = [
  'REFERENCE_AUDIO',
  'TEXT_TO_SPEECH',
  'BOTH',
];
export const FONT_SCALE_MIN = 0.85;
export const FONT_SCALE_MAX = 1.5;

const TEXT_TO_DB: Record<TextSize, string> = {
  normal: 'Standard',
  large: 'Large (Recommended)',
  'extra-large': 'Extra Large',
};

const TEXT_TO_SCALE: Record<TextSize, number> = {
  normal: 1.0,
  large: 1.125,
  'extra-large': 1.28,
};

export function textSizeFromDb(value: string): TextSize {
  const found = (Object.entries(TEXT_TO_DB) as [TextSize, string][]).find(([, db]) => db === value);
  return found ? found[0] : 'large';
}

export function audioSpeedFromDb(value?: string): AudioSpeedPref {
  return AUDIO_SPEEDS.includes(value as AudioSpeedPref)
    ? (value as AudioSpeedPref)
    : 'Slow & Clear (0.85x)';
}

export function audioModeFromDb(value?: string): PreferredAudioMode {
  return PREFERRED_AUDIO_MODES.includes(value as PreferredAudioMode)
    ? (value as PreferredAudioMode)
    : 'BOTH';
}

export function clampFontScale(value: number | undefined, fallbackTextSize: TextSize): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, value)) * 1000) / 1000;
  }
  return TEXT_TO_SCALE[fallbackTextSize];
}

export function toSettings(row: PreferenceRow): AccessibilitySettings {
  const textSize = textSizeFromDb(row.prefTextSize);
  return {
    textSize,
    audioSpeed: audioSpeedFromDb(row.prefAudioSpeed),
    highContrast: row.prefHighContrast,
    reducedAnimation: row.prefReducedMotion,
    soundEnabled: row.prefSoundEnabled,
    textToSpeechEnabled: row.prefTextToSpeech ?? true,
    preferredAudioMode: audioModeFromDb(row.prefAudioMode),
    fontScale: clampFontScale(row.prefFontScale, textSize),
  };
}

export function toRowUpdate(patch: Partial<AccessibilitySettings>): Partial<PreferenceRow> {
  const out: Partial<PreferenceRow> = {};
  if (patch.textSize !== undefined) {
    out.prefTextSize = TEXT_TO_DB[patch.textSize];
    if (patch.fontScale === undefined) {
      out.prefFontScale = TEXT_TO_SCALE[patch.textSize];
    }
  }
  if (patch.audioSpeed !== undefined) out.prefAudioSpeed = patch.audioSpeed;
  if (patch.highContrast !== undefined) out.prefHighContrast = patch.highContrast;
  if (patch.reducedAnimation !== undefined) out.prefReducedMotion = patch.reducedAnimation;
  if (patch.soundEnabled !== undefined) out.prefSoundEnabled = patch.soundEnabled;
  if (patch.textToSpeechEnabled !== undefined) out.prefTextToSpeech = patch.textToSpeechEnabled;
  if (patch.preferredAudioMode !== undefined) out.prefAudioMode = patch.preferredAudioMode;
  if (patch.fontScale !== undefined) out.prefFontScale = patch.fontScale;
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
  if (src.audioSpeed !== undefined) {
    if (AUDIO_SPEEDS.includes(src.audioSpeed as AudioSpeedPref)) {
      patch.audioSpeed = src.audioSpeed as AudioSpeedPref;
    } else {
      errors.audioSpeed = 'Invalid audio speed preference.';
    }
  }
  for (const key of ['highContrast', 'reducedAnimation', 'soundEnabled', 'textToSpeechEnabled'] as const) {
    if (src[key] === undefined) continue;
    if (typeof src[key] === 'boolean') patch[key] = src[key] as boolean;
    else errors[key] = `${key} must be true or false.`;
  }
  if (src.preferredAudioMode !== undefined) {
    if (PREFERRED_AUDIO_MODES.includes(src.preferredAudioMode as PreferredAudioMode)) {
      patch.preferredAudioMode = src.preferredAudioMode as PreferredAudioMode;
    } else {
      errors.preferredAudioMode = 'Audio mode must be REFERENCE_AUDIO, TEXT_TO_SPEECH, or BOTH.';
    }
  }
  if (src.fontScale !== undefined) {
    const num = typeof src.fontScale === 'number' ? src.fontScale : Number(src.fontScale);
    if (Number.isFinite(num) && num >= FONT_SCALE_MIN && num <= FONT_SCALE_MAX) {
      patch.fontScale = Math.round(num * 1000) / 1000;
    } else {
      errors.fontScale = `Font scale must be between ${FONT_SCALE_MIN} and ${FONT_SCALE_MAX}.`;
    }
  }
  if (Object.keys(errors).length > 0) throw invalid(errors);
  if (Object.keys(patch).length === 0) {
    throw invalid({ settings: 'Provide at least one setting to update.' });
  }
  return patch;
}
