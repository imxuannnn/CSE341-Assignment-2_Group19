import { useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Lock, User } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { Classroom, StaffUser } from '../types.ts';

interface StaffSettingsPageProps {
  token: string;
  currentUser: StaffUser;
  classes?: Classroom[];
  institutionName: string;
  teacherInviteCode: string;
  onRefresh: () => Promise<void>;
}

export function StaffSettingsPage({
  token,
  currentUser,
  classes = [],
  institutionName,
  teacherInviteCode,
  onRefresh,
}: StaffSettingsPageProps) {
  const [fullName, setFullName] = useState(currentUser.name);
  const [displayName, setDisplayName] = useState(currentUser.displayName || currentUser.name);
  const [personalEmail, setPersonalEmail] = useState(currentUser.personalEmail || '');
  const [instName, setInstName] = useState(institutionName);
  const [inviteCode, setInviteCode] = useState(teacherInviteCode);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwToast, setPwToast] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwSaving, setPwSaving] = useState(false);

  const assignedClassNames =
    classes.length > 0 ? classes.map((c) => c.name).join(', ') : 'No classes assigned yet';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setToast('');
    setSaving(true);
    try {
      await apiFetch(
        '/api/staff/settings',
        {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: fullName.trim(),
            displayName: displayName.trim(),
            personalEmail: personalEmail.trim(),
            institutionName: instName.trim(),
            teacherInviteCode: inviteCode.trim(),
          }),
        },
        token,
      );
      setToast('Profile settings updated successfully.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwToast('');

    if (newPassword.length < 6) {
      setPwError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('New password and confirmation do not match.');
      return;
    }

    setPwSaving(true);
    try {
      await apiFetch(
        '/api/staff/change-password',
        {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        },
        token,
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwToast('Password changed successfully.');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="max-w-2xl flex flex-col gap-6">
      {toast ? (
        <div
          role="status"
          className="p-4 rounded-2xl bg-success-container text-on-success-container flex items-center gap-2"
        >
          <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="text-sm">{toast}</span>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-error-container text-on-error-container flex items-center gap-2"
        >
          <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="text-sm">{error}</span>
        </div>
      ) : null}

      {/* Profile & Portal Settings */}
      <form
        onSubmit={handleSubmit}
        className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 md:p-8 shadow-sm flex flex-col gap-5"
      >
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-primary-container text-primary shrink-0">
            <User className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-headline font-bold text-xl text-on-surface">
              {currentUser.role === 'Administrator' ? 'Admin Profile & Portal Settings' : 'Teacher Profile'}
            </h2>
            <p className="font-body text-xs text-on-surface-variant">
              {currentUser.role} · {currentUser.status}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="font-body font-semibold text-sm">Full Name (Real Name)</span>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
            />
            <span className="text-xs text-on-surface-variant">
              Used for official records and progress reports.
            </span>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-body font-semibold text-sm">Display Name</span>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Cikgu Ali"
              className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
            />
            <span className="text-xs text-on-surface-variant">
              Shown in the portal header. Leave blank to use your full name.
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="font-body font-semibold text-sm">Email Address</span>
            <input
              type="email"
              readOnly
              value={currentUser.email}
              className="min-h-[48px] px-4 rounded-xl border border-outline-variant bg-surface-container-low text-on-surface-variant cursor-not-allowed"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-body font-semibold text-sm">Personal Email</span>
            <input
              type="email"
              value={personalEmail}
              onChange={(e) => setPersonalEmail(e.target.value)}
              placeholder="e.g. ali.personal@gmail.com"
              className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
            />
            <span className="text-xs text-on-surface-variant">
              Visible to Admin so they can send a new password if you forget yours.
            </span>
          </label>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="font-body font-semibold text-sm">Role</span>
          <input
            type="text"
            readOnly
            value={currentUser.role}
            className="min-h-[48px] px-4 rounded-xl border border-outline-variant bg-surface-container-low text-on-surface-variant cursor-not-allowed"
          />
        </label>

        {currentUser.role === 'Teacher' ? (
          <>
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm">Assigned Classes</span>
              <input
                type="text"
                readOnly
                value={assignedClassNames}
                className="min-h-[48px] px-4 rounded-xl border border-outline-variant bg-surface-container-low text-on-surface-variant cursor-not-allowed"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm">Centre / Institution</span>
              <input
                type="text"
                readOnly
                value={institutionName}
                className="min-h-[48px] px-4 rounded-xl border border-outline-variant bg-surface-container-low text-on-surface-variant cursor-not-allowed"
              />
            </label>
          </>
        ) : null}

        {currentUser.role === 'Administrator' ? (
          <>
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm">Centre / Institution Name</span>
              <input
                type="text"
                value={instName}
                onChange={(e) => setInstName(e.target.value)}
                className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm">
                Teacher Sign-Up Invitation Code
              </span>
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                className="min-h-[48px] px-4 rounded-xl border border-outline-variant font-mono"
              />
              <span className="text-xs text-on-surface-variant">
                Share this code with new teachers at PPDK USM so they can submit registration requests.
              </span>
            </label>
          </>
        ) : null}

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[48px] px-8 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </form>

      {/* Change Password */}
      <form
        onSubmit={handleChangePassword}
        className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 md:p-8 shadow-sm flex flex-col gap-5"
      >
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-secondary-container text-on-secondary-container shrink-0">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-headline font-bold text-xl text-on-surface">
              Change Password
            </h2>
            <p className="font-body text-xs text-on-surface-variant">
              Use at least 6 characters for your account password.
            </p>
          </div>
        </div>

        {pwToast ? (
          <div
            role="status"
            className="p-3 rounded-xl bg-success-container text-on-success-container flex items-center gap-2 text-sm"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{pwToast}</span>
          </div>
        ) : null}

        {pwError ? (
          <div
            role="alert"
            className="p-3 rounded-xl bg-error-container text-on-error-container flex items-center gap-2 text-sm"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{pwError}</span>
          </div>
        ) : null}

        <label className="flex flex-col gap-1.5">
          <span className="font-body font-semibold text-sm">Current Password</span>
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="font-body font-semibold text-sm">New Password</span>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-body font-semibold text-sm">Confirm New Password</span>
            <input
              type="password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="min-h-[48px] px-4 rounded-xl border border-outline-variant"
            />
          </label>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={pwSaving}
            className="min-h-[48px] px-8 rounded-full bg-secondary text-on-secondary font-headline font-bold text-sm cursor-pointer disabled:opacity-60"
          >
            {pwSaving ? 'Updating...' : 'Update Password'}
          </button>
        </div>
      </form>
    </div>
  );
}
