'use client';

import { useLayoutEffect, useRef } from 'react';

import { cn } from '@/lib/cn';

import { useSite } from './SiteProvider';

export function MoonMark({ className }: { className?: string } = {}) {
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src='/icons/brand-mark.png?v=2'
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
  const textRef = useRef<HTMLSpanElement>(null);

  // 不同平台的中文字体（如 Android 的 MiSans / Noto Sans CJK 与 Windows 的
  // 微软雅黑）字形墨迹中心相对行盒中心偏移不同，固定写死 padding 只能适配
  // 单一字体。这里用 canvas 量出当前字体的墨迹偏移，再让文字反向平移，
  // 使图标与文字在视觉上真正垂直居中。
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const ctx = document.createElement('canvas').getContext?.('2d');
    if (!ctx) return;

    const updateOpticalOffset = () => {
      const style = getComputedStyle(el);
      ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const metrics = ctx.measureText(siteName);
      const fontAscent = metrics.fontBoundingBoxAscent;
      const fontDescent = metrics.fontBoundingBoxDescent;
      const inkAscent = metrics.actualBoundingBoxAscent;
      const inkDescent = metrics.actualBoundingBoxDescent;
      if (
        !Number.isFinite(fontAscent) ||
        !Number.isFinite(fontDescent) ||
        !Number.isFinite(inkAscent) ||
        !Number.isFinite(inkDescent) ||
        inkAscent + inkDescent <= 0
      ) {
        el.style.removeProperty('--brand-text-offset');
        return;
      }
      // 墨迹中心相对行盒中心的偏移（正数向下），平移等量反向值即可居中。
      const offset = (fontAscent - fontDescent - (inkAscent - inkDescent)) / 2;
      const maxShift = (parseFloat(style.fontSize) || 0) * 0.15;
      const shift = Math.max(-maxShift, Math.min(maxShift, -offset));
      el.style.setProperty('--brand-text-offset', `${shift.toFixed(2)}px`);
    };

    updateOpticalOffset();
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateOpticalOffset)
        : null;
    observer?.observe(el);
    window.addEventListener('resize', updateOpticalOffset);
    let cancelled = false;
    document.fonts?.ready
      ?.then(() => {
        if (!cancelled) updateOpticalOffset();
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      observer?.disconnect();
      window.removeEventListener('resize', updateOpticalOffset);
    };
  }, [siteName]);

  return (
    <span className='library-brand' title={siteName}>
      <MoonMark />
      <span ref={textRef} className='truncate'>
        {siteName}
      </span>
    </span>
  );
}
