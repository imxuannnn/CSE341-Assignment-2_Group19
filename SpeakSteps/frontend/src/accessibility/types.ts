export type TextSize = 'normal' | 'large' | 'extra-large';

export interface AccessibilitySettings {
  textSize: TextSize;
  highContrast: boolean;
  reducedAnimation: boolean;
  soundEnabled: boolean;
}

export const DEFAULT_SETTINGS: AccessibilitySettings = {
  textSize: 'large',
  highContrast: false,
  reducedAnimation: true,
  soundEnabled: true,
};

export const TEXT_SIZE_OPTIONS: { value: TextSize; label: string; sample: string }[] = [
  { value: 'normal', label: 'Normal', sample: 'Aa' },
  { value: 'large', label: 'Large', sample: 'Aa' },
  { value: 'extra-large', label: 'Extra large', sample: 'Aa' },
];

/** M1 session profiles use the older label set; map them once at the edge. */
export function fromProfilePreferences(p: {
  textSize: string;
  highContrast: boolean;
  reducedMotion: boolean;
  soundEnabled: boolean;
}): AccessibilitySettings {
  return {
    textSize: p.textSize === 'Extra Large' ? 'extra-large' : p.textSize === 'Standard' ? 'normal' : 'large',
    highContrast: p.highContrast,
    reducedAnimation: p.reducedMotion,
    soundEnabled: p.soundEnabled,
  };
}

export function isSettings(v: unknown): v is AccessibilitySettings {
  const s = v as AccessibilitySettings;
  return (
    !!s &&
    ['normal', 'large', 'extra-large'].includes(s.textSize) &&
    typeof s.highContrast === 'boolean' &&
    typeof s.reducedAnimation === 'boolean' &&
    typeof s.soundEnabled === 'boolean'
  );
}
