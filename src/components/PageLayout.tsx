'use client';

import { Search } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { SPECIAL_SOURCE_PATH } from '@/lib/special-source.client';

import { BackButton } from './BackButton';
import MobileBottomNav from './MobileBottomNav';
import MobileHeader from './MobileHeader';
import Sidebar from './Sidebar';
import { ThemeToggle } from './ThemeToggle';
import { UpdateNotification } from './UpdateNotification';
import { UserMenu } from './UserMenu';
import { VersionCheckProvider } from './VersionCheckProvider';

interface PageLayoutProps {
  children: React.ReactNode;
  activePath?: string;
  headerAction?: React.ReactNode;
  hideNavigation?: boolean; // 控制是否隐藏顶部和底部导航栏
}

const PageLayout = ({
  children,
  activePath = '/',
  headerAction,
  hideNavigation: hidden = false,
}: PageLayoutProps) => {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const hideNavigation = hidden || pathname === '/watch-room/screen';
  const special =
    pathname === SPECIAL_SOURCE_PATH ||
    pathname.startsWith(`${SPECIAL_SOURCE_PATH}/`) ||
    params.get('special') === '1';
  const searchHref = special ? SPECIAL_SOURCE_PATH : '/search';
  const searching =
    pathname === '/search' ||
    pathname === SPECIAL_SOURCE_PATH ||
    pathname === '/source-search';
  const showBack = ['/play', '/live', '/web-live'].includes(activePath);
  const [backgroundImage, setBackgroundImage] = useState('');
  const [isDesktop, setIsDesktop] = useState<boolean | null>(null);
  const shouldShowSharedBackground = !hideNavigation && activePath !== '/play';

  useEffect(() => {
    const mql = window.matchMedia('(min-width: 768px)');
    const syncViewport = () => setIsDesktop(mql.matches);
    syncViewport();
    mql.addEventListener?.('change', syncViewport);
    return () => mql.removeEventListener?.('change', syncViewport);
  }, []);

  useEffect(() => {
    router.prefetch('/search');
    router.prefetch('/play');
  }, [router]);

  useEffect(() => {
    if (typeof window === 'undefined' || !shouldShowSharedBackground) {
      setBackgroundImage('');
      return;
    }

    const homeBg = (
      window as Window & {
        RUNTIME_CONFIG?: {
          HOME_BACKGROUND_IMAGE?: string;
        };
      }
    ).RUNTIME_CONFIG?.HOME_BACKGROUND_IMAGE;
    if (!homeBg) {
      setBackgroundImage('');
      return;
    }

    const urls = homeBg
      .split('\n')
      .map((url: string) => url.trim())
      .filter((url: string) => url !== '');

    if (urls.length === 0) {
      setBackgroundImage('');
      return;
    }

    const randomIndex = Math.floor(Math.random() * urls.length);
    setBackgroundImage(urls[randomIndex]);
  }, [shouldShowSharedBackground]);

  return (
    <VersionCheckProvider>
      <div
        className={
          hideNavigation
            ? 'relative w-full'
            : 'library-layout relative min-h-screen'
        }
      >
        {shouldShowSharedBackground && backgroundImage && (
          <>
            <div
              className='absolute inset-0 pointer-events-none bg-cover bg-center bg-no-repeat opacity-45'
              style={{ backgroundImage: `url(${backgroundImage})` }}
            />
            <div className='absolute inset-0 pointer-events-none bg-white/50 dark:bg-gray-950/50' />
          </>
        )}

        {/* 移动端头部：仅移动端视口挂载真实 UserMenu / ThemeToggle */}
        {!hideNavigation && (
          <MobileHeader
            showBackButton={showBack}
            searchHref={searching ? undefined : searchHref}
            headerAction={headerAction}
            renderActions={isDesktop === false}
          />
        )}

        {/* 主要布局容器 */}
        <div className='relative flex w-full'>
          {/* 侧边栏 - 桌面端挂载，首帧前保留等宽占位防抖动 */}
          {!hideNavigation && (
            <div className='hidden md:block'>
              {isDesktop === true ? (
                <Sidebar activePath={activePath} />
              ) : (
                <div className='library-rail' aria-hidden='true' />
              )}
            </div>
          )}

          {/* 主内容区域 */}
          <div className='relative min-w-0 flex-1'>
            {!hideNavigation && (
              <header className='library-toolbar hidden md:flex'>
                {showBack && <BackButton />}
                {!searching && (
                  <form
                    role='search'
                    className='library-quick-search'
                    onSubmit={(event) => {
                      event.preventDefault();
                      const query = String(
                        new FormData(event.currentTarget).get('q') || ''
                      ).trim();
                      router.push(
                        query
                          ? `${searchHref}?q=${encodeURIComponent(query)}&type=video`
                          : searchHref
                      );
                    }}
                  >
                    <Search size={18} aria-hidden='true' />
                    <input
                      name='q'
                      type='search'
                      aria-label='搜索影视'
                      placeholder='搜索电影、剧集、动漫…'
                    />
                    <button type='submit'>搜索</button>
                  </form>
                )}
                <div className='ml-auto flex items-center gap-1'>
                  {headerAction}
                  {isDesktop === true ? (
                    <>
                      <ThemeToggle />
                      <UserMenu />
                      <UpdateNotification />
                    </>
                  ) : (
                    <>
                      <div className='app-icon-button p-3' aria-hidden='true' />
                      <div className='app-icon-button p-3' aria-hidden='true' />
                    </>
                  )}
                </div>
              </header>
            )}

            {/* 主内容 */}
            <main className={hideNavigation ? undefined : 'library-main'}>
              {children}
            </main>
          </div>
        </div>

        {/* 移动端底部导航：桌面端不挂载监听 */}
        {!hideNavigation && isDesktop !== true && (
          <div className='md:hidden'>
            <MobileBottomNav activePath={activePath} />
          </div>
        )}
      </div>
    </VersionCheckProvider>
  );
};

export default PageLayout;
