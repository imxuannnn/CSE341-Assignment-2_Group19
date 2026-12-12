import { useState, type FormEvent } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { BrandMark } from '../components/BrandMark.tsx';
import { apiFetch } from '../lib/api.ts';

interface TeacherSignUpPageProps {
  onBackLogin: () => void;
  onBackHome: () => void;
}

export function TeacherSignUpPage({ onBackLogin, onBackHome }: TeacherSignUpPageProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess(false);

    if (!name.trim() || !email.trim() || !password || !confirmPassword || !inviteCode.trim()) {
      setError('Please fill in all required fields, including your invitation code.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match. Please re-enter them.');
      return;
    }

    setLoading(true);
    try {
      await apiFetch('/api/auth/teacher-signup', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password,
          inviteCode: inviteCode.trim(),
        }),
      });
      setSuccess(true);
      setName('');
      setEmail('');
      setPassword('');
      setConfirmPassword('');
      setInviteCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <header className="bg-surface-container-lowest border-b border-outline-variant">
        <div className="max-w-5xl mx-auto px-4 md:px-8 py-4 flex items-center justify-between gap-4">
          <BrandMark onClick={onBackHome} />
          <button
            type="button"
            onClick={onBackLogin}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full bg-surface-container-low text-on-surface hover:bg-primary-container hover:text-on-primary-container font-headline font-bold text-sm cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Staff Login</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center py-12 px-4">
        <div className="w-full max-w-lg bg-surface-container-lowest border border-outline-variant rounded-3xl p-8 shadow-md flex flex-col gap-6">
          <div className="flex flex-col gap-1">
            <h1 className="font-headline font-bold text-3xl text-on-surface">
              Teacher Sign Up
            </h1>
            <p className="font-body text-base text-on-surface-variant">
              Register for a Teacher account at PPDK USM. New registrations require administrator approval before accessing the Teacher Dashboard.
            </p>
          </div>

          {success ? (
            <div
              role="status"
              className="p-4 rounded-2xl bg-success-container text-on-success-container flex items-start gap-3"
            >
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex flex-col gap-1">
                <p className="font-headline font-bold text-base">Registration Submitted</p>
                <p className="font-body text-sm">
                  Your teacher account is pending Administrator approval. Once approved, you can sign in on Staff Login.
                </p>
              </div>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="p-4 rounded-2xl bg-error-container text-on-error-container flex items-start gap-3"
            >
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="font-body text-sm">{error}</p>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm text-on-surface">Full name</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Cikgu Nurul Huda"
                className="w-full min-h-[48px] px-4 rounded-xl bg-surface-container-lowest border border-outline-variant text-base text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm text-on-surface">
                Email address
              </span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nurul@ppdk.usm.my"
                inputMode="email"
                className="w-full min-h-[48px] px-4 rounded-xl bg-surface-container-lowest border border-outline-variant text-base text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
              />
            </label>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">Password</span>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full min-h-[48px] px-4 rounded-xl bg-surface-container-lowest border border-outline-variant text-base text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Confirm password
                </span>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full min-h-[48px] px-4 rounded-xl bg-surface-container-lowest border border-outline-variant text-base text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="font-body font-semibold text-sm text-on-surface">
                Invitation / Verification Code
              </span>
              <input
                type="text"
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="PPDK-2026-TCH"
                className="w-full min-h-[48px] px-4 rounded-xl bg-surface-container-lowest border border-outline-variant font-mono text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
              />
              <span className="font-body text-xs text-on-surface-variant">
                Provided by your PPDK USM Administrator. Administrator accounts cannot be registered publicly.
              </span>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center min-h-[52px] px-6 rounded-full bg-primary text-on-primary shadow-sm hover:opacity-95 disabled:opacity-60 font-headline font-bold text-base cursor-pointer"
            >
              <span>{loading ? 'Submitting...' : 'Create Account'}</span>
            </button>
          </form>

          <p className="text-center font-body text-sm text-on-surface-variant">
            Already have an approved staff account?{' '}
            <button
              type="button"
              onClick={onBackLogin}
              className="font-headline font-bold text-sm text-primary hover:underline cursor-pointer"
            >
              Back to Staff Login
            </button>
          </p>
        </div>
      </main>
    </div>
  );
}
