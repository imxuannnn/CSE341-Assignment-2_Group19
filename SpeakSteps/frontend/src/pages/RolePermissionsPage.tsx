import { Check, Minus } from 'lucide-react';
import type { PermissionRow } from '../types.ts';

interface RolePermissionsPageProps {
  permissions: PermissionRow[];
}

function PermissionBadge({ granted, label }: { granted: boolean; label: string }) {
  return granted ? (
    <span
      aria-label={`${label}: Granted`}
      className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-success-container text-on-success-container"
    >
      <Check className="w-4 h-4" aria-hidden="true" />
    </span>
  ) : (
    <span
      aria-label={`${label}: Not granted`}
      className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-surface-container-high text-on-surface-variant"
    >
      <Minus className="w-4 h-4" aria-hidden="true" />
    </span>
  );
}

export function RolePermissionsPage({ permissions }: RolePermissionsPageProps) {
  return (
    <div className="flex flex-col gap-6">
      <p className="font-body text-sm text-on-surface-variant">
        Overview of the permissions granted to each role across SpeakSteps (read-only reference).
      </p>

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
            {permissions.map((row) => (
              <tr key={row.id} className="hover:bg-surface-container-low/50">
                <td className="px-6 py-4 font-body text-base text-on-surface">
                  {row.capability}
                </td>
                <td className="px-6 py-4 text-center">
                  <PermissionBadge granted={row.admin} label={`Administrator: ${row.capability}`} />
                </td>
                <td className="px-6 py-4 text-center">
                  <PermissionBadge granted={row.teacher} label={`Teacher: ${row.capability}`} />
                </td>
                <td className="px-6 py-4 text-center">
                  <PermissionBadge granted={row.student} label={`Student: ${row.capability}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
