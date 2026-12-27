/* eslint-disable @typescript-eslint/no-explicit-any */

'use client';

import {
  Blend,
  Cat,
  Clover,
  Container,
  Film,
  Globe,
  Home,
  Moon,
  Star,
  Tv,
  TvMinimalPlay,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

import { getAuthInfoFromBrowserCookie } from '@/lib/auth';
import {
  isSpecialSourceEnabledOnDevice,
  SPECIAL_SOURCE_PATH,
} from '@/lib/special-source.client';

import { useWatchRoomContextSafe } from './WatchRoomProvider';

interface MobileBottomNavProps {
  /**
   * 主动指定当前激活的路径。当未提供时，自动使用 usePathname() 获取的路径。
   */
  activePath?: string;
}

const BASE_NAV_ITEMS = [
  { icon: Home, label: '首页', href: '/' },
  { icon: Film, label: '电影', href: '/douban?type=movie' },
  { icon: Tv, label: '剧集', href: '/douban?type=tv' },
  { icon: Cat, label: '动漫', href: '/douban?type=anime' },
  { icon: Clover, label: '综艺', href: '/douban?type=show' },
];

const MobileBottomNav = ({ activePath }: MobileBottomNavProps) => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const watchRoomContext = useWatchRoomContextSafe();
  const listRef = useRef<HTMLUListElement>(null);
  const hasScrolledInitiallyRef = useRef(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const getCurrentFullPath = () => {
    const queryString = searchParams.toString();
    return queryString ? `${pathname}?${queryString}` : pathname;
  };
  const currentActive = activePath ?? getCurrentFullPath();

  const [navItems, setNavItems] = useState(BASE_NAV_ITEMS);

  useEffect(() => {
    const runtimeConfig = (window as any).RUNTIME_CONFIG;

    const items = [
      ...BASE_NAV_ITEMS,
      ...(runtimeConfig?.LIVE_ENABLED
        ? [
            {
              icon: TvMinimalPlay,
              label: '电视直播',
              href: '/live',
            },
          ]
        : []),
    ];

    if (runtimeConfig?.WEB_LIVE_ENABLED) {
      items.push({
        icon: Globe,
        label: '网络直播',
        href: '/web-live',
      });
    }

    if (runtimeConfig?.PRIVATE_LIBRARY_ENABLED) {
      items.push({
        icon: Container,
        label: '私人影库',
        href: '/private-library',
      });
    }

    if (runtimeConfig?.ADVANCED_RECOMMENDATION_ENABLED) {
      items.push({
        icon: Blend,
        label: '高级推荐',
        href: '/advanced-recommendation',
      });
    }

    if (watchRoomContext?.isEnabled) {
      items.push({
        icon: Users,
        label: '观影室',
        href: '/watch-room',
      });
    }

    if (runtimeConfig?.CUSTOM_CATEGORIES?.length > 0) {
      items.push({
        icon: Star,
        label: '自定义',
        href: '/douban?type=custom',
      });
    }

    if (getAuthInfoFromBrowserCookie()?.role === 'owner') {
      items.push({
        icon: Moon,
        label: '月之暗面',
        href: isSpecialSourceEnabledOnDevice() ? SPECIAL_SOURCE_PATH : '/sp',
      });
    }
    setNavItems(items);
  }, [watchRoomContext?.isEnabled, pathname]);

  const updateScrollHints = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const { scrollLeft, scrollWidth, clientWidth } = list;
    setCanScrollLeft(scrollLeft > 4);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollHints();
    const list = listRef.current;
    if (!list) return;

    list.addEventListener('scroll', updateScrollHints, { passive: true });
    window.addEventListener('resize', updateScrollHints);
    return () => {
      list.removeEventListener('scroll', updateScrollHints);
      window.removeEventListener('resize', updateScrollHints);
    };
  }, [navItems.length, updateScrollHints]);

  // 路由切换或首次渲染后，确保当前激活 tab 滚入可视区（解决第 6+ 项藏在右侧看不到的问题）
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const activeEl = list.querySelector<HTMLElement>('[aria-current="page"]');
    if (!activeEl) return;

    const behavior: ScrollBehavior = hasScrolledInitiallyRef.current
      ? 'smooth'
      : 'auto';
    activeEl.scrollIntoView({
      behavior,
      inline: 'center',
      block: 'nearest',
    });
    hasScrolledInitiallyRef.current = true;
    const rafId = window.requestAnimationFrame(updateScrollHints);
    return () => window.cancelAnimationFrame(rafId);
  }, [currentActive, navItems.length, updateScrollHints]);

  if (pathname === '/watch-room/screen') return null;

  const isActive = (href: string) => {
    if (href === SPECIAL_SOURCE_PATH) return pathname === SPECIAL_SOURCE_PATH;
    const typeMatch = href.match(/type=([^&]+)/)?.[1];

    const decodedActive = decodeURIComponent(currentActive);
    const decodedItemHref = decodeURIComponent(href);

    return (
      decodedActive === decodedItemHref ||
      (decodedActive.startsWith('/douban') &&
        Boolean(typeMatch) &&
        decodedActive.includes(`type=${typeMatch}`))
    );
  };

  // 超出 5 项时使用 18.2vw 让第 6 项自然露出一截，提示用户底部栏可横向滑动；<=5 项均分占满
  const hasOverflowItems = navItems.length > 5;

  return (
    <nav
      aria-label='移动导航'
      className='library-mobile-nav md:hidden fixed left-0 right-0 z-40 overflow-hidden'
      style={{
        bottom: 0,
        paddingBottom: 'env(safe-area-inset-bottom)',
        minHeight: 'calc(3.5rem + env(safe-area-inset-bottom))',
      }}
    >
      <div className='relative'>
        <ul
          ref={listRef}
          className='flex items-center overflow-x-auto scrollbar-hide'
        >
          {navItems.map((item) => {
            const active = isActive(item.href);
            return (
              <li
                key={item.href}
                className={hasOverflowItems ? 'flex-shrink-0' : 'flex-1 min-w-0'}
                style={
                  hasOverflowItems
                    ? { width: '18.2vw', minWidth: '68px' }
                    : undefined
                }
              >
                <Link
                  href={item.href}
                  prefetch={false}
                  aria-current={active ? 'page' : undefined}
                  className='relative flex h-14 w-full flex-col items-center justify-center gap-1 px-1 text-[11px] leading-none whitespace-nowrap active:opacity-75 transition-opacity'
                >
                  <item.icon size={20} strokeWidth={active ? 2.2 : 1.75} />
                  <span className='truncate max-w-full'>{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>

        {/* 左右边缘渐隐提示，清晰表明底部导航支持横滑 */}
        {canScrollLeft && (
          <div
            aria-hidden='true'
            className='pointer-events-none absolute inset-y-0 left-0 w-6'
            style={{
              background:
                'linear-gradient(to right, var(--app-surface) 20%, transparent)',
            }}
          />
        )}
        {canScrollRight && (
          <div
            aria-hidden='true'
            className='pointer-events-none absolute inset-y-0 right-0 w-7'
            style={{
              background:
                'linear-gradient(to left, var(--app-surface) 25%, transparent)',
            }}
          />
        )}
      </div>
    </nav>
  );
};

export default MobileBottomNav;
