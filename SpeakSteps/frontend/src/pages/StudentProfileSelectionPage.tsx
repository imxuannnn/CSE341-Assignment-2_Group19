import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, CloudOff, Smile, User } from 'lucide-react';
import { useTapFeedback } from '../accessibility/useTapFeedback.ts';
import { AvatarImage } from '../components/AvatarImage.tsx';
import { BrandMark } from '../components/BrandMark.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  findOfflineStudent,
  isServerUnavailable,
  listOfflineStudents,
} from '../lib/offlineLogin.ts';
import type { StudentDirectoryEntry } from '../types.ts';

interface StudentProfileSelectionPageProps {
  onBack: () => void;
  onBackHome: () => void;
  onSelectStudent: (student: StudentDirectoryEntry) => void;
}

export function StudentProfileSelectionPage({
  onBack,
  onBackHome,
  onSelectStudent,
}: StudentProfileSelectionPageProps) {
  useTapFeedback();
  const [query, setQuery] = useState('');
  const [directory, setDirectory] = useState<StudentDirectoryEntry[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    apiFetch<{ students: StudentDirectoryEntry[] }>('/api/auth/student-directory')
      .then((res) => setDirectory(res.students))
      .catch((err) => {
        if (isServerUnavailable(err)) {
          setOffline(true);
          setDirectory(listOfflineStudents());
          return;
        }
        setDirectory([]);
        if (err instanceof Error && err.message) {
          setError(err.message);
        }
      });
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!query.trim()) {
      setError('Please type your account name or Student ID to continue.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ student: StudentDirectoryEntry }>(
        '/api/auth/student-lookup',
        {
          method: 'POST',
          body: JSON.stringify({ query: query.trim() }),
        },
      );
      onSelectStudent(res.student);
    } catch (err) {
      if (isServerUnavailable(err)) {
        const saved = findOfflineStudent(query);
        if (saved) {
          onSelectStudent(saved);
        } else {
          setError(
            'No internet right now, and this profile is not saved on this device. Sign in once with internet first.',
          );
        }
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : 'We could not find that profile. Ask your teacher for help.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <header className="bg-surface-container-lowest border-b border-outline-variant px-4 md:px-8 py-4 flex items-center justify-between gap-4">
        <BrandMark onClick={onBackHome} />
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 min-h-[48px] px-5 rounded-full bg-surface-container-low text-on-surface hover:bg-primary-container hover:text-on-primary-container font-headline font-bold text-base cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          <span>Back</span>
        </button>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center py-10 px-4 gap-8">
        <div className="w-full max-w-lg bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-8 shadow-md flex flex-col items-center gap-6">
          <span className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-secondary-container text-secondary">
            <Smile className="w-8 h-8" aria-hidden="true" />
          </span>

          <div className="text-center flex flex-col gap-1.5">
            <h1 className="font-headline font-bold text-3xl text-on-surface text-balance">
              Welcome Back! Enter Your Name
            </h1>
            <p className="font-body text-lg text-on-surface-variant">
              Type your account name or Student ID to continue.
            </p>
          </div>

          {offline ? (
            <div
              role="status"
              className="w-full p-4 rounded-2xl bg-warning-container text-on-warning-container flex items-center gap-3"
            >
              <CloudOff className="w-5 h-5 shrink-0" aria-hidden="true" />
              <p className="font-body text-base">
                {directory.length > 0
                  ? 'No internet right now. Students who have signed in on this device before can still open their saved lessons.'
                  : 'No internet right now. Sign in once with internet on this device, then you can sign in offline.'}
              </p>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="w-full p-4 rounded-2xl bg-error-container text-on-error-container flex items-center gap-3"
            >
              <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
              <p className="font-body text-base">{error}</p>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="w-full flex flex-col gap-5" noValidate>
            <label className="flex flex-col gap-2 w-full">
              <span className="font-headline font-bold text-base text-on-surface">
                Account Name or Student ID
              </span>
              <div className="relative flex items-center">
                <User
                  className="w-5 h-5 absolute left-4 text-on-surface-variant"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. Amina or STU-104"
                  className="w-full min-h-[56px] pl-12 pr-4 rounded-2xl bg-surface-container-low border-2 border-outline-variant text-lg text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-container"
                />
              </div>
              <span className="font-body text-sm text-on-surface-variant">
                Ask your teacher if you are not sure of your account name.
              </span>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[56px] px-8 rounded-full bg-primary text-on-primary shadow-md hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary font-headline font-bold text-xl cursor-pointer"
            >
              <span>{loading ? 'Checking...' : 'Continue'}</span>
              <ArrowRight className="w-6 h-6" aria-hidden="true" />
            </button>
          </form>
        </div>

        {directory.length > 0 ? (
          <section className="w-full max-w-3xl flex flex-col gap-3 items-center">
            <p className="font-headline font-bold text-sm text-on-surface-variant">
              Or tap your profile to sign in
            </p>
            <div className="w-full grid grid-cols-2 sm:grid-cols-4 gap-4">
              {directory.map((stu) => (
                <button
                  key={stu.id}
                  type="button"
                  onClick={() => onSelectStudent(stu)}
                  className="bg-surface-container-lowest border-2 border-outline-variant hover:border-primary rounded-3xl p-4 shadow-sm flex flex-col items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <AvatarImage avatar={stu.avatar} alt={stu.name} sizeClass="w-16 h-16" />
                  <div className="text-center">
                    <p className="font-headline font-bold text-base text-on-surface">
                      {stu.name}
                    </p>
                    <p className="font-mono text-xs text-on-surface-variant">{stu.studentId}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}
