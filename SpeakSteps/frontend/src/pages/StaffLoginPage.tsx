import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  AudioWaveform,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldPlus,
  X,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark.tsx';
import { apiFetch } from '../lib/api.ts';
import type { AuthSession, StaffUser } from '../types.ts';

interface StaffLoginPageProps {
  onBack: () => void;
  onBackHome: () => void;
  onGoSignUp: () => void;
  onAuthenticated: (session: AuthSession) => void;
}

export function StaffLoginPage({
  onBack,
  onBackHome,
  onGoSignUp,
  onAuthenticated,
}: StaffLoginPageProps) {
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [envAdminWaiting, setEnvAdminWaiting] = useState(false);
  const [setupMode, setSetupMode] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [adminName, setAdminName] = useState('PPDK USM Administrator');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSending, setForgotSending] = useState(false);
  const [forgotDone, setForgotDone] = useState('');
  const [forgotError, setForgotError] = useState('');

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setForgotError('');
    setForgotDone('');
    const target = forgotEmail.trim() || email.trim();
    if (!target || !target.includes('@')) {
      setForgotError('Please enter your account email address.');
      return;
    }
    setForgotSending(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/staff/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: target }),
      });
      setForgotDone(
        res.message ||
          'Message sent to the admin. They will send your new password to your personal email.',
      );
    } catch (err) {
      setForgotError(err instanceof Error ? err.message : 'Unable to send message right now.');
    } finally {
      setForgotSending(false);
    }
  };

  useEffect(() => {
    apiFetch<{
      needsAdminSetup: boolean;
      envAdminConfigured?: boolean;
      hasAdminAccount?: boolean;
    }>('/api/auth/status')
      .then((res) => {
        setNeedsAdminSetup(res.needsAdminSetup);
        setEnvAdminWaiting(Boolean(res.envAdminConfigured && !res.hasAdminAccount));
        if (res.needsAdminSetup) {
          setSetupMode(true);
        }
      })
      .catch((err) => {
        setNeedsAdminSetup(false);
        setEnvAdminWaiting(false);
        if (err instanceof Error && err.message) {
          setError(err.message);
        }
      });
  }, []);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: StaffUser }>(
        '/api/auth/staff-login',
        {
          method: 'POST',
          body: JSON.stringify({ email: email.trim(), password }),
        },
      );
      onAuthenticated({
        token: res.token,
        role: res.user.role,
        userId: res.user.id,
        name: res.user.name,
        email: res.user.email,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetupAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!adminName.trim() || !email.trim() || password.length < 8) {
      setError('Please enter your name, email address, and a password of at least 8 characters.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: StaffUser }>(
        '/api/auth/setup-admin',
        {
          method: 'POST',
          body: JSON.stringify({
            name: adminName.trim(),
            email: email.trim(),
            password,
          }),
        },
      );
      onAuthenticated({
        token: res.token,
        role: res.user.role,
        userId: res.user.id,
        name: res.user.name,
        email: res.user.email,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete initial setup.');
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
            onClick={onBack}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full bg-surface-container-low text-on-surface hover:bg-primary-container hover:text-on-primary-container font-headline font-bold text-sm cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center py-12 px-4">
        <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-3xl p-8 shadow-md flex flex-col gap-6">
          <div className="flex flex-col items-center text-center gap-2">
            <span className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-primary-container text-primary">
              {setupMode ? (
                <ShieldPlus className="w-7 h-7" aria-hidden="true" />
              ) : (
                <AudioWaveform className="w-7 h-7" aria-hidden="true" />
              )}
            </span>
            <h1 className="font-headline font-bold text-3xl text-on-surface">
              {setupMode ? 'Claim Administrator Access' : 'Welcome Back!'}
            </h1>
            <p className="font-body text-base text-on-surface-variant">
              {setupMode
                ? 'First-time setup: create the primary PPDK USM Administrator account to manage teachers, classes, and students.'
                : 'Sign in with your staff account. Your role is assigned automatically.'}
            </p>
          </div>

          {needsAdminSetup ? (
            <div className="flex items-center gap-1 p-1 bg-surface-container-low rounded-xl border border-outline-variant">
              <button
                type="button"
                onClick={() => {
                  setSetupMode(true);
                  setError('');
                }}
                className={`flex-1 py-2 px-3 rounded-lg font-headline font-bold text-xs transition-colors cursor-pointer ${
                  setupMode
                    ? 'bg-surface-container-lowest text-primary shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                First-Time Admin Setup
              </button>
              <button
                type="button"
                onClick={() => {
                  setSetupMode(false);
                  setError('');
                }}
                className={`flex-1 py-2 px-3 rounded-lg font-headline font-bold text-xs transition-colors cursor-pointer ${
                  !setupMode
                    ? 'bg-surface-container-lowest text-primary shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Existing Staff Login
              </button>
            </div>
          ) : null}

          {envAdminWaiting && !setupMode ? (
            <div className="p-4 rounded-2xl bg-tertiary-container/60 border border-outline-variant text-on-tertiary-container flex flex-col gap-1">
              <p className="font-headline font-bold text-sm">
                Activate First Administrator Account
              </p>
              <p className="font-body text-xs leading-relaxed">
                Enter any unused Administrator email (e.g. admin@ppdk.usm.my) and your configured ADMIN_INITIAL_PASSWORD secret to sign in as Administrator and approve pending teachers.
              </p>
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

          {setupMode ? (
            <form onSubmit={handleSetupAdmin} className="flex flex-col gap-4" noValidate>
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Administrator Full Name
                </span>
                <input
                  type="text"
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="e.g. Dr. Aminah Yusof"
                  className="w-full min-h-[48px] px-4 rounded-xl bg-surface-container-lowest border border-outline-variant text-base text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Administrator Email
                </span>
                <div className="relative flex items-center">
                  <Mail
                    className="w-5 h-5 absolute left-3.5 text-on-surface-variant"
                    aria-hidden="true"
                  />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@ppdk.usm.my"
                    inputMode="email"
                    className="w-full min-h-[48px] pl-11 pr-4 rounded-xl bg-surface-container-lowest border border-outline-variant text-base text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
                  />
                </div>
              </label>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="setup-password"
                  className="font-body font-semibold text-sm text-on-surface"
                >
                  Create Password (min. 8 characters)
                </label>
                <div className="relative flex items-center">
                  <Lock
                    className="w-5 h-5 absolute left-3.5 text-on-surface-variant"
                    aria-hidden="true"
                  />
                  <input
                    id="setup-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Choose a strong password"
                    className="w-full min-h-[48px] pl-11 pr-12 rounded-xl bg-surface-container-lowest border border-outline-variant text-base text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 inline-flex items-center justify-center w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container-low cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[52px] px-6 rounded-full bg-primary text-on-primary shadow-sm hover:opacity-95 disabled:opacity-60 font-headline font-bold text-base cursor-pointer"
              >
                <span>{loading ? 'Creating Account...' : 'Create Administrator & Continue'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="flex flex-col gap-4" noValidate>
              <label className="flex flex-col gap-1.5">
                <span className="font-body font-semibold text-sm text-on-surface">
                  Email address
                </span>
                <div className="relative flex items-center">
                  <Mail
                    className="w-5 h-5 absolute left-3.5 text-on-surface-variant"
                    aria-hidden="true"
                  />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@ppdk.usm.my"
                    inputMode="email"
                    className="w-full min-h-[48px] pl-11 pr-4 rounded-xl bg-surface-container-lowest border border-outline-variant text-base text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
                  />
                </div>
              </label>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="staff-password"
                  className="font-body font-semibold text-sm text-on-surface"
                >
                  Password
                </label>
                <div className="relative flex items-center">
                  <Lock
                    className="w-5 h-5 absolute left-3.5 text-on-surface-variant"
                    aria-hidden="true"
                  />
                  <input
                    id="staff-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    className="w-full min-h-[48px] pl-11 pr-12 rounded-xl bg-surface-container-lowest border border-outline-variant text-base text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 inline-flex items-center justify-center w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container-low cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-outline text-primary focus:ring-primary"
                  />
                  <span className="font-body text-sm text-on-surface-variant">Remember me</span>
                </label>
                <button
                  type="button"
                  onClick={() => setForgotOpen(true)}
                  className="font-body font-semibold text-sm text-primary hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center min-h-[52px] px-6 rounded-full bg-primary text-on-primary shadow-sm hover:opacity-95 disabled:opacity-60 font-headline font-bold text-base cursor-pointer"
              >
                <span>{loading ? 'Signing in...' : 'Login'}</span>
              </button>
            </form>
          )}

          <p className="text-center font-body text-sm text-on-surface-variant">
            New teacher at PPDK USM?{' '}
            <button
              type="button"
              onClick={onGoSignUp}
              className="font-headline font-bold text-sm text-primary hover:underline cursor-pointer"
            >
              Teacher Sign Up
            </button>
          </p>
        </div>
      </main>

      {forgotOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/35"
          role="dialog"
          aria-modal="true"
          aria-labelledby="forgot-title"
        >
          <div className="rounded-3xl bg-surface-container-lowest border border-outline-variant p-6 shadow-xl max-w-sm w-full text-on-surface">
            <header className="flex items-center justify-between mb-3">
              <h2 id="forgot-title" className="font-headline font-bold text-xl text-on-surface">
                Reset Password
              </h2>
              <button
                type="button"
                onClick={() => {
                  setForgotOpen(false);
                  setForgotDone('');
                  setForgotError('');
                }}
                aria-label="Close dialog"
                className="w-9 h-9 rounded-full hover:bg-surface-container-low inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </header>

            {forgotDone ? (
              <div className="flex flex-col gap-4">
                <p className="font-body text-sm text-on-surface-variant">{forgotDone}</p>
                <footer className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setForgotOpen(false);
                      setForgotDone('');
                    }}
                    className="min-h-[44px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer"
                  >
                    Done
                  </button>
                </footer>
              </div>
            ) : (
              <form onSubmit={handleForgotSubmit} className="flex flex-col gap-4">
                <p className="font-body text-sm text-on-surface-variant">
                  Press <strong>Send Message</strong> and we will notify the admin for you. They will send your new password to your personal email.
                </p>
                {forgotError ? (
                  <p role="alert" className="p-3 rounded-xl bg-error-container text-on-error-container text-xs">
                    {forgotError}
                  </p>
                ) : null}
                <label className="flex flex-col gap-1">
                  <span className="font-body font-semibold text-xs text-on-surface">
                    Your Account Email
                  </span>
                  <input
                    type="email"
                    required
                    value={forgotEmail || email}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="e.g. ali@ppdk.usm.my"
                    className="min-h-[44px] px-4 rounded-xl border border-outline-variant text-sm"
                  />
                </label>
                <footer className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setForgotOpen(false);
                      setForgotError('');
                    }}
                    className="min-h-[44px] px-5 rounded-full bg-surface-container-low text-on-surface font-headline font-bold text-sm cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={forgotSending}
                    className="min-h-[44px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer disabled:opacity-60"
                  >
                    {forgotSending ? 'Sending...' : 'Send Message'}
                  </button>
                </footer>
              </form>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
