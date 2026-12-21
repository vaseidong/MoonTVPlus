'use client';

import { type ReactNode, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

// 普通模式保留整页弹窗；全屏时让列表随播放器一起旋转、滚动。
export function DanmakuSourceOverlay({ target, children }: {
  target: HTMLElement | null;
  children: ReactNode;
}) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!target) return;
    const wrap = target.parentElement?.parentElement;
    const sync = () => setHost(
      target.matches('.art-fullscreen-web, .art-fullscreen') ||
      target.closest('.ios-pwa-immersive') || document.fullscreenElement === target
        ? target : null
    );
    sync();
    const observer = new MutationObserver(sync);
    const options = { attributes: true, attributeFilter: ['class'] };
    observer.observe(target, options);
    if (wrap) observer.observe(wrap, options);
    document.addEventListener('fullscreenchange', sync);
    return () => {
      observer.disconnect();
      document.removeEventListener('fullscreenchange', sync);
    };
  }, [target]);
  const inside = host !== null && host === target;
  const dialog = (
    <div
      role='dialog' aria-modal='true' aria-label='选择弹幕源'
      className={`${inside ? 'absolute' : 'fixed'} inset-0 z-[1000] flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm`}
      style={{ lineHeight: 'normal', whiteSpace: 'normal' }}
      onClick={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  );
  return inside ? createPortal(dialog, host) : dialog;
}

type Props = {
  target: HTMLElement | null;
  loading: boolean;
  error?: 'timeout' | 'failed';
  retry: () => void;
  dismiss: () => void;
  hiddenCount?: number;
  reveal?: () => void;
};

export default function DanmakuStatus({ target, loading, error, retry, dismiss, hiddenCount, reveal }: Props) {
  useEffect(() => {
    if (!hiddenCount) return;
    const timer = window.setTimeout(dismiss, 8000);
    return () => window.clearTimeout(timer);
  }, [hiddenCount, dismiss]);
  if (!loading && !error && !hiddenCount) return null;

  const status = (
    <div
      role='status'
      className='pointer-events-none absolute right-0 top-0 z-[600] m-3 flex items-center gap-2 rounded-lg bg-black/80 px-3 py-1.5 text-sm text-white backdrop-blur-sm'
    >
      {loading ? (
        <>
          <div className='h-4 w-4 animate-spin rounded-full border-2 border-green-500 border-t-transparent' />
          <span>加载弹幕中...</span>
        </>
      ) : (
        <>
          <span>{hiddenCount ? `已加载 ${hiddenCount} 条，已隐藏` : error === 'timeout' ? '弹幕加载超时' : '弹幕加载失败'}</span>
          <button type='button' className='pointer-events-auto whitespace-nowrap py-1 text-green-400' onClick={hiddenCount ? reveal : retry}>
            {hiddenCount ? '显示弹幕' : '重试弹幕'}
          </button>
          <button type='button' className='pointer-events-auto px-1 py-1' aria-label='关闭弹幕提示' onClick={dismiss}>
            ✕
          </button>
        </>
      )}
    </div>
  );
  // 网页全屏会把 $player 搬到 body，浏览器全屏也只显示它的子树。
  // 实例尚未建立时仍在页面原位置显示提示。
  return target ? createPortal(status, target) : status;
}
