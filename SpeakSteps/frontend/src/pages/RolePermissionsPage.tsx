import { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { PermissionRow } from '../types.ts';

interface RolePermissionsPageProps {
  token: string;
  permissions: PermissionRow[];
  onRefresh: () => Promise<void>;
}

export function RolePermissionsPage({
  token,
  permissions,
  onRefresh,
}: RolePermissionsPageProps) {
  const [rows, setRows] = useState<PermissionRow[]>(permissions);
  const [toast, setToast] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setRows(permissions);
  }, [permissions]);

  const toggle = (id: string, roleKey: 'admin' | 'teacher' | 'student') => {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [roleKey]: !row[roleKey] } : row)),
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiFetch(
        '/api/admin/permissions',
        {
          method: 'PUT',
          body: JSON.stringify({ permissions: rows }),
        },
        token,
      );
      setToast(true);
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-primary text-on-primary shadow-sm hover:opacity-95 font-headline font-bold text-sm cursor-pointer"
        >
          <span>{saving ? 'Saving...' : 'Save Permissions'}</span>
        </button>
      </div>

      {toast ? (
        <div
          role="status"
          className="p-4 rounded-2xl bg-success-container text-on-success-container flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="font-body text-sm">
              Role permissions updated and enforced.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setToast(false)}
            aria-label="Dismiss"
            className="w-8 h-8 rounded-full inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : null}

      <div className="w-full bg-surface-container-lowest border border-outline-variant rounded-3xl overflow-x-auto shadow-sm">
        <table className="w-full text-left border-collapse">
          <thead className="bg-surface-container-low border-b border-outline-variant">
            <tr>
              <th scope="col" className="px-6 py-4 font-body font-semibold text-sm text-on-surface-variant">
                Capability / Permission
              </th>
              <th scope="col" className="px-6 py-4 text-center font-headline font-bold text-xs text-on-primary-container">
                Administrator
              </th>
              <th scope="col" className="px-6 py-4 text-center font-headline font-bold text-xs text-on-tertiary-container">
                Teacher
              </th>
              <th scope="col" className="px-6 py-4 text-center font-headline font-bold text-xs text-on-secondary-container">
                Student
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {rows.map((row) => (
              <tr key={row.id} className="hover:bg-surface-container-low/50">
                <td className="px-6 py-4 font-body text-base text-on-surface">
                  {row.capability}
                </td>
                <td className="px-6 py-4 text-center">
                  <input
                    type="checkbox"
                    checked={row.admin}
                    onChange={() => toggle(row.id, 'admin')}
                    aria-label={`Administrator: ${row.capability}`}
                    className="w-5 h-5 rounded text-primary focus:ring-primary cursor-pointer"
                  />
                </td>
                <td className="px-6 py-4 text-center">
                  <input
                    type="checkbox"
                    checked={row.teacher}
                    onChange={() => toggle(row.id, 'teacher')}
                    aria-label={`Teacher: ${row.capability}`}
                    className="w-5 h-5 rounded text-primary focus:ring-primary cursor-pointer"
                  />
                </td>
                <td className="px-6 py-4 text-center">
                  <input
                    type="checkbox"
                    checked={row.student}
                    onChange={() => toggle(row.id, 'student')}
                    aria-label={`Student: ${row.capability}`}
                    className="w-5 h-5 rounded text-primary focus:ring-primary cursor-pointer"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
