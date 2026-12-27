/**
 * Accessibility REST routes (M3). Mounted under /api by server.ts.
 *   GET /api/accessibility/me             Student  - own settings
 *   PUT /api/accessibility/me             Student  - update own settings
 *   GET /api/accessibility/:studentId     Teacher/Admin (own students) or the student themself
 *   PUT /api/accessibility/:studentId     same rules
 */
import express from 'express';
import type { RequestHandler, Request } from 'express';
import type { UserRole } from '../types.ts';
import {
  authOf,
  errorHandler,
  forbidden,
  handle,
  HttpError,
  isUuid,
} from '../shared/http.ts';
import type { StudentScope } from '../shared/studentScope.ts';
import {
  parseSettingsPatch,
  toRowUpdate,
  toSettings,
  type AccessibilitySettings,
  type PreferenceRow,
} from './service.ts';

export interface AccessibilityRepository {
  getPreferences(studentId: string): Promise<PreferenceRow | null>;
  updatePreferences(studentId: string, data: Partial<PreferenceRow>): Promise<PreferenceRow>;
}

export interface AccessibilityRouterDeps {
  repo: AccessibilityRepository;
  scope: StudentScope;
  requireAuth: (roles: UserRole[]) => RequestHandler;
  logActivity?: (account: string, action: string) => Promise<void>;
}

export function createAccessibilityRouter(deps: AccessibilityRouterDeps) {
  const router = express.Router();
  const auth = deps.requireAuth(['Administrator', 'Teacher', 'Student']);

  async function resolveTarget(req: Request): Promise<string> {
    const caller = authOf(req);
    const raw = req.params.studentId;
    const id = raw === 'me' ? caller.sub : raw;
    if (raw === 'me' && caller.role !== 'Student') {
      throw new HttpError(400, 'Staff must specify a student id.');
    }
    if (!isUuid(id)) throw new HttpError(404, 'Student not found.');
    if (!(await deps.scope.canAccessStudent(caller, id))) {
      // 404 for out-of-scope ids so existence is not leaked.
      if (caller.role === 'Student') throw forbidden();
      throw new HttpError(404, 'Student not found.');
    }
    return id;
  }

  router.get(
    '/accessibility/:studentId',
    auth,
    handle(async (req, res) => {
      const id = await resolveTarget(req);
      const row = await deps.repo.getPreferences(id);
      if (!row) throw new HttpError(404, 'Student not found.');
      res.json({ studentId: id, settings: toSettings(row) satisfies AccessibilitySettings });
    }),
  );

  router.put(
    '/accessibility/:studentId',
    auth,
    handle(async (req, res) => {
      const id = await resolveTarget(req);
      const patch = parseSettingsPatch(req.body);
      const row = await deps.repo.updatePreferences(id, toRowUpdate(patch));
      const caller = authOf(req);
      void deps.logActivity?.(caller.name, `Updated accessibility settings for student ${id}`);
      res.json({ studentId: id, settings: toSettings(row) });
    }),
  );

  router.use(errorHandler);
  return router;
}
