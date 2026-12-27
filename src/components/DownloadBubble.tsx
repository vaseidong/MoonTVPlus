'use client';

import React, { useEffect, useRef, useState } from 'react';

import { useDownload } from '@/contexts/DownloadContext';

const BUBBLE_SIZE = 56;
const EDGE_PADDING = 16;

function getBottomSafeOffset(): number {
  if (typeof window === 'undefined') return 80;
  // 手机端避开底部导航栏（56px）+ 全面屏安全区（约 34px）+ 呼吸间距
  return window.innerWidth < 768 ? 156 : 80;
}

function clampPosition(x: number, y: number) {
  const maxX = Math.max(EDGE_PADDING, window.innerWidth - BUBBLE_SIZE - EDGE_PADDING);
  const minY = window.innerWidth < 768 ? 64 : EDGE_PADDING;
  const maxY = Math.max(
    minY,
    window.innerHeight - (window.innerWidth < 768 ? 136 : BUBBLE_SIZE + EDGE_PADDING)
  );

  return {
    x: Math.max(EDGE_PADDING, Math.min(x, maxX)),
    y: Math.max(minY, Math.min(y, maxY)),
  };
}

export function DownloadBubble() {
  const { tasks, downloadingCount, setShowDownloadPanel } = useDownload();

  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const hasUserMovedRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const didDragMoveRef = useRef(false);

  // 初始化位置（右下角，手机端避开底部导航栏），resize 时仅修正越界或未手动拖动过的位置
  useEffect(() => {
    const syncPosition = () => {
      if (!hasUserMovedRef.current) {
        setPosition(
          clampPosition(
            window.innerWidth - BUBBLE_SIZE - EDGE_PADDING,
            window.innerHeight - getBottomSafeOffset()
          )
        );
      } else {
        setPosition((prev) => clampPosition(prev.x, prev.y));
      }
    };

    syncPosition();
    window.addEventListener('resize', syncPosition);
    return () => window.removeEventListener('resize', syncPosition);
  }, []);

  // 处理拖动
  useEffect(() => {
    const updatePositionFromPoint = (clientX: number, clientY: number) => {
      const movedDistance = Math.hypot(
        clientX - dragStartRef.current.x,
        clientY - dragStartRef.current.y
      );
      if (movedDistance > 6) {
        didDragMoveRef.current = true;
        hasUserMovedRef.current = true;
      }

      setPosition(
        clampPosition(clientX - dragOffset.x, clientY - dragOffset.y)
      );
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      updatePositionFromPoint(e.clientX, e.clientY);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!isDragging || e.touches.length === 0) return;
      e.preventDefault();
      const touch = e.touches[0];
      updatePositionFromPoint(touch.clientX, touch.clientY);
    };

    const handleEnd = () => {
      setIsDragging(false);
    };

    if (isDragging) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleEnd);
      document.addEventListener('touchmove', handleTouchMove, {
        passive: false,
      });
      document.addEventListener('touchend', handleEnd);
      document.addEventListener('touchcancel', handleEnd);
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleEnd);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleEnd);
      document.removeEventListener('touchcancel', handleEnd);
    };
  }, [isDragging, dragOffset]);

  const handleMouseDown = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    didDragMoveRef.current = false;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    setIsDragging(true);
    const rect = e.currentTarget.getBoundingClientRect();
    setDragOffset({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLButtonElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    didDragMoveRef.current = false;
    dragStartRef.current = { x: touch.clientX, y: touch.clientY };
    setIsDragging(true);
    const rect = e.currentTarget.getBoundingClientRect();
    setDragOffset({
      x: touch.clientX - rect.left,
      y: touch.clientY - rect.top,
    });
  };

  if (tasks.length === 0) {
    return null;
  }

  return (
    <div
      style={{
        position: 'fixed',
        left: `${position.x}px`,
        top: `${position.y}px`,
        zIndex: 9998,
      }}
    >
      <button
        type='button'
        onMouseDown={handleMouseDown}
        onTouchStart={handleTouchStart}
        onClick={() => {
          if (didDragMoveRef.current) {
            didDragMoveRef.current = false;
            return;
          }
          setShowDownloadPanel(true);
        }}
        style={{
          cursor: isDragging ? 'grabbing' : 'grab',
          touchAction: 'none',
        }}
        aria-label={
          downloadingCount > 0
            ? `${downloadingCount} 个任务下载中，查看下载面板`
            : '查看下载任务'
        }
        className='relative group bg-gradient-to-r from-blue-500 to-purple-600 hover:from-blue-600 hover:to-purple-700 text-white rounded-full p-3.5 sm:p-4 shadow-lg hover:shadow-xl transition-transform duration-200 active:scale-95 md:hover:scale-110'
      >
        {/* 下载图标 */}
        <svg
          className='w-6 h-6'
          fill='none'
          stroke='currentColor'
          viewBox='0 0 24 24'
        >
          <path
            strokeLinecap='round'
            strokeLinejoin='round'
            strokeWidth='2'
            d='M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4'
          />
        </svg>

        {/* 下载中数量徽章 */}
        {downloadingCount > 0 && (
          <div className='absolute -top-1 -right-1 bg-red-500 text-white text-xs font-bold rounded-full w-6 h-6 flex items-center justify-center animate-pulse'>
            {downloadingCount}
          </div>
        )}

        {/* 悬停提示（仅桌面端） */}
        <div className='absolute bottom-full right-0 mb-2 hidden md:group-hover:block pointer-events-none'>
          <div className='bg-gray-900 text-white text-sm rounded-lg py-2 px-3 whitespace-nowrap'>
            {downloadingCount > 0
              ? `${downloadingCount} 个任务下载中`
              : '查看下载任务'}
            <div className='absolute top-full right-4 w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-gray-900'></div>
          </div>
        </div>
      </button>
    </div>
  );
}
