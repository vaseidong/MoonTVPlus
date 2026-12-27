'use client';

import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

import { getDoubanDetail } from '@/lib/douban.client';
import {
  type TMDBItem,
  getGenreNames,
  getTMDBImageUrl,
} from '@/lib/tmdb.client';

import ProxyImage from '@/components/ProxyImage';

import { MoonMark } from './LibraryBrand';

interface BannerCarouselProps {
  autoPlayInterval?: number; // 自动播放间隔（毫秒）
  delayLoad?: boolean; // 是否延迟网络刷新（本地缓存仍立即可读）
}

type HomeBannerHeightScale = '1' | '1.5' | '2';

const bannerHeightClassMap: Record<HomeBannerHeightScale, string> = {
  '1': 'h-[220px] sm:h-[280px] xl:h-[340px]',
  '1.5': 'h-[310px] sm:h-[420px] xl:h-[510px]',
  '2': 'h-[400px] sm:h-[560px] xl:h-[680px]',
};

const getSavedBannerHeightScale = (): HomeBannerHeightScale => {
  if (typeof window === 'undefined') return '1';

  const saved = localStorage.getItem('homeBannerHeightScale');
  return saved === '1.5' || saved === '2' ? saved : '1';
};

// 扩展TMDBItem类型以支持TX数据源的额外字段
interface BannerItem extends TMDBItem {
  subtitle?: string; // TX数据源的子标题
  tags?: string[]; // TX数据源的标签
  trailer_url?: string | null; // 豆瓣预告片直链
  genres?: string[]; // 豆瓣数据源的类型标签
}

const LOCALSTORAGE_DURATION = 24 * 60 * 60 * 1000; // 1天

const getLocalStorageKey = (source: string) => {
  return `banner_trending_cache_${source}`;
};

const readLatestBannerCache = (): {
  data: BannerItem[] | null;
  source: string;
  expired: boolean;
} => {
  if (typeof window === 'undefined') {
    return { data: null, source: '', expired: true };
  }

  const sources = ['TMDB', 'TX', 'Douban'];
  let cachedData: BannerItem[] | null = null;
  let validSource = '';
  let cacheExpired = true;
  let latestTimestamp = 0;

  for (const source of sources) {
    const cacheKey = getLocalStorageKey(source);
    const cached = localStorage.getItem(cacheKey);
    if (!cached) continue;

    try {
      const { data, timestamp } = JSON.parse(cached);
      if (Array.isArray(data) && data.length > 0 && timestamp > latestTimestamp) {
        cachedData = data;
        validSource = source;
        latestTimestamp = timestamp;
        cacheExpired = Date.now() - timestamp > LOCALSTORAGE_DURATION;
      }
    } catch (e) {
      console.error('解析轮播缓存数据失败:', e);
    }
  }

  return { data: cachedData, source: validSource, expired: cacheExpired };
};

export default function BannerCarousel({
  autoPlayInterval = 5000,
  delayLoad = false,
}: BannerCarouselProps) {
  const router = useRouter();
  const [items, setItems] = useState<BannerItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [prevIndex, setPrevIndex] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [canRefreshNetwork, setCanRefreshNetwork] = useState(!delayLoad);
  const [manualPause, setManualPause] = useState(false);
  const [focused, setFocused] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isTouching, setIsTouching] = useState(false);
  const [skipNextAutoPlay, setSkipNextAutoPlay] = useState(false);
  const [isYouTubeAccessible, setIsYouTubeAccessible] = useState(false);
  const [enableTrailers, setEnableTrailers] = useState(false);
  const [dataSource, setDataSource] = useState<string>('');
  const [trailersLoaded, setTrailersLoaded] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [bannerHeightScale, setBannerHeightScale] =
    useState<HomeBannerHeightScale>('1');
  const [isMobileView, setIsMobileView] = useState(false);

  const videoRefs = useRef<Map<number, HTMLVideoElement>>(new Map());
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const touchLastX = useRef(0);
  const touchAxis = useRef<'x' | 'y' | null>(null);
  const suppressClickUntilRef = useRef(0);
  const isManualChange = useRef(false);

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion = () => setManualPause(motion.matches);
    syncMotion();
    motion.addEventListener?.('change', syncMotion);
    return () => motion.removeEventListener?.('change', syncMotion);
  }, []);

  // 跳转到播放页面
  const handlePlay = (title: string) => {
    router.push(`/play?title=${encodeURIComponent(title)}`);
  };

  // 切换音量
  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const newMutedState = !isMuted;
    setIsMuted(newMutedState);

    const currentVideo = videoRefs.current.get(currentIndex);
    if (currentVideo) {
      currentVideo.muted = newMutedState;
    }
  };

  // 获取合适分辨率的图片 URL：手机端用 w780/w342，桌面端用 w1280/w500，避免加载 4K 原图
  const getImageUrl = useCallback(
    (path: string | null, isBackdrop: boolean) => {
      if (!path) return '';
      if (path.startsWith('http://') || path.startsWith('https://')) {
        return path;
      }
      if (isBackdrop) {
        return getTMDBImageUrl(path, isMobileView ? 'w780' : 'w1280');
      }
      return getTMDBImageUrl(path, isMobileView ? 'w342' : 'w500');
    },
    [isMobileView]
  );

  // 获取视频URL（处理豆瓣视频代理）
  const getVideoUrl = (url: string | null) => {
    if (!url) return null;
    if (url.includes('doubanio.com')) {
      return `/api/video-proxy?url=${encodeURIComponent(url)}`;
    }
    return url;
  };

  // 读取本地设置与首屏缓存（立即可读，不再等 window.onload 导致首屏长时间空白）
  useEffect(() => {
    const setting = localStorage.getItem('enableTrailers');
    if (setting !== null) {
      setEnableTrailers(setting === 'true');
    }

    setBannerHeightScale(getSavedBannerHeightScale());

    const cached = readLatestBannerCache();
    if (cached.data) {
      setItems(cached.data);
      setDataSource(cached.source);
      setIsLoading(false);
    }

    const handleHomeModulesUpdated = () => {
      setBannerHeightScale(getSavedBannerHeightScale());
    };

    window.addEventListener('homeModulesUpdated', handleHomeModulesUpdated);
    return () => {
      window.removeEventListener(
        'homeModulesUpdated',
        handleHomeModulesUpdated
      );
    };
  }, []);

  // 检测移动端视口
  useEffect(() => {
    const mql = window.matchMedia('(max-width: 767px)');
    const syncViewport = () => setIsMobileView(mql.matches);
    syncViewport();
    mql.addEventListener?.('change', syncViewport);
    return () => mql.removeEventListener?.('change', syncViewport);
  }, []);

  // 延迟网络刷新：仅延迟后台拉取，且设置 1.2s 兜底避免慢图片卡死 load 事件
  useEffect(() => {
    if (!delayLoad) {
      setCanRefreshNetwork(true);
      return;
    }

    if (document.readyState === 'complete') {
      setCanRefreshNetwork(true);
      return;
    }

    let triggered = false;
    const trigger = () => {
      if (triggered) return;
      triggered = true;
      setCanRefreshNetwork(true);
    };

    window.addEventListener('load', trigger, { once: true });
    const fallbackTimer = window.setTimeout(trigger, 1200);

    return () => {
      window.removeEventListener('load', trigger);
      window.clearTimeout(fallbackTimer);
    };
  }, [delayLoad]);

  // 检测YouTube连通性 - 仅在启用预告片且数据源为TMDB时检测
  useEffect(() => {
    if (!enableTrailers || dataSource !== 'TMDB') {
      setIsYouTubeAccessible(false);
      return;
    }

    const img = document.createElement('img');
    const timeout = setTimeout(() => {
      img.src = '';
      setIsYouTubeAccessible(false);
    }, 3000);

    img.onload = () => {
      clearTimeout(timeout);
      setIsYouTubeAccessible(true);
    };

    img.onerror = () => {
      clearTimeout(timeout);
      setIsYouTubeAccessible(false);
    };

    img.src = `https://i.ytimg.com/vi/dQw4w9WgXcQ/default.jpg?t=${Date.now()}`;

    return () => {
      clearTimeout(timeout);
      img.src = '';
    };
  }, [enableTrailers, dataSource]);

  // 网络刷新热门内容（仅无缓存或缓存过期时请求）
  useEffect(() => {
    if (!canRefreshNetwork) return;

    const cached = readLatestBannerCache();
    if (cached.data && !cached.expired) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    const fetchTrending = async () => {
      try {
        const response = await fetch('/api/tmdb/trending');
        const result = await response.json();
        if (cancelled) return;

        if (result.code === 200 && Array.isArray(result.list) && result.list.length > 0) {
          const newDataSource = result.source || 'TMDB';
          const cacheKey = getLocalStorageKey(newDataSource);

          setItems(result.list);
          setDataSource(newDataSource);
          setTrailersLoaded(false);

          try {
            localStorage.setItem(
              cacheKey,
              JSON.stringify({
                data: result.list,
                timestamp: Date.now(),
              })
            );
          } catch (e) {
            console.error('保存到 localStorage 失败:', e);
          }
        }
      } catch (error) {
        console.error('获取热门内容失败:', error);
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    fetchTrending();
    return () => {
      cancelled = true;
    };
  }, [canRefreshNetwork]);

  // 前端获取豆瓣预告片
  useEffect(() => {
    if (
      !enableTrailers ||
      dataSource !== 'Douban' ||
      items.length === 0 ||
      trailersLoaded
    ) {
      return;
    }

    let cancelled = false;
    const fetchDoubanTrailers = async () => {
      try {
        const itemsWithTrailers = await Promise.all(
          items.map(async (item) => {
            try {
              const detail = await getDoubanDetail(item.id.toString());
              const trailerUrl =
                detail.trailers && detail.trailers.length > 0
                  ? detail.trailers[0].video_url
                  : null;
              return {
                ...item,
                trailer_url: trailerUrl,
              };
            } catch (error) {
              console.error(`获取豆瓣电影 ${item.id} 预告片失败:`, error);
              return item;
            }
          })
        );

        if (!cancelled) {
          setItems(itemsWithTrailers);
          setTrailersLoaded(true);
        }
      } catch (error) {
        console.error('获取豆瓣预告片失败:', error);
      }
    };

    fetchDoubanTrailers();
    return () => {
      cancelled = true;
    };
  }, [enableTrailers, dataSource, items.length, trailersLoaded]);

  // 切换轮播图时重置静音状态
  useEffect(() => {
    setIsMuted(true);
  }, [currentIndex]);

  // 控制视频播放/暂停和静音状态
  useEffect(() => {
    videoRefs.current.forEach((video, index) => {
      if (index === currentIndex) {
        video.muted = isMuted;
        video.play().catch(() => {
          // 忽略自动播放失败
        });
      } else {
        video.pause();
      }
    });
  }, [currentIndex, isMuted]);

  const changeSlide = useCallback((nextIndexOrUpdater: number | ((prev: number) => number)) => {
    setCurrentIndex((prev) => {
      const next =
        typeof nextIndexOrUpdater === 'function'
          ? nextIndexOrUpdater(prev)
          : nextIndexOrUpdater;
      if (next !== prev) {
        setPrevIndex(prev);
      }
      return next;
    });
  }, []);

  // 自动播放（触摸或聚焦时暂停）
  useEffect(() => {
    if (!items.length || isPaused || isTouching || manualPause || focused) {
      return;
    }

    const timer = setInterval(() => {
      if (skipNextAutoPlay) {
        setSkipNextAutoPlay(false);
        return;
      }

      changeSlide((prev) => (prev + 1) % items.length);
    }, autoPlayInterval);

    return () => clearInterval(timer);
  }, [
    items.length,
    isPaused,
    isTouching,
    manualPause,
    focused,
    autoPlayInterval,
    skipNextAutoPlay,
    changeSlide,
  ]);

  const goToPrevious = useCallback(() => {
    if (!items.length) return;
    isManualChange.current = true;
    setSkipNextAutoPlay(true);
    changeSlide((prev) => (prev - 1 + items.length) % items.length);
    window.setTimeout(() => {
      isManualChange.current = false;
    }, 100);
  }, [items.length, changeSlide]);

  const goToNext = useCallback(() => {
    if (!items.length) return;
    isManualChange.current = true;
    setSkipNextAutoPlay(true);
    changeSlide((prev) => (prev + 1) % items.length);
    window.setTimeout(() => {
      isManualChange.current = false;
    }, 100);
  }, [items.length, changeSlide]);

  const goToSlide = useCallback(
    (index: number) => {
      isManualChange.current = true;
      setSkipNextAutoPlay(true);
      changeSlide(index);
      window.setTimeout(() => {
        isManualChange.current = false;
      }, 100);
    },
    [changeSlide]
  );

  // 触摸事件处理：方向锁定 + 触摸暂停 + 避免横滑误触发点击
  const handleTouchStart = (e: React.TouchEvent) => {
    if (isManualChange.current || e.touches.length !== 1) return;
    const touch = e.touches[0];
    touchStartX.current = touch.clientX;
    touchStartY.current = touch.clientY;
    touchLastX.current = touch.clientX;
    touchAxis.current = null;
    setIsTouching(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (isManualChange.current || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - touchStartX.current;
    const dy = touch.clientY - touchStartY.current;
    touchLastX.current = touch.clientX;

    if (!touchAxis.current && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
      touchAxis.current = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'x' : 'y';
    }
  };

  const finishTouch = (commitSwipe: boolean) => {
    setIsTouching(false);
    if (commitSwipe && !isManualChange.current && touchAxis.current === 'x') {
      const distance = touchStartX.current - touchLastX.current;
      if (Math.abs(distance) > 40) {
        suppressClickUntilRef.current = Date.now() + 350;
        if (distance > 0) {
          goToNext();
        } else {
          goToPrevious();
        }
      }
    }

    touchStartX.current = 0;
    touchStartY.current = 0;
    touchLastX.current = 0;
    touchAxis.current = null;
  };

  if (isLoading) {
    return (
      <div
        className={`relative w-full ${bannerHeightClassMap[bannerHeightScale]} library-banner flex items-center justify-center`}
        role='status'
        aria-label='正在加载推荐'
      >
        <MoonMark />
      </div>
    );
  }

  if (!items.length) {
    return null;
  }

  const currentItem = items[currentIndex];
  const hasCurrentBackdrop = Boolean(currentItem.backdrop_path);
  const nextSlideIndex = (currentIndex + 1) % items.length;
  const prevSlideIndex = (currentIndex - 1 + items.length) % items.length;

  return (
    <div
      className={`relative w-full ${bannerHeightClassMap[bannerHeightScale]} library-banner overflow-hidden group select-none`}
      style={{ touchAction: 'pan-y' }}
      onFocus={() => setFocused(true)}
      onBlur={(event) =>
        setFocused(event.currentTarget.contains(event.relatedTarget))
      }
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => finishTouch(true)}
      onTouchCancel={() => finishTouch(false)}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('button')) return;
        if (Date.now() < suppressClickUntilRef.current) return;
        if (window.innerWidth < 768) {
          handlePlay(currentItem.title);
        }
      }}
    >
      {/* 背景图片或视频：仅挂载当前项、过渡前一项与前后相邻项，避免一次性并发下载全部 10 张图 */}
      <div className='absolute inset-0'>
        {items.map((item, index) => {
          const isCurrent = index === currentIndex;
          const shouldMountSlide =
            isCurrent ||
            index === prevIndex ||
            index === nextSlideIndex ||
            index === prevSlideIndex;

          if (!shouldMountSlide) {
            return null;
          }

          const hasBackdrop = Boolean(item.backdrop_path);

          return (
            <div
              key={item.id}
              className={`absolute inset-0 transition-opacity duration-700 ${
                isCurrent ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              {isCurrent && item.trailer_url && enableTrailers ? (
                <div className='absolute inset-0 overflow-hidden'>
                  <video
                    ref={(el) => {
                      if (el) {
                        videoRefs.current.set(index, el);
                      } else {
                        videoRefs.current.delete(index);
                      }
                    }}
                    src={getVideoUrl(item.trailer_url) || undefined}
                    className='absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 min-w-full min-h-full w-auto h-auto object-cover'
                    muted={isMuted}
                    loop
                    playsInline
                    preload='metadata'
                  />
                </div>
              ) : isCurrent &&
                item.video_key &&
                isYouTubeAccessible &&
                enableTrailers ? (
                <div className='absolute inset-0 overflow-hidden'>
                  <iframe
                    src={`https://www.youtube.com/embed/${item.video_key}?listType=playlist&autoplay=1&mute=1&controls=0&loop=1&playlist=${item.video_key}&modestbranding=1&rel=0&showinfo=0&vq=hd1080&hd=1&disablekb=1&fs=0&iv_load_policy=3`}
                    className='absolute top-1/2 left-1/2 pointer-events-none'
                    allow='autoplay; encrypted-media'
                    style={{
                      border: 'none',
                      width: '100vw',
                      height: '100vh',
                      minWidth: '100%',
                      minHeight: '100%',
                      transform: 'translate(-50%, -50%)',
                    }}
                  />
                </div>
              ) : (
                <ProxyImage
                  originalSrc={getImageUrl(
                    item.backdrop_path || item.poster_path,
                    hasBackdrop
                  )}
                  alt={item.title}
                  className={
                    hasBackdrop
                      ? 'absolute inset-0 h-full w-full object-cover'
                      : 'absolute right-[4%] top-[6%] h-[88%] w-[36%] sm:w-[38%] object-contain'
                  }
                  loading='eager'
                />
              )}
              {/* 渐变遮罩 */}
              <div className='absolute inset-0 bg-gradient-to-r from-[#0b121e]/95 via-[#101722]/55 to-transparent' />
              <div className='absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent' />
            </div>
          );
        })}
      </div>

      {/* 内容信息：移动端底部对齐避让指示器，有横图时放宽内容宽度 */}
      <div className='absolute inset-0 flex items-end sm:items-center px-4 pb-10 pt-4 sm:px-9 sm:pb-7 pointer-events-none'>
        <div
          className={`${
            hasCurrentBackdrop ? 'w-full max-w-[92%] sm:w-[68%] md:w-[59%]' : 'w-[58%] sm:w-[59%]'
          } max-w-xl space-y-2 sm:space-y-3`}
        >
          <h2 className='line-clamp-2 break-words text-lg sm:text-2xl md:text-3xl xl:text-4xl leading-snug font-semibold text-white'>
            {currentItem.title}
          </h2>

          <div className='flex max-h-7 sm:max-h-14 overflow-hidden items-center gap-1.5 sm:gap-2 text-xs sm:text-sm leading-none text-white/90 flex-wrap'>
            {currentItem.vote_average > 0 && (
              <span className='library-badge bg-brass-400 text-[#21170b] font-semibold'>
                {currentItem.vote_average.toFixed(1)}
              </span>
            )}
            {currentItem.tags && currentItem.tags.length > 0
              ? currentItem.tags
                  .slice(0, isMobileView ? 2 : 3)
                  .map((tag, index) => (
                    <span key={index} className='library-badge bg-white/15'>
                      {tag}
                    </span>
                  ))
              : currentItem.genres &&
                Array.isArray(currentItem.genres) &&
                currentItem.genres.length > 0
              ? currentItem.genres
                  .slice(0, isMobileView ? 2 : 3)
                  .map((genre, index) => (
                    <span key={index} className='library-badge bg-white/15'>
                      {genre}
                    </span>
                  ))
              : getGenreNames(
                  currentItem.genre_ids,
                  isMobileView ? 2 : 3
                ).map((genre) => (
                  <span key={genre} className='library-badge bg-white/15'>
                    {genre}
                  </span>
                ))}
            {currentItem.release_date && (
              <span className='text-[11px] sm:text-sm text-white/80'>
                {isMobileView
                  ? currentItem.release_date.slice(0, 4)
                  : currentItem.release_date}
              </span>
            )}
          </div>

          <button
            type='button'
            onClick={(e) => {
              e.stopPropagation();
              handlePlay(currentItem.title);
            }}
            className='inline-flex h-9 sm:h-11 items-center gap-1.5 sm:gap-2 px-3.5 sm:px-4 bg-brass-400 hover:bg-brass-300 active:scale-95 text-[#21170b] text-xs sm:text-sm leading-none font-semibold rounded-[10px] transition-all pointer-events-auto'
          >
            <Play className='w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current' />
            立即播放
          </button>

          {currentItem.overview && (
            <p className='hidden text-sm leading-relaxed text-white/80 lg:line-clamp-2'>
              {currentItem.overview}
            </p>
          )}
        </div>
      </div>

      {/* 左右切换按钮 - 只在桌面端显示 */}
      <button
        type='button'
        onClick={(e) => {
          e.stopPropagation();
          goToPrevious();
        }}
        className='hidden md:flex absolute bottom-3 right-16 h-11 w-11 bg-black/40 hover:bg-black/70 text-white rounded-full items-center justify-center'
        aria-label='上一张'
      >
        <ChevronLeft className='w-5 h-5' />
      </button>
      <button
        type='button'
        onClick={(e) => {
          e.stopPropagation();
          goToNext();
        }}
        className='hidden md:flex absolute bottom-3 right-4 h-11 w-11 bg-black/40 hover:bg-black/70 text-white rounded-full items-center justify-center'
        aria-label='下一张'
      >
        <ChevronRight className='w-5 h-5' />
      </button>

      {/* 音量控制按钮 - 只在有豆瓣预告片时显示 */}
      {currentItem.trailer_url && enableTrailers && (
        <button
          type='button'
          onClick={toggleMute}
          className='absolute top-2 right-2 md:top-4 md:right-4 w-10 h-10 md:w-11 md:h-11 bg-black/35 hover:bg-black/60 text-white rounded-full flex items-center justify-center transition-all duration-300 z-10'
          aria-label={isMuted ? '开启声音' : '关闭声音'}
        >
          {isMuted ? (
            <VolumeX className='w-4 h-4 md:w-5 md:h-5' />
          ) : (
            <Volume2 className='w-4 h-4 md:w-5 md:h-5' />
          )}
        </button>
      )}

      {/* 指示器 */}
      <div className='absolute bottom-0 left-2 right-2 sm:left-5 sm:right-auto flex sm:max-w-[75%] items-center gap-1 overflow-x-auto scrollbar-hide'>
        <button
          type='button'
          className='inline-flex h-9 w-9 sm:h-11 sm:w-11 shrink-0 items-center justify-center text-white/90 hover:text-white'
          onClick={(e) => {
            e.stopPropagation();
            setManualPause(!manualPause);
          }}
          aria-label={manualPause ? '继续轮播' : '暂停轮播'}
        >
          {manualPause ? <Play size={14} /> : <Pause size={14} />}
        </button>
        {items.map((item, index) => (
          <button
            type='button'
            key={item.id}
            onClick={(e) => {
              e.stopPropagation();
              goToSlide(index);
            }}
            className={`flex h-9 sm:h-11 shrink-0 items-center justify-center after:h-1 after:w-full after:rounded-full transition-all duration-300 ${
              index === currentIndex
                ? 'w-6 sm:w-7 after:bg-brass-400'
                : 'w-2.5 sm:w-3 after:bg-white/45 hover:after:bg-white/80'
            }`}
            aria-label={`跳转到第 ${index + 1} 张`}
          />
        ))}
      </div>
    </div>
  );
}
