'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

interface VirtualScrollableRowProps {
  children: React.ReactNode[];
  maxVisible?: number; // 初始最大可见数量
  className?: string; // 额外的 CSS 类名
}

const DEFAULT_ITEM_STRIDE = 208;

export default function VirtualScrollableRow({
  children,
  maxVisible = 30,
  className = '',
}: VirtualScrollableRowProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const itemStrideRef = useRef<number>(DEFAULT_ITEM_STRIDE);
  const [itemStride, setItemStride] = useState<number>(DEFAULT_ITEM_STRIDE);
  const [showLeftScroll, setShowLeftScroll] = useState(false);
  const [showRightScroll, setShowRightScroll] = useState(false);
  const [visibleRange, setVisibleRange] = useState({
    start: 0,
    end: Math.min(children.length, maxVisible),
  });

  // 测量首个真实子项宽度 + gap，避免手机端卡片变窄时虚拟占位错位
  const measureItemStride = useCallback(() => {
    const container = containerRef.current;
    if (!container) return itemStrideRef.current;

    const firstRealItem = container.querySelector<HTMLElement>(
      ':scope > :not([data-virtual-spacer])'
    );
    if (!firstRealItem) return itemStrideRef.current;

    const rect = firstRealItem.getBoundingClientRect();
    if (rect.width <= 0) return itemStrideRef.current;

    const computed = window.getComputedStyle(container);
    const gap = parseFloat(computed.columnGap || computed.gap || '8') || 8;
    const measured = Math.round(rect.width + gap);

    if (measured > 0 && Math.abs(measured - itemStrideRef.current) >= 1) {
      itemStrideRef.current = measured;
      setItemStride(measured);
    }

    return itemStrideRef.current;
  }, []);

  const checkScroll = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const stride = measureItemStride();
    const { scrollLeft, scrollWidth, clientWidth } = container;
    const canScrollLeft = scrollLeft > 1;
    const canScrollRight = scrollLeft + clientWidth < scrollWidth - 1;

    setShowLeftScroll(canScrollLeft);
    setShowRightScroll(canScrollRight);

    // 列表较短时不启用虚拟裁剪，保证滚动绝对顺滑无占位误差
    if (children.length <= maxVisible) {
      setVisibleRange((prev) =>
        prev.start === 0 && prev.end === children.length
          ? prev
          : { start: 0, end: children.length }
      );
      return;
    }

    const scrolledItems = Math.floor(scrollLeft / stride);
    const visibleItems = Math.max(1, Math.ceil(clientWidth / stride));
    const bufferSize = 5;
    const newStart = Math.max(0, scrolledItems - bufferSize);
    const newEnd = Math.min(
      children.length,
      scrolledItems + visibleItems + bufferSize
    );

    setVisibleRange((prev) =>
      prev.start === newStart && prev.end === newEnd
        ? prev
        : { start: newStart, end: newEnd }
    );
  }, [children.length, maxVisible, measureItemStride]);

  useEffect(() => {
    checkScroll();
    const container = containerRef.current;
    if (!container) return;

    container.addEventListener('scroll', checkScroll, { passive: true });
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            checkScroll();
          })
        : null;
    resizeObserver?.observe(container);
    window.addEventListener('resize', checkScroll);

    return () => {
      container.removeEventListener('scroll', checkScroll);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', checkScroll);
    };
  }, [checkScroll]);

  const scrollByStep = (direction: -1 | 1) => {
    const container = containerRef.current;
    if (!container) return;
    const step = Math.max(360, Math.round(container.clientWidth * 0.75));
    container.scrollBy({
      left: direction * step,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
    });
  };

  const visibleChildren = children.slice(visibleRange.start, visibleRange.end);

  return (
    <div className='library-row relative' onMouseEnter={checkScroll}>
      <div
        ref={containerRef}
        className={`library-scroll-track flex gap-3 sm:gap-4 overflow-x-auto scrollbar-hide pt-2.5 pb-2 -mt-2.5 ${className}`}
      >
        {visibleRange.start > 0 && (
          <div
            data-virtual-spacer='left'
            aria-hidden='true'
            style={{
              minWidth: `${visibleRange.start * itemStride}px`,
              flexShrink: 0,
            }}
          />
        )}

        {visibleChildren}

        {visibleRange.end < children.length && (
          <div
            data-virtual-spacer='right'
            aria-hidden='true'
            style={{
              minWidth: `${(children.length - visibleRange.end) * itemStride}px`,
              flexShrink: 0,
            }}
          />
        )}
      </div>

      {showLeftScroll && (
        <button
          type='button'
          onClick={() => scrollByStep(-1)}
          className='row-step -left-3'
          aria-label='向左滚动'
        >
          <ChevronLeft size={21} />
        </button>
      )}

      {showRightScroll && (
        <button
          type='button'
          onClick={() => scrollByStep(1)}
          className='row-step -right-3'
          aria-label='向右滚动'
        >
          <ChevronRight size={21} />
        </button>
      )}
    </div>
  );
}
