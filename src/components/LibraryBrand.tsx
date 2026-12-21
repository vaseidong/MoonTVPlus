'use client';

import { useSite } from './SiteProvider';

export function MoonMark() {
  return (
    <svg aria-hidden='true' viewBox='0 0 36 36' className='h-8 w-8 shrink-0 text-accent' fill='currentColor'>
      <path d='M26 3.8A16 16 0 1 0 33.6 22 13.6 13.6 0 0 1 26 3.8Z' />
      <path d='M20 10.3c0-.9.8-1.3 1.6-.8l9.1 5.3a1 1 0 0 1 0 1.8l-9.1 5.3c-.8.4-1.6 0-1.6-.9Z' />
    </svg>
  );
}

export default function LibraryBrand() {
  const { siteName } = useSite();
  return (
    <span className='library-brand' title={siteName}>
      <MoonMark />
      <span className='truncate'>{siteName}</span>
    </span>
  );
}
