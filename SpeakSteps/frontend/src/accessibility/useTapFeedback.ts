import { useEffect } from 'react';
import { unlockTone, useAccessibility, warmUpTone } from './AccessibilityProvider.tsx';

const CONTROL_SELECTOR = 'button, a[href], summary, [role="button"], [role="tab"], [role="switch"]';
/** Keeps the pressed look on screen long enough to notice, even for a very quick tap. */
const PRESSED_MS = 150;

/**
 * Instant feedback on student screens (<100 ms requirement).
 *
 * Reacts on press, not on release, and never waits for React or the network: the control gets
 * `data-pressed` (styled in index.css) and the tap tone plays if the student has sounds on.
 * One listener covers every control, so new buttons and exercises need no extra code.
 *
 * Opt out of the tone (not the pressed look) with:
 *  - `data-tap-sound="off"` on a control or any parent
 *  - `data-mic-active="true"` anywhere on the page, so the tone is never recorded as speech
 */
export function useTapFeedback(): void {
  const { playTone } = useAccessibility();

  useEffect(() => {
    warmUpTone();
    const timers = new Map<Element, number>();

    const press = (target: EventTarget | null) => {
      const control = target instanceof Element ? target.closest(CONTROL_SELECTOR) : null;
      if (!control || control.matches(':disabled, [aria-disabled="true"]')) return;

      control.setAttribute('data-pressed', 'true');
      window.clearTimeout(timers.get(control));
      timers.set(
        control,
        window.setTimeout(() => {
          control.removeAttribute('data-pressed');
          timers.delete(control);
        }, PRESSED_MS),
      );

      if (
        !control.closest('[data-tap-sound="off"]') &&
        !document.querySelector('[data-mic-active="true"]')
      ) {
        playTone('tap');
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.isPrimary && e.button === 0) press(e.target);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) press(e.target);
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    // Touch browsers only allow sound once the first finger lifts.
    document.addEventListener('pointerup', unlockTone, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerup', unlockTone, true);
      timers.forEach((timer, control) => {
        window.clearTimeout(timer);
        control.removeAttribute('data-pressed');
      });
    };
  }, [playTone]);
}
