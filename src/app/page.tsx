/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/exhaustive-deps, no-console */

'use client';

import {
  BookMarked,
  BookOpen,
  Bot,
  ChevronRight,
  ClipboardPaste,
  Link as LinkIcon,
  ListVideo,
  Music,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  BangumiCalendarData,
  GetBangumiCalendarData,
} from '@/lib/bangumi.client';
import { getDoubanCategories } from '@/lib/douban.client';
import { getTMDBImageUrl, TMDBItem } from '@/lib/tmdb.client';
import { DoubanItem } from '@/lib/types';
import { base58Encode, processImageUrl } from '@/lib/utils';

import AIChatPanel from '@/components/AIChatPanel';
import BannerCarousel from '@/components/BannerCarousel';
import ContinueWatching from '@/components/ContinueWatching';
import { FavoritesPanel } from '@/components/FavoritesPanel';
import FireworksCanvas from '@/components/FireworksCanvas';
import HttpWarningDialog from '@/components/HttpWarningDialog';
import PageLayout from '@/components/PageLayout';
import ScrollableRow from '@/components/ScrollableRow';
import { useSite } from '@/components/SiteProvider';
import Toast, { ToastProps } from '@/components/Toast';
import VideoCard from '@/components/VideoCard';
import { useModalBackHandler } from '@/hooks/useModalBackHandler';

type HomeModuleId =
  | 'hotMovies'
  | 'hotDuanju'
  | 'bangumiCalendar'
  | 'hotTvShows'
  | 'hotVarietyShows'
  | 'upcomingContent';

// 首页模块配置接口
interface HomeModule {
  id: HomeModuleId;
  name: string;
  enabled: boolean;
  order: number;
}

const DEFAULT_HOME_MODULES: HomeModule[] = [
  { id: 'hotMovies', name: '热门电影', enabled: true, order: 0 },
  { id: 'hotDuanju', name: '热播短剧', enabled: true, order: 1 },
  { id: 'bangumiCalendar', name: '新番放送', enabled: true, order: 2 },
  { id: 'hotTvShows', name: '热门剧集', enabled: true, order: 3 },
  { id: 'hotVarietyShows', name: '热门综艺', enabled: true, order: 4 },
  { id: 'upcomingContent', name: '即将上映', enabled: true, order: 5 },
];

const CACHE_DURATION = 60 * 60 * 1000; // 有数据缓存 1 小时
const EMPTY_CACHE_DURATION = 10 * 60 * 1000; // 空数据/未配置源缓存 10 分钟，防止反复无效请求

const MODULE_CACHE_KEYS: Record<HomeModuleId, string> = {
  hotMovies: 'homepage_movies',
  hotTvShows: 'homepage_tvshows',
  hotVarietyShows: 'homepage_variety',
  bangumiCalendar: 'homepage_bangumi',
  hotDuanju: 'homepage_duanju',
  upcomingContent: 'homepage_upcoming',
};

function readSavedHomeModules(): HomeModule[] {
  if (typeof window === 'undefined') return DEFAULT_HOME_MODULES;

  const savedHomeModules = localStorage.getItem('homeModules');
  if (!savedHomeModules) return DEFAULT_HOME_MODULES;

  try {
    const parsed = JSON.parse(savedHomeModules);
    if (!Array.isArray(parsed)) return DEFAULT_HOME_MODULES;
    const validIds = new Set<string>(DEFAULT_HOME_MODULES.map((m) => m.id));
    const filtered = parsed.filter((m) => m && validIds.has(m.id));
    if (filtered.length === 0) return DEFAULT_HOME_MODULES;
    return filtered;
  } catch (error) {
    console.error('解析首页模块配置失败:', error);
    return DEFAULT_HOME_MODULES;
  }
}

function readModuleCache<T>(key: string): {
  data: T[];
  expired: boolean;
  isEmpty: boolean;
} | null {
  if (typeof window === 'undefined') return null;

  try {
    const cached = localStorage.getItem(key);
    if (!cached) return null;
    const { data, timestamp, ttl } = JSON.parse(cached);
    if (!Array.isArray(data) || typeof timestamp !== 'number') return null;
    const effectiveTtl =
      typeof ttl === 'number'
        ? ttl
        : data.length > 0
        ? CACHE_DURATION
        : EMPTY_CACHE_DURATION;
    return {
      data,
      expired: Date.now() - timestamp > effectiveTtl,
      isEmpty: data.length === 0,
    };
  } catch {
    return null;
  }
}

function writeModuleCache<T>(key: string, data: T[], ttl?: number) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      key,
      JSON.stringify({
        data,
        timestamp: Date.now(),
        ttl: ttl ?? (data.length > 0 ? CACHE_DURATION : EMPTY_CACHE_DURATION),
      })
    );
  } catch {
    // Ignore localStorage errors
  }
}

function PosterRowSkeleton() {
  return (
    <>
      {Array.from({ length: 8 }).map((_, index) => (
        <div key={index} className='library-poster-slot'>
          <div className='aspect-[2/3] bg-gray-200 dark:bg-gray-700 rounded-lg animate-pulse mb-2' />
          <div className='h-4 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-3/4' />
        </div>
      ))}
    </>
  );
}

function HomeClient() {
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [hotMovies, setHotMovies] = useState<DoubanItem[]>([]);
  const [hotTvShows, setHotTvShows] = useState<DoubanItem[]>([]);
  const [hotVarietyShows, setHotVarietyShows] = useState<DoubanItem[]>([]);
  const [hotDuanju, setHotDuanju] = useState<any[]>([]);
  const [upcomingContent, setUpcomingContent] = useState<TMDBItem[]>([]);
  const [bangumiCalendarData, setBangumiCalendarData] = useState<
    BangumiCalendarData[]
  >([]);
  const [moduleLoading, setModuleLoading] = useState<
    Record<HomeModuleId, boolean>
  >({
    hotMovies: true,
    hotDuanju: false,
    bangumiCalendar: true,
    hotTvShows: true,
    hotVarietyShows: true,
    upcomingContent: false,
  });
  const [moduleFailed, setModuleFailed] = useState<
    Partial<Record<HomeModuleId, boolean>>
  >({});

  const { announcement, announcementDisplayMode } = useSite();
  const [homeModules, setHomeModules] =
    useState<HomeModule[]>(DEFAULT_HOME_MODULES);
  const [homeBannerEnabled, setHomeBannerEnabled] = useState(true);
  const [homeContinueWatchingEnabled, setHomeContinueWatchingEnabled] =
    useState(true);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const [showAnnouncement, setShowAnnouncement] = useState(false);
  const [showHttpWarning, setShowHttpWarning] = useState(true);
  const [showAIChat, setShowAIChat] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiDefaultMessageNoVideo, setAiDefaultMessageNoVideo] = useState(
    '你好！我是MoonTVPlus的AI影视助手。想看什么电影或剧集？需要推荐吗？'
  );
  const [sourceSearchEnabled, setSourceSearchEnabled] = useState(true);
  const [musicEnabled, setMusicEnabled] = useState(false);
  const [mangaEnabled, setMangaEnabled] = useState(false);
  const [booksEnabled, setBooksEnabled] = useState(false);
  const [netdiskTempPlayEnabled, setNetdiskTempPlayEnabled] = useState(false);
  const [showDirectPlayDialog, setShowDirectPlayDialog] = useState(false);
  const [directPlayUrl, setDirectPlayUrl] = useState('');
  const [directPlaySubmitting, setDirectPlaySubmitting] = useState(false);
  const [toast, setToast] = useState<ToastProps | null>(null);
  const [mounted, setMounted] = useState(false);

  const inFlightModulesRef = useRef<Set<HomeModuleId>>(new Set());
  const refreshedModulesRef = useRef<Set<HomeModuleId>>(new Set());

  useEffect(() => {
    setMounted(true);
  }, []);

  const detectNetdiskLink = (
    url: string
  ): {
    provider: 'quark' | 'mobile' | 'baidu' | 'tianyi' | '123' | 'uc' | '115';
    shareUrl: string;
    passcode?: string;
  } | null => {
    const trimmed = url.trim();

    const pickPasscode = (...values: Array<string | undefined>) =>
      values.map((item) => item?.trim()).find(Boolean);

    const inlinePasscode = (text: string) =>
      pickPasscode(
        text.match(
          /(?:提取码|访问码|密码)\s*[:：=]?\s*([a-zA-Z0-9]{4,8})/i
        )?.[1],
        text.match(/[?&](?:pwd|passcode|accessCode)=([^&\s]+)/i)?.[1]
      );

    if (
      /https:\/\/(?:www\.)?123(?:684|865|912|pan)\.(?:com|cn)\/s\//i.test(
        trimmed
      )
    ) {
      return {
        provider: '123',
        shareUrl: trimmed,
        passcode: pickPasscode(
          trimmed.match(/[?&]pwd=([^&]+)/i)?.[1],
          inlinePasscode(trimmed)
        ),
      };
    }

    if (
      /https:\/\/cloud\.189\.cn\/(web\/share\?code=|t\/)/i.test(trimmed) ||
      /https:\/\/h5\.cloud\.189\.cn\/share\.html#\/t\//i.test(trimmed)
    ) {
      return {
        provider: 'tianyi',
        shareUrl: trimmed,
        passcode: pickPasscode(
          trimmed.match(/[?&]pwd=([^&]+)/i)?.[1],
          inlinePasscode(trimmed)
        ),
      };
    }

    if (/pan\.baidu\.com\/(s\/|wap\/init\?surl=)/i.test(trimmed)) {
      return {
        provider: 'baidu',
        shareUrl: trimmed,
        passcode: pickPasscode(
          trimmed.match(/[?&](?:pwd|accessCode)=([^&]+)/i)?.[1],
          inlinePasscode(trimmed)
        ),
      };
    }

    if (/https:\/\/pan\.quark\.cn\/s\//i.test(trimmed)) {
      return {
        provider: 'quark',
        shareUrl: trimmed,
        passcode: pickPasscode(
          trimmed.match(/[?&](?:pwd|passcode)=([^&]+)/i)?.[1],
          inlinePasscode(trimmed)
        ),
      };
    }

    if (/https:\/\/drive\.uc\.cn\/s\//i.test(trimmed)) {
      return {
        provider: 'uc',
        shareUrl: trimmed,
        passcode: pickPasscode(
          trimmed.match(/[?&](?:pwd|passcode)=([^&]+)/i)?.[1],
          inlinePasscode(trimmed)
        ),
      };
    }

    if (/https:\/\/(?:yun|caiyun)\.139\.com\//i.test(trimmed)) {
      return { provider: 'mobile', shareUrl: trimmed };
    }

    if (/https:\/\/(?:115|anxia|115cdn)\.com\/s\//i.test(trimmed)) {
      return {
        provider: '115',
        shareUrl: trimmed,
        passcode: pickPasscode(
          trimmed.match(/[?&](?:password|pwd|passcode)=([^&]+)/i)?.[1],
          inlinePasscode(trimmed)
        ),
      };
    }

    return null;
  };

  const handleDirectPlay = () => {
    setDirectPlayUrl('');
    setShowDirectPlayDialog(true);
  };

  const handlePasteDirectPlayUrl = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        throw new Error('当前浏览器不支持读取剪贴板');
      }
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setToast({
          message: '剪贴板为空',
          type: 'info',
          onClose: () => setToast(null),
        });
        return;
      }
      setDirectPlayUrl(text);
    } catch {
      setToast({
        message: '无法读取剪贴板，请手动长按粘贴',
        type: 'info',
        onClose: () => setToast(null),
      });
    }
  };

  const submitDirectPlay = async () => {
    const trimmed = directPlayUrl.trim();
    if (!trimmed) return;
    setDirectPlaySubmitting(true);
    try {
      const netdisk = detectNetdiskLink(trimmed);
      if (netdisk && !netdiskTempPlayEnabled) {
        throw new Error('无权限使用临时播放');
      }

      if (netdisk) {
        const source =
          netdisk.provider === 'mobile'
            ? 'netdisk-mobile'
            : netdisk.provider === 'baidu'
            ? 'netdisk-baidu'
            : netdisk.provider === 'tianyi'
            ? 'netdisk-tianyi'
            : netdisk.provider === '115'
            ? 'netdisk-115'
            : netdisk.provider === 'uc'
            ? 'netdisk-uc'
            : netdisk.provider === '123'
            ? 'netdisk-123'
            : 'netdisk-quark';
        const id = base58Encode(
          JSON.stringify({
            shareUrl: netdisk.shareUrl,
            passcode: netdisk.passcode || '',
          })
        );
        if (!id) {
          throw new Error('网盘链接编码失败');
        }
        const targetUrl = `/play?source=${encodeURIComponent(
          source
        )}&id=${encodeURIComponent(id)}&title=${encodeURIComponent(
          '网盘直链播放'
        )}`;
        setShowDirectPlayDialog(false);
        setDirectPlayUrl('');
        window.location.assign(targetUrl);
        return;
      }

      const encoded = base58Encode(trimmed);
      if (!encoded) return;
      const targetUrl = `/play?source=directplay&id=${encodeURIComponent(
        encoded
      )}`;
      setShowDirectPlayDialog(false);
      setDirectPlayUrl('');
      window.location.assign(targetUrl);
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : '播放失败',
        type: 'error',
        onClose: () => setToast(null),
      });
    } finally {
      setDirectPlaySubmitting(false);
    }
  };

  const loadHomeLayoutSettings = useCallback(() => {
    if (typeof window === 'undefined') return;

    setHomeModules(readSavedHomeModules());

    const savedHomeBannerEnabled = localStorage.getItem('homeBannerEnabled');
    if (savedHomeBannerEnabled !== null) {
      setHomeBannerEnabled(savedHomeBannerEnabled === 'true');
    }

    const savedHomeContinueWatchingEnabled = localStorage.getItem(
      'homeContinueWatchingEnabled'
    );
    if (savedHomeContinueWatchingEnabled !== null) {
      setHomeContinueWatchingEnabled(
        savedHomeContinueWatchingEnabled === 'true'
      );
    }

    setSettingsLoaded(true);
  }, []);

  // 加载首页模块配置
  useEffect(() => {
    loadHomeLayoutSettings();
  }, [loadHomeLayoutSettings]);

  // 监听首页模块配置更新事件
  useEffect(() => {
    const handleHomeModulesUpdated = () => {
      loadHomeLayoutSettings();
    };

    window.addEventListener('homeModulesUpdated', handleHomeModulesUpdated);
    return () => {
      window.removeEventListener(
        'homeModulesUpdated',
        handleHomeModulesUpdated
      );
    };
  }, [loadHomeLayoutSettings]);

  // 统一读取 RUNTIME_CONFIG 入口开关
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const runtimeConfig = (window as any).RUNTIME_CONFIG || {};

    setAiEnabled(
      Boolean(runtimeConfig.AI_ENABLED && runtimeConfig.AI_ENABLE_HOMEPAGE_ENTRY)
    );
    if (runtimeConfig.AI_DEFAULT_MESSAGE_NO_VIDEO) {
      setAiDefaultMessageNoVideo(runtimeConfig.AI_DEFAULT_MESSAGE_NO_VIDEO);
    }
    setSourceSearchEnabled(runtimeConfig.ENABLE_SOURCE_SEARCH !== false);
    setMusicEnabled(Boolean(runtimeConfig.MUSIC_ENABLED));
    setMangaEnabled(Boolean(runtimeConfig.SUWAYOMI_ENABLED));
    setBooksEnabled(Boolean(runtimeConfig.BOOKS_ENABLED));
    setNetdiskTempPlayEnabled(Boolean(runtimeConfig.NETDISK_TEMP_PLAY_ENABLED));
  }, []);

  // 检查公告弹窗状态
  useEffect(() => {
    if (typeof window !== 'undefined' && announcement) {
      if (sessionStorage.getItem('announcementShown')) {
        return;
      }
      if (announcementDisplayMode === 'every') {
        setShowAnnouncement(true);
        sessionStorage.setItem('announcementShown', '1');
        return;
      }
      const hasSeenAnnouncement = localStorage.getItem('hasSeenAnnouncement');
      if (hasSeenAnnouncement !== announcement) {
        setShowAnnouncement(true);
      } else {
        setShowAnnouncement(Boolean(!hasSeenAnnouncement && announcement));
      }
    }
  }, [announcement, announcementDisplayMode]);

  // 弹窗打开时锁定背景滚动并支持 ESC 关闭
  useEffect(() => {
    if (!showAnnouncement && !showDirectPlayDialog) return;

    const originalBodyOverflow = document.body.style.overflow;
    const originalHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (showDirectPlayDialog) {
        setShowDirectPlayDialog(false);
      } else if (showAnnouncement) {
        handleCloseAnnouncement(announcement || '');
      }
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = originalBodyOverflow;
      document.documentElement.style.overflow = originalHtmlOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showAnnouncement, showDirectPlayDialog, announcement]);

  // 按单个模块独立拉取数据，互不阻塞、失败独立标记、空结果短期缓存避免重复风暴
  const fetchSingleModule = useCallback(
    async (moduleId: HomeModuleId, force = false) => {
      if (inFlightModulesRef.current.has(moduleId)) return;
      if (!force && refreshedModulesRef.current.has(moduleId)) return;

      const cacheKey = MODULE_CACHE_KEYS[moduleId];
      const cached = readModuleCache<any>(cacheKey);

      if (cached && !force) {
        switch (moduleId) {
          case 'hotMovies':
            setHotMovies(cached.data);
            break;
          case 'hotTvShows':
            setHotTvShows(cached.data);
            break;
          case 'hotVarietyShows':
            setHotVarietyShows(cached.data);
            break;
          case 'bangumiCalendar':
            setBangumiCalendarData(cached.data);
            break;
          case 'hotDuanju':
            setHotDuanju(cached.data);
            break;
          case 'upcomingContent':
            setUpcomingContent(cached.data);
            break;
        }
        setModuleLoading((prev) => ({ ...prev, [moduleId]: false }));
        if (!cached.expired) {
          refreshedModulesRef.current.add(moduleId);
          return;
        }
      } else {
        setModuleLoading((prev) => ({ ...prev, [moduleId]: true }));
      }

      setModuleFailed((prev) => ({ ...prev, [moduleId]: false }));
      inFlightModulesRef.current.add(moduleId);

      try {
        switch (moduleId) {
          case 'hotMovies': {
            const data = await getDoubanCategories({
              kind: 'movie',
              category: '热门',
              type: '全部',
            });
            if (data?.code === 200 && Array.isArray(data.list)) {
              setHotMovies(data.list);
              writeModuleCache(cacheKey, data.list);
            } else if (!cached?.data.length) {
              setModuleFailed((prev) => ({ ...prev, hotMovies: true }));
            }
            break;
          }
          case 'hotTvShows': {
            const data = await getDoubanCategories({
              kind: 'tv',
              category: 'tv',
              type: 'tv',
            });
            if (data?.code === 200 && Array.isArray(data.list)) {
              setHotTvShows(data.list);
              writeModuleCache(cacheKey, data.list);
            } else if (!cached?.data.length) {
              setModuleFailed((prev) => ({ ...prev, hotTvShows: true }));
            }
            break;
          }
          case 'hotVarietyShows': {
            const data = await getDoubanCategories({
              kind: 'tv',
              category: 'show',
              type: 'show',
            });
            if (data?.code === 200 && Array.isArray(data.list)) {
              setHotVarietyShows(data.list);
              writeModuleCache(cacheKey, data.list);
            } else if (!cached?.data.length) {
              setModuleFailed((prev) => ({ ...prev, hotVarietyShows: true }));
            }
            break;
          }
          case 'bangumiCalendar': {
            const data = await GetBangumiCalendarData();
            if (Array.isArray(data)) {
              setBangumiCalendarData(data);
              writeModuleCache(cacheKey, data);
            }
            break;
          }
          case 'hotDuanju': {
            const response = await fetch('/api/duanju/recommends');
            if (response.ok) {
              const result = await response.json();
              const list =
                result.code === 200 && Array.isArray(result.data)
                  ? result.data
                  : [];
              setHotDuanju(list);
              writeModuleCache(cacheKey, list);
            }
            break;
          }
          case 'upcomingContent': {
            const response = await fetch('/api/tmdb/upcoming');
            if (response.ok) {
              const result = await response.json();
              const list =
                result.code === 200 && Array.isArray(result.data)
                  ? [...result.data].sort((a, b) => {
                      const dateA = new Date(
                        a.release_date || '9999-12-31'
                      ).getTime();
                      const dateB = new Date(
                        b.release_date || '9999-12-31'
                      ).getTime();
                      return dateA - dateB;
                    })
                  : [];
              setUpcomingContent(list);
              writeModuleCache(cacheKey, list);
            }
            break;
          }
        }
        refreshedModulesRef.current.add(moduleId);
      } catch (error) {
        console.error(`获取首页模块 ${moduleId} 数据失败:`, error);
        if (!cached?.data.length) {
          setModuleFailed((prev) => ({ ...prev, [moduleId]: true }));
        }
      } finally {
        inFlightModulesRef.current.delete(moduleId);
        setModuleLoading((prev) => ({ ...prev, [moduleId]: false }));
      }
    },
    []
  );

  // 仅针对已启用模块并行触发缓存读取与按需刷新
  useEffect(() => {
    if (!settingsLoaded) return;

    const enabledIds = homeModules
      .filter((module) => module.enabled)
      .map((module) => module.id);

    enabledIds.forEach((moduleId) => {
      void fetchSingleModule(moduleId);
    });
  }, [settingsLoaded, homeModules, fetchSingleModule]);

  const handleCloseAnnouncement = (announcementText: string) => {
    setShowAnnouncement(false);
    localStorage.setItem('hasSeenAnnouncement', announcementText);
  };

  useModalBackHandler(mounted && showAnnouncement, () =>
    handleCloseAnnouncement(announcement || '')
  );
  useModalBackHandler(mounted && showDirectPlayDialog, () =>
    setShowDirectPlayDialog(false)
  );

  const renderRetryBanner = (moduleId: HomeModuleId) => (
    <div className='flex items-center justify-between rounded-xl border border-line bg-panel px-4 py-3 text-sm text-muted'>
      <span>内容加载失败</span>
      <button
        type='button'
        onClick={() => void fetchSingleModule(moduleId, true)}
        className='inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-accent hover:bg-black/5 dark:hover:bg-white/5 transition-colors'
      >
        <RefreshCw size={14} />
        重试
      </button>
    </div>
  );

  // 渲染模块的函数
  const renderModule = (moduleId: HomeModuleId) => {
    switch (moduleId) {
      case 'hotMovies': {
        const isLoading = moduleLoading.hotMovies;
        const hasError = moduleFailed.hotMovies && hotMovies.length === 0;
        if (!isLoading && !hasError && hotMovies.length === 0) return null;
        return (
          <section key='hotMovies' className='library-shelf'>
            <div className='library-shelf-heading'>
              <h2 className='library-heading'>热门电影</h2>
              <Link
                href='/douban?type=movie'
                className='flex items-center text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
              >
                查看更多
                <ChevronRight className='w-4 h-4 ml-0.5' />
              </Link>
            </div>
            {hasError ? (
              renderRetryBanner('hotMovies')
            ) : (
              <ScrollableRow>
                {isLoading ? (
                  <PosterRowSkeleton />
                ) : (
                  hotMovies.map((movie) => (
                    <div key={movie.id} className='library-poster-slot'>
                      <VideoCard
                        id={movie.id}
                        poster={movie.poster}
                        title={movie.title}
                        year={movie.year}
                        rate={movie.rate}
                        type='movie'
                        from='douban'
                        douban_id={movie.id ? parseInt(movie.id) : undefined}
                      />
                    </div>
                  ))
                )}
              </ScrollableRow>
            )}
          </section>
        );
      }

      case 'hotDuanju': {
        if (hotDuanju.length === 0) return null;
        return (
          <section key='hotDuanju' className='library-shelf'>
            <div className='library-shelf-heading'>
              <h2 className='library-heading'>热播短剧</h2>
              <Link
                href='/duanju'
                className='flex items-center text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
              >
                查看更多
                <ChevronRight className='w-4 h-4 ml-0.5' />
              </Link>
            </div>
            <ScrollableRow>
              {hotDuanju.map((duanju) => (
                <div
                  key={duanju.id + duanju.source}
                  className='library-poster-slot'
                >
                  <VideoCard
                    id={duanju.id}
                    source={duanju.source}
                    poster={duanju.poster}
                    title={duanju.title}
                    year={duanju.year}
                    type='tv'
                    from='search'
                    isDuanju
                    source_name={duanju.source_name}
                    episodes={duanju.episodes?.length}
                    douban_id={duanju.douban_id}
                    cmsData={{
                      desc: duanju.desc,
                      episodes: duanju.episodes,
                      episodes_titles: duanju.episodes_titles,
                    }}
                  />
                </div>
              ))}
            </ScrollableRow>
          </section>
        );
      }

      case 'bangumiCalendar': {
        const isLoading = moduleLoading.bangumiCalendar;
        const today = new Date();
        const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const currentWeekday = weekdays[today.getDay()];
        const todayAnimes =
          bangumiCalendarData
            .find((item) => item.weekday.en === currentWeekday)
            ?.items.filter((anime) => anime.images) || [];

        if (!isLoading && todayAnimes.length === 0) return null;

        return (
          <section key='bangumiCalendar' className='library-shelf'>
            <div className='library-shelf-heading'>
              <h2 className='library-heading'>新番放送</h2>
              <Link
                href='/douban?type=anime'
                className='flex items-center text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
              >
                查看更多
                <ChevronRight className='w-4 h-4 ml-0.5' />
              </Link>
            </div>
            <ScrollableRow>
              {isLoading ? (
                <PosterRowSkeleton />
              ) : (
                todayAnimes.map((anime, index) => (
                  <div
                    key={`${anime.id}-${index}`}
                    className='library-poster-slot'
                  >
                    <VideoCard
                      from='douban'
                      title={anime.name_cn || anime.name}
                      poster={
                        anime.images?.large ||
                        anime.images?.common ||
                        anime.images?.medium ||
                        anime.images?.small ||
                        anime.images?.grid ||
                        ''
                      }
                      douban_id={anime.id}
                      rate={anime.rating?.score?.toFixed(1) || ''}
                      year={anime.air_date?.split('-')?.[0] || ''}
                      isBangumi={true}
                    />
                  </div>
                ))
              )}
            </ScrollableRow>
          </section>
        );
      }

      case 'hotTvShows': {
        const isLoading = moduleLoading.hotTvShows;
        const hasError = moduleFailed.hotTvShows && hotTvShows.length === 0;
        if (!isLoading && !hasError && hotTvShows.length === 0) return null;
        return (
          <section key='hotTvShows' className='library-shelf'>
            <div className='library-shelf-heading'>
              <h2 className='library-heading'>热门剧集</h2>
              <Link
                href='/douban?type=tv'
                className='flex items-center text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
              >
                查看更多
                <ChevronRight className='w-4 h-4 ml-0.5' />
              </Link>
            </div>
            {hasError ? (
              renderRetryBanner('hotTvShows')
            ) : (
              <ScrollableRow>
                {isLoading ? (
                  <PosterRowSkeleton />
                ) : (
                  hotTvShows.map((tvShow) => (
                    <div key={tvShow.id} className='library-poster-slot'>
                      <VideoCard
                        id={tvShow.id}
                        poster={tvShow.poster}
                        title={tvShow.title}
                        year={tvShow.year}
                        rate={tvShow.rate}
                        type='tv'
                        from='douban'
                        douban_id={tvShow.id ? parseInt(tvShow.id) : undefined}
                      />
                    </div>
                  ))
                )}
              </ScrollableRow>
            )}
          </section>
        );
      }

      case 'hotVarietyShows': {
        const isLoading = moduleLoading.hotVarietyShows;
        const hasError =
          moduleFailed.hotVarietyShows && hotVarietyShows.length === 0;
        if (!isLoading && !hasError && hotVarietyShows.length === 0) return null;
        return (
          <section key='hotVarietyShows' className='library-shelf'>
            <div className='library-shelf-heading'>
              <h2 className='library-heading'>热门综艺</h2>
              <Link
                href='/douban?type=show'
                className='flex items-center text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
              >
                查看更多
                <ChevronRight className='w-4 h-4 ml-0.5' />
              </Link>
            </div>
            {hasError ? (
              renderRetryBanner('hotVarietyShows')
            ) : (
              <ScrollableRow>
                {isLoading ? (
                  <PosterRowSkeleton />
                ) : (
                  hotVarietyShows.map((varietyShow) => (
                    <div key={varietyShow.id} className='library-poster-slot'>
                      <VideoCard
                        id={varietyShow.id}
                        poster={varietyShow.poster}
                        title={varietyShow.title}
                        year={varietyShow.year}
                        rate={varietyShow.rate}
                        type='tv'
                        from='douban'
                        douban_id={
                          varietyShow.id ? parseInt(varietyShow.id) : undefined
                        }
                      />
                    </div>
                  ))
                )}
              </ScrollableRow>
            )}
          </section>
        );
      }

      case 'upcomingContent': {
        if (upcomingContent.length === 0) return null;
        return (
          <section key='upcomingContent' className='library-shelf'>
            <div className='library-shelf-heading'>
              <h2 className='library-heading'>即将上映</h2>
            </div>
            <ScrollableRow>
              {upcomingContent.map((item) => (
                <div
                  key={`${item.media_type}-${item.id}`}
                  className='library-poster-slot'
                >
                  <VideoCard
                    title={item.title}
                    poster={processImageUrl(getTMDBImageUrl(item.poster_path))}
                    year={item.release_date?.split('-')?.[0] || ''}
                    rate={
                      item.vote_average && item.vote_average > 0
                        ? item.vote_average.toFixed(1)
                        : ''
                    }
                    type={item.media_type === 'tv' ? 'tv' : 'movie'}
                    from='douban'
                    tmdb_id={item.id}
                    releaseDate={item.release_date}
                    isUpcoming={true}
                  />
                </div>
              ))}
            </ScrollableRow>
          </section>
        );
      }

      default:
        return null;
    }
  };

  return (
    <PageLayout>
      <FireworksCanvas />
      <div className='app-section library-home'>
        <div className='library-discovery'>
          <h1 className='library-title hidden md:inline-flex'>发现</h1>
          <Link
            href='/search'
            className='library-mobile-search md:hidden'
            aria-label='搜索电影、剧集、动漫'
          >
            <Search size={17} className='shrink-0' aria-hidden='true' />
            <span className='truncate'>搜索电影、剧集、动漫…</span>
          </Link>
          <div className='library-shortcuts-wrap'>
            <div className='library-shortcuts scrollbar-hide'>
              <button type='button' onClick={() => setFavoritesOpen(true)}>
                <Star size={16} />
                我的收藏
              </button>
              {musicEnabled && (
                <Link href='/music' prefetch={false}>
                  <Music size={16} />
                  音乐
                </Link>
              )}
              {mangaEnabled && (
                <Link href='/manga' prefetch={false}>
                  <BookOpen size={16} />
                  漫画
                </Link>
              )}
              {booksEnabled && (
                <Link href='/books' prefetch={false}>
                  <BookMarked size={16} />
                  电子书
                </Link>
              )}
              <button type='button' onClick={handleDirectPlay}>
                <LinkIcon size={16} />
                直链播放
              </button>
              {sourceSearchEnabled && (
                <Link href='/source-search'>
                  <ListVideo size={16} />
                  源站寻片
                </Link>
              )}
              {aiEnabled && (
                <button type='button' onClick={() => setShowAIChat(true)}>
                  <Bot size={16} />
                  AI 问片
                </button>
              )}
            </div>
          </div>
        </div>
        {homeBannerEnabled && <BannerCarousel delayLoad={true} />}
        {homeContinueWatchingEnabled && <ContinueWatching />}
        {homeModules
          .filter((module) => module.enabled)
          .sort((first, second) => first.order - second.order)
          .map((module) => renderModule(module.id))}
      </div>
      {favoritesOpen && (
        <FavoritesPanel isOpen onClose={() => setFavoritesOpen(false)} />
      )}

      {/* HTTP 环境警告弹窗 */}
      {showHttpWarning && (
        <HttpWarningDialog onClose={() => setShowHttpWarning(false)} />
      )}

      {/* AI问片面板 */}
      {aiEnabled && (
        <AIChatPanel
          isOpen={showAIChat}
          onClose={() => setShowAIChat(false)}
          welcomeMessage={aiDefaultMessageNoVideo}
        />
      )}

      {/* 公告弹窗（使用 Portal 与统一 z-index，防止被页面角标穿透） */}
      {mounted &&
        showAnnouncement &&
        createPortal(
          <div className='fixed inset-0 bg-black/50 backdrop-blur-sm z-[1000] flex items-center justify-center p-4'>
            <div className='library-dialog max-w-md w-full flex flex-col max-h-[82dvh] overflow-hidden'>
              <div className='px-5 pt-5 pb-3 border-b border-line shrink-0'>
                <h3 className='text-lg font-semibold text-gray-900 dark:text-gray-100'>
                  公告
                </h3>
              </div>
              <div className='flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 text-sm sm:text-base text-gray-700 dark:text-gray-300 whitespace-pre-wrap leading-relaxed'>
                {announcement}
              </div>
              <div
                className='px-5 pt-3 border-t border-line shrink-0'
                style={{
                  paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
                }}
              >
                <button
                  type='button'
                  onClick={() => handleCloseAnnouncement(announcement || '')}
                  className='app-primary w-full min-h-[44px] px-4 py-2 rounded-xl font-medium transition-colors'
                >
                  知道了
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 直链播放弹窗（使用 Portal + 16px 输入防 iOS 自动缩放 + 剪贴板粘贴） */}
      {mounted &&
        showDirectPlayDialog &&
        createPortal(
          <div
            className='fixed inset-0 bg-black/50 backdrop-blur-sm z-[1000] flex items-center justify-center p-4'
            onClick={() => setShowDirectPlayDialog(false)}
          >
            <div
              className='library-dialog w-full max-w-lg overflow-hidden'
              onClick={(event) => event.stopPropagation()}
            >
              <div className='flex items-center justify-between px-4 py-3.5 border-b border-gray-200 dark:border-gray-700'>
                <h3 className='text-base sm:text-lg font-semibold text-gray-900 dark:text-gray-100'>
                  直链播放
                </h3>
                <button
                  type='button'
                  onClick={() => setShowDirectPlayDialog(false)}
                  className='w-9 h-9 flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full transition-colors text-gray-500 dark:text-gray-400'
                  aria-label='关闭'
                >
                  <X size={18} />
                </button>
              </div>
              <div
                className='p-4 space-y-3.5'
                style={{
                  paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
                }}
              >
                <div className='text-sm text-gray-600 dark:text-gray-300'>
                  请输入可直接播放的视频链接。
                </div>
                {netdiskTempPlayEnabled && (
                  <div className='text-xs text-gray-500 dark:text-gray-400'>
                    支持夸克、UC、百度、天翼、移动、123、115 网盘在线播放。
                  </div>
                )}
                <div className='flex items-center gap-2'>
                  <input
                    type='url'
                    inputMode='url'
                    autoCapitalize='off'
                    autoCorrect='off'
                    spellCheck={false}
                    value={directPlayUrl}
                    onChange={(event) => setDirectPlayUrl(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        submitDirectPlay();
                      }
                    }}
                    placeholder='https://example.com/video.m3u8'
                    className='flex-1 min-w-0 min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500'
                  />
                  <button
                    type='button'
                    onClick={handlePasteDirectPlayUrl}
                    className='inline-flex shrink-0 min-h-[44px] items-center gap-1.5 px-3 rounded-lg border border-gray-300 dark:border-gray-700 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors'
                    aria-label='从剪贴板粘贴链接'
                  >
                    <ClipboardPaste size={16} />
                    <span>粘贴</span>
                  </button>
                </div>
                <div className='flex justify-end gap-2 pt-1'>
                  <button
                    type='button'
                    onClick={() => setShowDirectPlayDialog(false)}
                    className='min-h-[42px] px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-700 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors'
                  >
                    取消
                  </button>
                  <button
                    type='button'
                    onClick={submitDirectPlay}
                    disabled={!directPlayUrl.trim() || directPlaySubmitting}
                    className='min-h-[42px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-sm font-medium text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
                  >
                    {directPlaySubmitting ? '处理中...' : '开始播放'}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {toast && <Toast {...toast} />}
    </PageLayout>
  );
}

export default function Home() {
  return (
    <Suspense>
      <HomeClient />
    </Suspense>
  );
}
