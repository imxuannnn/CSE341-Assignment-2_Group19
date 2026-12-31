import {
  ArrowRight,
  AudioLines,
  Ear,
  Gamepad2,
  HeartHandshake,
  Mic,
  Sparkles,
  Star,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import { useTapFeedback } from '../accessibility/useTapFeedback.ts';
import { BrandMark } from '../components/BrandMark.tsx';

interface LandingPageProps {
  onGetStarted: () => void;
}

export function LandingPage({ onGetStarted }: LandingPageProps) {
  useTapFeedback();
  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      {/* Top Navigation (3-zone contract) */}
      <header className="sticky top-0 z-30 bg-surface-container-lowest border-b border-outline-variant">
        <div className="max-w-7xl mx-auto px-4 md:px-8 py-4 flex items-center justify-between gap-8">
          <BrandMark onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} />

          <nav className="hidden md:flex items-center gap-6" aria-label="Main navigation">
            <a
              href="#home"
              className="font-body font-bold text-base text-primary hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Home
            </a>
            <a
              href="#about"
              className="font-body font-semibold text-base text-on-surface-variant hover:text-primary hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              About Us
            </a>
            <a
              href="#features"
              className="font-body font-semibold text-base text-on-surface-variant hover:text-primary hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <a
              href="#contact"
              className="font-body font-semibold text-base text-on-surface-variant hover:text-primary hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Contact
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onGetStarted}
              className="inline-flex items-center justify-center min-h-[48px] px-6 py-2 rounded-full bg-primary text-on-primary font-headline font-bold text-base shadow-sm hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              Get Started
            </button>
          </div>
        </div>
      </header>

      <main id="home" className="flex-1">
        {/* Hero Section */}
        <section className="bg-surface-container-low py-12 md:py-16">
          <div className="max-w-7xl mx-auto px-4 md:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-6 flex flex-col gap-6">
              <div className="inline-flex items-center gap-2 text-secondary font-headline font-bold text-sm">
                <HeartHandshake className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>PPDK USM Inclusive Learning</span>
              </div>

              <h1 className="font-headline font-extrabold text-[34px] leading-[42px] md:text-[44px] md:leading-[52px] tracking-tight text-on-surface text-balance">
                Helping Every Child Find Their Voice
              </h1>

              <p className="font-body text-lg leading-7 text-on-surface-variant max-w-prose">
                SpeakSteps is a calm, encouraging English pronunciation platform designed for children with special needs at PPDK USM. Kids practise at their own pace while teachers and administrators support every step.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <button
                  type="button"
                  onClick={onGetStarted}
                  className="inline-flex items-center justify-center gap-2 min-h-[54px] px-8 py-3 rounded-full bg-primary text-on-primary shadow-md hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary font-headline font-bold text-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Get Started</span>
                  <ArrowRight className="w-5 h-5" aria-hidden="true" />
                </button>
                <a
                  href="#how-it-works"
                  className="inline-flex items-center justify-center min-h-[54px] px-6 py-3 rounded-full bg-primary-container text-on-primary-container hover:bg-surface-container-high transition-colors font-headline font-bold text-base whitespace-nowrap shrink-0"
                >
                  See How It Works
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="bg-surface-container-lowest p-4 rounded-3xl border border-outline-variant shadow-md">
                <img
                  src="/src/assets/images/hero_children_speaking_1797090799557.jpg"
                  alt="Children learning and speaking English together in an inclusive PPDK USM classroom"
                  referrerPolicy="no-referrer"
                  className="w-full h-auto rounded-2xl object-cover aspect-[4/3]"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Three-Step Learning Process */}
        <section id="how-it-works" className="py-12 md:py-16 bg-surface">
          <div className="max-w-7xl mx-auto px-4 md:px-8">
            <div className="text-center max-w-2xl mx-auto mb-10 flex flex-col gap-3">
              <h2 className="font-headline font-bold text-2xl md:text-3xl text-on-surface text-balance">
                Three Gentle Steps to Confident Speech
              </h2>
              <p className="font-body text-base text-on-surface-variant">
                Every activity follows a predictable, low-stress rhythm so children always know what comes next.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
              <article className="bg-primary-container rounded-3xl p-6 border border-outline-variant flex flex-col gap-4 h-full">
                <div className="w-14 h-14 rounded-full bg-surface-container-lowest text-primary flex items-center justify-center shadow-sm">
                  <Ear className="w-7 h-7" aria-hidden="true" />
                </div>
                <h3 className="font-headline font-bold text-2xl text-on-primary-container">
                  1. Listen
                </h3>
                <p className="font-body text-base text-on-primary-container">
                  Hear clear, friendly reference audio at a comfortable pace with simple visual cues.
                </p>
              </article>

              <article className="bg-secondary-container rounded-3xl p-6 border border-outline-variant flex flex-col gap-4 h-full">
                <div className="w-14 h-14 rounded-full bg-surface-container-lowest text-secondary flex items-center justify-center shadow-sm">
                  <Mic className="w-7 h-7" aria-hidden="true" />
                </div>
                <h3 className="font-headline font-bold text-2xl text-on-secondary-container">
                  2. Practise
                </h3>
                <p className="font-body text-base text-on-secondary-container">
                  Tap the large microphone button to say the word aloud with gentle articulation guidance.
                </p>
              </article>

              <article className="bg-tertiary-container rounded-3xl p-6 border border-outline-variant flex flex-col gap-4 h-full">
                <div className="w-14 h-14 rounded-full bg-surface-container-lowest text-tertiary flex items-center justify-center shadow-sm">
                  <Star className="w-7 h-7" aria-hidden="true" />
                </div>
                <h3 className="font-headline font-bold text-2xl text-on-tertiary-container">
                  3. Improve
                </h3>
                <p className="font-body text-base text-on-tertiary-container">
                  Receive encouraging AI pronunciation feedback, earn stars, and celebrate every milestone.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* Features Section */}
        <section id="features" className="py-12 md:py-16 bg-surface-container-low">
          <div className="max-w-7xl mx-auto px-4 md:px-8">
            <div className="max-w-2xl mb-10 flex flex-col gap-3">
              <h2 className="font-headline font-bold text-2xl md:text-3xl text-on-surface text-balance">
                Designed for Accessibility and Growth
              </h2>
              <p className="font-body text-base text-on-surface-variant">
                Built in collaboration with PPDK USM educators to support sensory-friendly learning and structured progress tracking.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
              <article className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col gap-4 h-full">
                <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary-container text-on-primary-container">
                  <Gamepad2 className="w-6 h-6" aria-hidden="true" />
                </span>
                <h3 className="font-headline font-bold text-xl text-on-surface">
                  Interactive Pronunciation Activities
                </h3>
                <p className="font-body text-base text-on-surface-variant">
                  Large, distraction-free word and sound exercises tailored for young learners.
                </p>
              </article>

              <article className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col gap-4 h-full">
                <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-tertiary-container text-on-tertiary-container">
                  <Volume2 className="w-6 h-6" aria-hidden="true" />
                </span>
                <h3 className="font-headline font-bold text-xl text-on-surface">
                  Reference Audio
                </h3>
                <p className="font-body text-base text-on-surface-variant">
                  Adjustable, crystal-clear spoken examples that students can replay anytime.
                </p>
              </article>

              <article className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col gap-4 h-full">
                <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-secondary-container text-on-secondary-container">
                  <AudioLines className="w-6 h-6" aria-hidden="true" />
                </span>
                <h3 className="font-headline font-bold text-xl text-on-surface">
                  Articulation Guidance
                </h3>
                <p className="font-body text-base text-on-surface-variant">
                  Simple step-by-step mouth and sound tips to build clear speech habits.
                </p>
              </article>

              <article className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col gap-4 h-full">
                <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary-container text-on-primary-container">
                  <Sparkles className="w-6 h-6" aria-hidden="true" />
                </span>
                <h3 className="font-headline font-bold text-xl text-on-surface">
                  AI Pronunciation Feedback
                </h3>
                <p className="font-body text-base text-on-surface-variant">
                  Gentle, immediate feedback that praises effort and highlights helpful next tries.
                </p>
              </article>

              <article className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-6 shadow-sm flex flex-col gap-4 h-full">
                <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-tertiary-container text-on-tertiary-container">
                  <TrendingUp className="w-6 h-6" aria-hidden="true" />
                </span>
                <h3 className="font-headline font-bold text-xl text-on-surface">
                  Learning Progress Tracking
                </h3>
                <p className="font-body text-base text-on-surface-variant">
                  Teachers can monitor milestones, customise accessibility settings, and support each child.
                </p>
              </article>

              <article
                id="about"
                className="bg-primary text-on-primary rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-6 h-full"
              >
                <div className="flex flex-col gap-2">
                  <h3 className="font-headline font-bold text-xl text-on-primary">
                    Ready to Begin?
                  </h3>
                  <p className="font-body text-base text-on-primary/90">
                    Choose Staff Login or Student Access to enter SpeakSteps.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onGetStarted}
                  className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-full bg-surface-container-lowest text-primary font-headline font-bold text-base self-start hover:opacity-95 cursor-pointer"
                >
                  <span>Get Started</span>
                  <ArrowRight className="w-5 h-5" aria-hidden="true" />
                </button>
              </article>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer
        id="contact"
        className="bg-surface-container-lowest border-t border-outline-variant py-8"
      >
        <div className="max-w-7xl mx-auto px-4 md:px-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <span className="font-headline font-bold text-lg text-on-surface">
              SpeakSteps — PPDK USM
            </span>
            <p className="font-body text-sm text-on-surface-variant">
              Pusat Pemulihan Dalam Komuniti (PPDK), Universiti Sains Malaysia · support@speaksteps.usm.my · +60 4-653 3888
            </p>
          </div>
          <p className="font-body text-sm text-on-surface-variant">
            © 2026 SpeakSteps PPDK USM. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}
