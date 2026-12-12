import type { AvatarKey } from '../types.ts';

export const AVATAR_META: Record<
  AvatarKey,
  { label: string; bgClass: string }
> = {
  amina: {
    label: 'Violet',
    bgClass: 'bg-primary-container text-on-primary-container',
  },
  daniel: {
    label: 'Sky',
    bgClass: 'bg-tertiary-container text-on-tertiary-container',
  },
  mei: {
    label: 'Rose',
    bgClass: 'bg-secondary-container text-on-secondary-container',
  },
  farhan: {
    label: 'Mint',
    bgClass: 'bg-success-container text-on-success-container',
  },
};

interface AvatarImageProps {
  avatar: AvatarKey;
  alt: string;
  sizeClass?: string;
  borderClass?: string;
}

function getInitialTextSize(sizeClass: string): string {
  if (sizeClass.includes('w-20') || sizeClass.includes('w-16')) return 'text-2xl';
  if (sizeClass.includes('w-14')) return 'text-xl';
  if (sizeClass.includes('w-12')) return 'text-lg';
  if (sizeClass.includes('w-10')) return 'text-base';
  return 'text-sm';
}

export function AvatarImage({
  avatar,
  alt,
  sizeClass = 'w-14 h-14',
  borderClass = 'border-2 border-primary-container',
}: AvatarImageProps) {
  const meta = AVATAR_META[avatar] || AVATAR_META.amina;
  const firstLetter = (alt.trim().charAt(0) || 'S').toUpperCase();
  const textSizeClass = getInitialTextSize(sizeClass);

  return (
    <div
      className={`${sizeClass} ${borderClass} ${meta.bgClass} rounded-full flex items-center justify-center font-headline font-extrabold ${textSizeClass} select-none shrink-0`}
      aria-label={alt}
    >
      {firstLetter}
    </div>
  );
}
