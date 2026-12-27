'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import NProgress from 'nprogress';
import { useEffect, useRef } from 'react';

import {
  isModalBackPopState,
  notifyModalBackNavigationStarted,
  syncModalBackHistoryState,
} from '@/lib/modal-back-stack';

// 创建全局钩子来拦截 router
let globalRouterRef: any = null;

export default function TopProgressBar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const isNavigatingRef = useRef(false);
  const previousPathnameRef = useRef(pathname);
  const previousLocationPathnameRef = useRef('');
  const previousLocationSearchRef = useRef('');

  useEffect(() => {
    // 先初始化弹窗返回栈，确保其 popstate 监听器早于 TopProgressBar 注册
    syncModalBackHistoryState();
    previousLocationPathnameRef.current = window.location.pathname;
    previousLocationSearchRef.current = window.location.search;

    // 配置 NProgress
    NProgress.configure({
      showSpinner: false,
      trickleSpeed: 200,
      minimum: 0.08,
      easing: 'ease',
      speed: 200,
    });

    // 保存原始的 router 方法
    globalRouterRef = router;
    const originalPush = router.push;
    const originalReplace = router.replace;
    const originalBack = router.back;
    const originalForward = router.forward;

    // 拦截 router.push
    router.push = function (...args: Parameters<typeof originalPush>) {
      notifyModalBackNavigationStarted();
      const targetUrl = args[0] as string;
      const targetPathname = new URL(targetUrl, window.location.href).pathname;
      const currentPathname = window.location.pathname;

      // /play 和 /live 页面：参数变化也显示进度条
      // 其他页面：仅路径变化时显示进度条
      if (currentPathname === '/play' || currentPathname === '/live' || targetPathname !== previousPathnameRef.current) {
        isNavigatingRef.current = true;
        NProgress.start();
      }
      return originalPush.apply(this, args);
    };

    // 拦截 router.replace
    router.replace = function (...args: Parameters<typeof originalReplace>) {
      notifyModalBackNavigationStarted();
      const targetUrl = args[0] as string;
      const targetPathname = new URL(targetUrl, window.location.href).pathname;
      const currentPathname = window.location.pathname;

      // /play 和 /live 页面：参数变化也显示进度条
      // 其他页面：仅路径变化时显示进度条
      if (currentPathname === '/play' || currentPathname === '/live' || targetPathname !== previousPathnameRef.current) {
        isNavigatingRef.current = true;
        NProgress.start();
      }
      return originalReplace.apply(this, args);
    };

    // 拦截 router.back
    router.back = function () {
      notifyModalBackNavigationStarted();
      isNavigatingRef.current = true;
      NProgress.start();
      return originalBack.apply(this);
    };

    // 拦截 router.forward
    router.forward = function () {
      notifyModalBackNavigationStarted();
      isNavigatingRef.current = true;
      NProgress.start();
      return originalForward.apply(this);
    };

    // 监听所有链接点击事件
    const handleAnchorClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      const anchor = target.closest('a');

      if (anchor && anchor.href) {
        const currentUrl = window.location.href;
        const targetUrl = anchor.href;

        if (targetUrl !== currentUrl && !anchor.target && !anchor.download) {
          const currentOrigin = window.location.origin;
          try {
            const targetOrigin = new URL(targetUrl, currentOrigin).origin;
            const targetPathname = new URL(targetUrl, currentOrigin).pathname;
            if (currentOrigin === targetOrigin && targetPathname !== previousPathnameRef.current) {
              isNavigatingRef.current = true;
              NProgress.start();
            }
          } catch (e) {
            // URL 解析失败，忽略
          }
        }
      }
    };

    // 监听浏览器前进后退按钮
    const handlePopState = (event: PopStateEvent) => {
      if (isModalBackPopState(event)) {
        return;
      }
      const nextPathname = window.location.pathname;
      const nextSearch = window.location.search;
      const pathnameChanged =
        nextPathname !== previousLocationPathnameRef.current;
      const searchChanged =
        nextSearch !== previousLocationSearchRef.current;
      // 同页历史记录变更（例如弹窗哨兵前进/回退、hash 变化、同页查询态切换）不会触发路由刷新，
      // 若启动进度条会导致其一直停留在顶部无法结束。
      // 与 router.push/replace 保持一致：仅路径变化，或 /play、/live 参数变化时显示进度条。
      if (
        !pathnameChanged &&
        !(
          searchChanged &&
          (nextPathname === '/play' || nextPathname === '/live')
        )
      ) {
        return;
      }
      isNavigatingRef.current = true;
      NProgress.start();
    };

    document.addEventListener('click', handleAnchorClick, true);
    window.addEventListener('popstate', handlePopState);

    return () => {
      // 恢复原始方法
      if (globalRouterRef) {
        globalRouterRef.push = originalPush;
        globalRouterRef.replace = originalReplace;
        globalRouterRef.back = originalBack;
        globalRouterRef.forward = originalForward;
      }

      document.removeEventListener('click', handleAnchorClick, true);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [router]);

  useEffect(() => {
    syncModalBackHistoryState();
    // 仅在页面路径变化时结束进度条，参数变化不触发
    if (isNavigatingRef.current) {
      NProgress.done();
      isNavigatingRef.current = false;
    }
    previousPathnameRef.current = pathname;
    previousLocationPathnameRef.current = window.location.pathname;
    previousLocationSearchRef.current = window.location.search;
  }, [pathname, searchParams]);

  return null;
}
