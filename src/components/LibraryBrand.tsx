'use client';

import { cn } from '@/lib/cn';

import { useSite } from './SiteProvider';

export function MoonMark({ className }: { className?: string } = {}) {
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src='/icons/brand-mark.png'
      alt=''
      aria-hidden='true'
      width={32}
      height={32}
      decoding='async'
      className={cn('h-8 w-8 max-w-none shrink-0 object-contain', className)}
    />
  );
}

export const BrandMark = MoonMark;

export default function LibraryBrand() {
  const { siteName } = useSite();
  return (
    <span className='library-brand' title={siteName}>
      <MoonMark />
      <span className='truncate'>{siteName}</span>
    </span>
  );
}
