/**
 * Applies accessibility settings to the whole app, live.
 *
 * Settings become data-attributes on <html>; index.css maps them to CSS variables
 * (font scale, contrast palette, motion, touch-target size). The DOM is updated synchronously
 * inside `update()` (before React re-renders) so feedback is immediate; `lastApplyMs` records how
 * long that took so the panel can show evidence for the <100 ms requirement.
 */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_SETTINGS,
  isSettings,
  normalizeSettings,
  TEXT_SIZE_TO_SCALE,
  type AccessibilitySettings,
} from './types.ts';

const LOCAL_KEY = 'speaksteps-a11y-device';

export type SettingsMode = 'device' | 'student';

interface AccessibilityContextValue {
  settings: AccessibilitySettings;
  mode: SettingsMode;
  /** Milliseconds the last change took to reach the screen (null until something changed). */
  lastApplyMs: number | null;
  /** Apply a change immediately. Returns the apply time in ms and the merged settings. */
  update: (patch: Partial<AccessibilitySettings>) => number;
  /** Apply a change immediately and return the newly merged settings object. */
  updateAndGet: (patch: Partial<AccessibilitySettings>) => AccessibilitySettings;
  /** Replace all settings (e.g. loaded from the server). Not persisted on this device. */
  replace: (next: AccessibilitySettings) => void;
  /** Switch between device-wide settings (staff / signed out) and a student's own settings. */
  setMode: (mode: SettingsMode) => void;
  /** Short confirmation tone; silent when sound is disabled. */
  playTone: (kind?: 'tap' | 'success') => void;
}

const AccessibilityContext = createContext<AccessibilityContextValue | null>(null);

export function applyToDocument(s: AccessibilitySettings): void {
  const root = document.documentElement;
  root.dataset.textSize = s.textSize;
  root.dataset.contrast = s.highContrast ? 'high' : 'normal';
  root.dataset.motion = s.reducedAnimation ? 'reduced' : 'full';
  root.dataset.sound = s.soundEnabled ? 'on' : 'off';
  root.dataset.tts = s.textToSpeechEnabled ? 'on' : 'off';
  root.dataset.audioMode = s.preferredAudioMode;
  const px = Math.round(s.fontScale * 16 * 10) / 10;
  root.style.fontSize = `${px}px`;
}

function readDeviceSettings(): AccessibilitySettings {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (isSettings(parsed)) return normalizeSettings(parsed);
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SETTINGS;
}

let audioCtx: AudioContext | null = null;
function tone(kind: 'tap' | 'success') {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    audioCtx ??= new Ctor();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const now = audioCtx.currentTime;
    osc.frequency.value = kind === 'success' ? 784 : 523;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.15, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'success' ? 0.25 : 0.1));
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  } catch {
    // Audio is optional.
  }
}

export function AccessibilityProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(() => {
    const s = readDeviceSettings();
    applyToDocument(s); // before first paint of the app tree
    return s;
  });
  const [settings, setSettings] = useState<AccessibilitySettings>(initial);
  const [mode, setModeState] = useState<SettingsMode>('device');
  const [lastApplyMs, setLastApplyMs] = useState<number | null>(null);
  const settingsRef = useRef(settings);
  const modeRef = useRef<SettingsMode>('device');

  const commit = useCallback((next: AccessibilitySettings) => {
    settingsRef.current = next;
    applyToDocument(next);
    setSettings(next);
  }, []);

  const updateAndGet = useCallback(
    (patch: Partial<AccessibilitySettings>) => {
      const start = performance.now();
      const syncedPatch: Partial<AccessibilitySettings> = { ...patch };
      if (patch.textSize !== undefined && patch.fontScale === undefined) {
        syncedPatch.fontScale = TEXT_SIZE_TO_SCALE[patch.textSize];
      }
      const next = normalizeSettings({ ...settingsRef.current, ...syncedPatch });
      commit(next);
      if (modeRef.current === 'device') {
        try {
          localStorage.setItem(LOCAL_KEY, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
      }
      if (next.soundEnabled) tone('tap');
      const ms = performance.now() - start;
      setLastApplyMs(ms);
      return next;
    },
    [commit],
  );

  const update = useCallback(
    (patch: Partial<AccessibilitySettings>) => {
      const start = performance.now();
      updateAndGet(patch);
      return performance.now() - start;
    },
    [updateAndGet],
  );

  const replace = useCallback((next: AccessibilitySettings) => commit(normalizeSettings(next)), [commit]);

  const setMode = useCallback(
    (next: SettingsMode) => {
      if (modeRef.current === next) return;
      modeRef.current = next;
      setModeState(next);
      if (next === 'device') commit(readDeviceSettings());
    },
    [commit],
  );

  const playTone = useCallback((kind: 'tap' | 'success' = 'tap') => {
    if (settingsRef.current.soundEnabled) tone(kind);
  }, []);

  const value = useMemo(
    () => ({ settings, mode, lastApplyMs, update, updateAndGet, replace, setMode, playTone }),
    [settings, mode, lastApplyMs, update, updateAndGet, replace, setMode, playTone],
  );

  return <AccessibilityContext.Provider value={value}>{children}</AccessibilityContext.Provider>;
}

export function useAccessibility(): AccessibilityContextValue {
  const ctx = useContext(AccessibilityContext);
  if (!ctx) throw new Error('useAccessibility must be used inside <AccessibilityProvider>.');
  return ctx;
}
