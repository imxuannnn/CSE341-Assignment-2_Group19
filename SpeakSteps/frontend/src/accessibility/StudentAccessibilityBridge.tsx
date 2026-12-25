import { useEffect } from 'react';
import { useAccessibility } from './AccessibilityProvider.tsx';
import { loadStudentSettings } from './accessibilityApi.ts';
import { fromProfilePreferences } from './types.ts';
import type { StudentProfile } from '../types.ts';

/**
 * Renders nothing. While a student is signed in it makes the provider follow that student's
 * settings: seeded instantly from the login profile, then refreshed from the API (or the offline
 * cache when the network is down). On unmount the device-wide settings come back.
 */
export function StudentAccessibilityBridge({
  token,
  student,
}: {
  token: string;
  student: StudentProfile;
}) {
  const { replace, setMode } = useAccessibility();
  const studentId = student.id;
  const seed = student.preferences;

  useEffect(() => {
    let active = true;
    setMode('student');
    replace(fromProfilePreferences(seed));
    void loadStudentSettings(studentId, token)
      .then((r) => {
        if (active) replace(r.settings);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      setMode('device');
    };
    // `seed` intentionally omitted: it is only the first-paint value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId, token, replace, setMode]);

  return null;
}
