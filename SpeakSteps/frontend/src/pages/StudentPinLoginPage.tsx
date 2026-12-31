import { useEffect, useState } from 'react';
import { ArrowLeft, Delete, Frown, X } from 'lucide-react';
import { useTapFeedback } from '../accessibility/useTapFeedback.ts';
import { AvatarImage } from '../components/AvatarImage.tsx';
import { ApiHttpError, apiFetch } from '../lib/api.ts';
import {
  forgetLoginIfPinChanged,
  isServerUnavailable,
  rememberStudentLogin,
  signInOffline,
} from '../lib/offlineLogin.ts';
import type { AuthSession, StudentDirectoryEntry, StudentProfile } from '../types.ts';

interface StudentPinLoginPageProps {
  student: StudentDirectoryEntry;
  onBack: () => void;
  onAuthenticated: (session: AuthSession) => void;
}

export function StudentPinLoginPage({
  student,
  onBack,
  onAuthenticated,
}: StudentPinLoginPageProps) {
  useTapFeedback();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotSending, setForgotSending] = useState(false);
  const [forgotDone, setForgotDone] = useState('');
  const [forgotError, setForgotError] = useState('');

  const handleForgotPin = async () => {
    setForgotSending(true);
    setForgotError('');
    setForgotDone('');
    try {
      const res = await apiFetch<{ message: string }>('/api/student/forgot-pin', {
        method: 'POST',
        body: JSON.stringify({ studentRecordId: student.id }),
      });
      setForgotDone(
        res.message ||
          'Message sent to your teacher and admin! They will send your new PIN number to your personal email.',
      );
    } catch (err) {
      setForgotError(err instanceof Error ? err.message : 'Unable to send message right now.');
    } finally {
      setForgotSending(false);
    }
  };

  const pressDigit = (d: string) => {
    setError('');
    setPin((prev) => (prev.length < 4 ? prev + d : prev));
  };

  const backspacePin = () => {
    setError('');
    setPin((prev) => prev.slice(0, -1));
  };

  const clearPin = () => {
    setError('');
    setPin('');
  };

  const submitPin = async () => {
    if (pin.length !== 4) {
      setError('Please enter your 4-digit PIN to continue.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ token: string; student: StudentProfile }>(
        '/api/auth/student-login',
        {
          method: 'POST',
          body: JSON.stringify({
            studentRecordId: student.id,
            pin,
          }),
        },
      );
      // In the background: a device that cannot save it can still be used online.
      void rememberStudentLogin(student, res.student, pin).catch(() => {});
      onAuthenticated({
        token: res.token,
        role: 'Student',
        userId: res.student.id,
        name: res.student.name,
        studentProfile: res.student,
      });
    } catch (err) {
      if (isServerUnavailable(err)) {
        const offline = await signInOffline(student.id, pin).catch(() => null);
        if (offline?.ok) {
          onAuthenticated(offline.session);
          return;
        }
        setError(
          offline?.ok === false
            ? offline.error
            : 'No internet right now, and this device cannot sign in offline.',
        );
      } else {
        if (err instanceof ApiHttpError && err.status === 401) {
          void forgetLoginIfPinChanged(student.id, pin).catch(() => {});
        }
        setError(
          err instanceof Error ? err.message : 'Unable to verify your PIN. Please try again.',
        );
      }
      setPin('');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        pressDigit(e.key);
      } else if (e.key === 'Backspace') {
        backspacePin();
      } else if (e.key === 'Enter' && pin.length === 4) {
        void submitPin();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <header className="bg-surface-container-lowest border-b border-outline-variant px-4 md:px-8 py-4 flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 min-h-[48px] px-5 rounded-full bg-surface-container-low text-on-surface hover:bg-primary-container hover:text-on-primary-container font-headline font-bold text-base cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          <span>Back to Profiles</span>
        </button>
        <span className="font-headline font-bold text-xl text-on-surface">SpeakSteps</span>
      </header>

      <main className="flex-1 flex items-center justify-center py-8 px-4">
        <div className="w-full max-w-md bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-8 shadow-md flex flex-col items-center gap-6">
          {/* Selected Student */}
          <div className="flex flex-col items-center gap-2 text-center">
            <AvatarImage
              avatar={student.avatar}
              alt={student.name}
              sizeClass="w-24 h-24"
              borderClass="border-4 border-primary-container shadow-sm"
            />
            <p className="font-headline font-bold text-xl text-on-surface-variant">
              {student.name} · <span className="font-mono text-base">{student.studentId}</span>
            </p>
            <h1 className="font-headline font-bold text-3xl text-on-surface">
              {student.pinSet ? 'Enter Your PIN' : 'Create Your 4-Digit PIN'}
            </h1>
            {!student.pinSet ? (
              <p className="font-body text-sm text-on-surface-variant">
                First time signing in! Pick any 4 numbers to lock your profile.
              </p>
            ) : null}
          </div>

          {/* 4-Digit PIN Boxes */}
          <div className="flex items-center justify-center gap-4" aria-label="4-digit PIN entry">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className={`w-14 h-14 rounded-2xl border-2 flex items-center justify-center font-headline font-bold text-2xl text-primary transition-colors ${
                  idx < pin.length
                    ? 'border-primary bg-primary-container/35'
                    : idx === pin.length
                      ? 'border-primary bg-surface-container-low'
                      : 'border-outline-variant bg-surface-container-low'
                }`}
              >
                {idx < pin.length ? '●' : ''}
              </div>
            ))}
          </div>

          {/* Friendly Error Message */}
          {error ? (
            <div
              role="alert"
              className="w-full p-4 rounded-2xl bg-error-container text-on-error-container flex items-center gap-3"
            >
              <Frown className="w-5 h-5 shrink-0" aria-hidden="true" />
              <p className="font-body text-sm">{error}</p>
            </div>
          ) : null}

          {/* Large Numeric Keypad */}
          <div className="w-full grid grid-cols-3 gap-3">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => pressDigit(digit)}
                className="min-h-[64px] rounded-2xl bg-surface-container-low hover:bg-primary-container text-on-surface font-headline font-bold text-2xl shadow-sm transition-colors cursor-pointer"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={clearPin}
              className="min-h-[64px] rounded-2xl bg-secondary-container text-on-secondary-container font-headline font-bold text-base shadow-sm hover:opacity-90 cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => pressDigit('0')}
              className="min-h-[64px] rounded-2xl bg-surface-container-low hover:bg-primary-container text-on-surface font-headline font-bold text-2xl shadow-sm transition-colors cursor-pointer"
            >
              0
            </button>
            <button
              type="button"
              onClick={backspacePin}
              aria-label="Backspace"
              className="min-h-[64px] rounded-2xl bg-tertiary-container text-on-tertiary-container font-headline font-bold text-base shadow-sm inline-flex items-center justify-center hover:opacity-90 cursor-pointer"
            >
              <Delete className="w-6 h-6" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={submitPin}
            className="w-full min-h-[60px] rounded-full bg-primary text-on-primary shadow-md font-headline font-bold text-xl hover:opacity-95 disabled:opacity-60 cursor-pointer"
          >
            {loading ? 'Opening...' : 'Enter'}
          </button>

          {student.pinSet ? (
            <button
              type="button"
              onClick={() => {
                setForgotDone('');
                setForgotError('');
                setForgotOpen(true);
              }}
              className="font-headline font-bold text-sm text-primary hover:underline cursor-pointer"
            >
              Forgot your PIN?
            </button>
          ) : null}
        </div>
      </main>

      {forgotOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/35"
          role="dialog"
          aria-modal="true"
          aria-labelledby="forgot-pin-title"
        >
          <div className="rounded-3xl bg-surface-container-lowest border border-outline-variant p-6 shadow-xl max-w-sm w-full text-on-surface flex flex-col gap-4">
            <header className="flex items-center justify-between">
              <h2 id="forgot-pin-title" className="font-headline font-bold text-xl text-on-surface">
                Forgot Your PIN?
              </h2>
              <button
                type="button"
                onClick={() => setForgotOpen(false)}
                aria-label="Close dialog"
                className="w-9 h-9 rounded-full hover:bg-surface-container-low inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </header>

            {forgotDone ? (
              <>
                <p className="font-body text-sm text-on-surface-variant">{forgotDone}</p>
                <footer className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setForgotOpen(false)}
                    className="min-h-[44px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer"
                  >
                    Done
                  </button>
                </footer>
              </>
            ) : (
              <>
                <p className="font-body text-sm text-on-surface-variant">
                  Press <strong>Send Message</strong> to notify your teacher and the admin. They will reset your PIN and send the new PIN number to your personal email.
                </p>
                {forgotError ? (
                  <p role="alert" className="p-3 rounded-xl bg-error-container text-on-error-container text-xs">
                    {forgotError}
                  </p>
                ) : null}
                <footer className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setForgotOpen(false)}
                    className="min-h-[44px] px-5 rounded-full bg-surface-container-low text-on-surface font-headline font-bold text-sm cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={forgotSending}
                    onClick={() => void handleForgotPin()}
                    className="min-h-[44px] px-6 rounded-full bg-primary text-on-primary font-headline font-bold text-sm cursor-pointer disabled:opacity-60"
                  >
                    {forgotSending ? 'Sending...' : 'Send Message'}
                  </button>
                </footer>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
