import { AudioWaveform } from 'lucide-react';

interface BrandMarkProps {
  onClick?: () => void;
  subtitle?: string;
}

export function BrandMark({ onClick, subtitle }: BrandMarkProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-primary rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
    >
      <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-primary-container text-primary shrink-0">
        <AudioWaveform className="w-5 h-5" aria-hidden="true" />
      </span>
      <span className="flex flex-col leading-tight">
        <span className="font-headline font-bold text-xl tracking-tight text-on-surface whitespace-nowrap">
          SpeakSteps
        </span>
        {subtitle ? (
          <span className="font-body text-xs text-on-surface-variant whitespace-nowrap">
            {subtitle}
          </span>
        ) : null}
      </span>
    </button>
  );
}
