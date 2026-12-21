'use client';

import { createPortal } from 'react-dom';

type Props = {
  target: HTMLElement | null;
  loading: boolean;
  error?: 'timeout' | 'failed';
  retry: () => void;
  dismiss: () => void;
};

export default function DanmakuStatus({ target, loading, error, retry, dismiss }: Props) {
  if (!loading && !error) return null;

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
          <span>{error === 'timeout' ? '弹幕加载超时' : '弹幕加载失败'}</span>
          <button type='button' className='pointer-events-auto py-1 text-green-400' onClick={retry}>
            重试弹幕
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
