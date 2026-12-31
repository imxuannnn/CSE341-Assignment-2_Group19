import { ArrowLeft, ArrowRight, LogIn, ShieldCheck, Smile } from 'lucide-react';
import { useTapFeedback } from '../accessibility/useTapFeedback.ts';
import { BrandMark } from '../components/BrandMark.tsx';

interface AccessSelectionPageProps {
  onBackHome: () => void;
  onSelectStaff: () => void;
  onSelectStudent: () => void;
}

export function AccessSelectionPage({
  onBackHome,
  onSelectStaff,
  onSelectStudent,
}: AccessSelectionPageProps) {
  useTapFeedback();
  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <header className="bg-surface-container-lowest border-b border-outline-variant">
        <div className="max-w-6xl mx-auto px-4 md:px-8 py-4 flex items-center justify-between gap-4">
          <BrandMark onClick={onBackHome} />
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full bg-surface-container-low text-on-surface hover:bg-primary-container hover:text-on-primary-container transition-colors font-headline font-bold text-sm whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Home</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center py-12 px-4 md:px-8">
        <div className="max-w-5xl w-full flex flex-col items-center gap-8">
          <div className="text-center max-w-xl flex flex-col gap-2">
            <h1 className="font-headline font-extrabold text-3xl md:text-[42px] md:leading-[50px] text-on-surface text-balance">
              How would you like to access SpeakSteps?
            </h1>
            <p className="font-body text-lg text-on-surface-variant">
              Choose your portal below to continue.
            </p>
          </div>

          <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-8 items-stretch">
            {/* Staff Login Card */}
            <article className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-8 shadow-sm flex flex-col justify-between gap-6">
              <div className="flex flex-col gap-4">
                <div className="rounded-2xl overflow-hidden bg-primary-container p-2">
                  <img
                    src="/src/assets/images/staff_login_illustration_1797090800115.jpg"
                    alt="Teacher holding a tablet in a sunlit PPDK USM classroom"
                    referrerPolicy="no-referrer"
                    className="w-full h-56 object-cover rounded-xl"
                  />
                </div>
                <div className="inline-flex items-center gap-2 text-primary font-headline font-bold text-sm">
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>Administrators &amp; Teachers</span>
                </div>
                <h2 className="font-headline font-bold text-2xl text-on-surface">
                  Staff Login
                </h2>
                <p className="font-body text-base text-on-surface-variant">
                  Sign in with your assigned email and password. Your role and dashboard access are determined automatically by your verified account.
                </p>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onSelectStaff}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[56px] px-6 rounded-full bg-primary text-on-primary shadow-sm hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary font-headline font-bold text-base cursor-pointer"
                >
                  <span>Staff Login</span>
                  <LogIn className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            </article>

            {/* Student Access Card */}
            <article className="bg-surface-container-lowest border-2 border-outline-variant rounded-3xl p-8 shadow-sm flex flex-col justify-between gap-6">
              <div className="flex flex-col gap-4">
                <div className="rounded-2xl overflow-hidden bg-tertiary-container p-2">
                  <img
                    src="/src/assets/images/student_access_illustration_1797090799828.jpg"
                    alt="Smiling student wearing headphones practising English speaking"
                    referrerPolicy="no-referrer"
                    className="w-full h-56 object-cover rounded-xl"
                  />
                </div>
                <div className="inline-flex items-center gap-2 text-secondary font-headline font-bold text-sm">
                  <Smile className="w-4 h-4" aria-hidden="true" />
                  <span>For Students</span>
                </div>
                <h2 className="font-headline font-bold text-2xl text-on-surface">
                  Student Access
                </h2>
                <p className="font-body text-base text-on-surface-variant">
                  Choose your profile and enter your 4-digit PIN to start practising English pronunciation.
                </p>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onSelectStudent}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[56px] px-6 rounded-full bg-secondary text-on-secondary shadow-sm hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary font-headline font-bold text-base cursor-pointer"
                >
                  <span>Student Access</span>
                  <ArrowRight className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            </article>
          </div>
        </div>
      </main>
    </div>
  );
}
