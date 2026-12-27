'use client';

import { useEffect, useRef } from 'react';

import { registerModalBack } from '@/lib/modal-back-stack';

export interface UseModalBackHandlerOptions {
  /** 是否启用返回拦截（例如提交加载中不可关闭时传 false），默认 true */
  enabled?: boolean;
}

/**
 * 在弹窗/抽屉打开时向浏览器历史栈推入哨兵条目；
 * 用户触发滑动返回或浏览器后退时优先关闭最顶层弹窗而非离开当前页面。
 */
export function useModalBackHandler(
  isOpen: boolean,
  onClose: () => void,
  options?: UseModalBackHandlerOptions
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const active = Boolean(isOpen) && (options?.enabled ?? true);

  useEffect(() => {
    if (!active) return;
    return registerModalBack(() => {
      onCloseRef.current();
    });
  }, [active]);
}
