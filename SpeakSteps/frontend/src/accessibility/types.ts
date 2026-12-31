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

export const AUDIO_SPEED_OPTIONS: { value: AudioSpeedPref; label: string }[] = [
  { value: 'Slow & Clear (0.85x)', label: 'Slow & Clear (0.85x)' },
  { value: 'Normal Pace (1.0x)', label: 'Normal Pace (1.0x)' },
  { value: 'Gentle Pitch + Slow', label: 'Gentle Pitch + Slow' },
];

export const FONT_SCALE_MIN = 0.85;
export const FONT_SCALE_MAX = 1.5;

export const TEXT_SIZE_TO_SCALE: Record<TextSize, number> = {
  normal: 1.0,
  large: 1.125,
  'extra-large': 1.28,
};

export const DEFAULT_SETTINGS: AccessibilitySettings = {
  textSize: 'large',
  audioSpeed: 'Slow & Clear (0.85x)',
  highContrast: false,
  reducedAnimation: true,
  soundEnabled: true,
  textToSpeechEnabled: true,
  preferredAudioMode: 'BOTH',
  fontScale: 1.125,
};

export const TEXT_SIZE_OPTIONS: { value: TextSize; label: string; sample: string }[] = [
  { value: 'normal', label: 'Normal', sample: 'Aa' },
  { value: 'large', label: 'Large', sample: 'Aa' },
  { value: 'extra-large', label: 'Extra large', sample: 'Aa' },
];

export const AUDIO_MODE_OPTIONS: { value: PreferredAudioMode; label: string; help: string }[] = [
  {
    value: 'BOTH',
    label: 'Both (Recommended)',
    help: 'Use teacher recording if available, with voice reading as backup',
  },
  {
    value: 'REFERENCE_AUDIO',
    label: 'Reference Audio',
    help: 'Prefer recorded teacher audio clips only',
  },
  {
    value: 'TEXT_TO_SPEECH',
    label: 'Text-to-Speech',
    help: 'Always read target words aloud using speech synthesis',
  },
];

export function clampFontScale(value: number | undefined, fallbackTextSize: TextSize): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, value)) * 1000) / 1000;
  }
  return TEXT_SIZE_TO_SCALE[fallbackTextSize];
}

/** M1 session profiles use the older label set; map them once at the edge. */
export function fromProfilePreferences(p: {
  textSize: string;
  audioSpeed?: AudioSpeedPref;
  highContrast: boolean;
  reducedMotion: boolean;
  soundEnabled: boolean;
  textToSpeechEnabled?: boolean;
  preferredAudioMode?: PreferredAudioMode;
  fontScale?: number;
}): AccessibilitySettings {
  const textSize: TextSize =
    p.textSize === 'Extra Large' ? 'extra-large' : p.textSize === 'Standard' ? 'normal' : 'large';
  const audioSpeed: AudioSpeedPref = AUDIO_SPEED_OPTIONS.some((o) => o.value === p.audioSpeed)
    ? (p.audioSpeed as AudioSpeedPref)
    : 'Slow & Clear (0.85x)';
  const preferredAudioMode: PreferredAudioMode =
    p.preferredAudioMode === 'REFERENCE_AUDIO' ||
    p.preferredAudioMode === 'TEXT_TO_SPEECH' ||
    p.preferredAudioMode === 'BOTH'
      ? p.preferredAudioMode
      : 'BOTH';
  return {
    textSize,
    audioSpeed,
    highContrast: p.highContrast,
    reducedAnimation: p.reducedMotion,
    soundEnabled: p.soundEnabled,
    textToSpeechEnabled: p.textToSpeechEnabled ?? true,
    preferredAudioMode,
    fontScale: clampFontScale(p.fontScale, textSize),
  };
}

export function isSettings(v: unknown): v is AccessibilitySettings {
  const s = v as Partial<AccessibilitySettings>;
  return (
    !!s &&
    ['normal', 'large', 'extra-large'].includes(s.textSize as string) &&
    typeof s.highContrast === 'boolean' &&
    typeof s.reducedAnimation === 'boolean' &&
    typeof s.soundEnabled === 'boolean'
  );
}

/** Upgrades older cached device settings missing the newer preference fields. */
export function normalizeSettings(raw: Partial<AccessibilitySettings>): AccessibilitySettings {
  const textSize: TextSize =
    raw.textSize === 'normal' || raw.textSize === 'large' || raw.textSize === 'extra-large'
      ? raw.textSize
      : 'large';
  const audioSpeed: AudioSpeedPref = AUDIO_SPEED_OPTIONS.some((o) => o.value === raw.audioSpeed)
    ? (raw.audioSpeed as AudioSpeedPref)
    : 'Slow & Clear (0.85x)';
  const preferredAudioMode: PreferredAudioMode =
    raw.preferredAudioMode === 'REFERENCE_AUDIO' ||
    raw.preferredAudioMode === 'TEXT_TO_SPEECH' ||
    raw.preferredAudioMode === 'BOTH'
      ? raw.preferredAudioMode
      : 'BOTH';
  return {
    textSize,
    audioSpeed,
    highContrast: Boolean(raw.highContrast),
    reducedAnimation: raw.reducedAnimation ?? true,
    soundEnabled: raw.soundEnabled ?? true,
    textToSpeechEnabled: raw.textToSpeechEnabled ?? true,
    preferredAudioMode,
    fontScale: clampFontScale(raw.fontScale, textSize),
  };
}
