import type { PrismaClient } from '../generated/prisma/client.ts';
import type { AccessibilityRepository } from './routes.ts';

const select = {
  prefTextSize: true,
  prefAudioSpeed: true,
  prefHighContrast: true,
  prefReducedMotion: true,
  prefSoundEnabled: true,
  prefTextToSpeech: true,
  prefAudioMode: true,
  prefFontScale: true,
} as const;

export function createPrismaAccessibilityRepository(
  getPrisma: () => PrismaClient,
): AccessibilityRepository {
  return {
    getPreferences(studentId) {
      return getPrisma().student.findUnique({ where: { id: studentId }, select });
    },
    updatePreferences(studentId, data) {
      return getPrisma().student.update({ where: { id: studentId }, data, select });
    },
  };
}
