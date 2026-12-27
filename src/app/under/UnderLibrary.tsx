// @author yangxingdong
'use client';
import {
  AlertCircle,
  ArrowUp,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Copy,
  Dice5,
  Film as FilmIcon,
  Heart,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Shuffle,
  ThumbsDown,
  Trash2,
  X,
} from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import './under.css';

import { useModalBackHandler } from '@/hooks/useModalBackHandler';

import {
  deleteFavorite,
  deleteFavorites,
  deletePlayRecords,
  saveFavorite,
} from '@/lib/db.client';
import {
  code,
  compact,
  Film,
  finished,
  identity,
  keyOf,
  progress,
} from '@/lib/under';
import { processImageUrl } from '@/lib/utils';
import { useLongPress } from '@/hooks/useLongPress';

import ImageViewer from '@/components/ImageViewer';
import MobileActionSheet, { ActionItem } from '@/components/MobileActionSheet';
import PageLayout from '@/components/PageLayout';

import { useLibrary } from './useLibrary';

function when(t: number) {
  if (!t) return '';
  const min = Math.floor((Date.now() - t) / 60000);
  return min < 0 || min >= 2880
    ? new Date(t).toLocaleDateString('zh-CN')
    : min < 1
    ? '刚刚'
    : min < 60
    ? min + ' 分钟前'
    : min < 1440
    ? Math.floor(min / 60) + ' 小时前'
    : '昨天';
}

function Poster({ film, showHoverPlay }: { film: Film; showHoverPlay?: boolean }) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    const el = imgRef.current;
    setLoaded(Boolean(el && el.complete && el.naturalWidth > 0));
  }, [film.cover]);

  return (
    <>
      <Play size={22} aria-hidden='true' className='um-cover-fallback' />
      {film.cover && !failed && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imgRef}
          key={film.cover}
          loading='lazy'
          decoding='async'
          draggable={false}
          referrerPolicy='no-referrer'
          src={processImageUrl(film.cover)}
          alt=''
          data-loaded={loaded ? 'true' : undefined}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      )}
      {showHoverPlay && (
        <span className='um-cover-play' aria-hidden='true'>
          <Play size={18} fill='currentColor' />
        </span>
      )}
    </>
  );
}

function LibraryCard({
  children,
  isResume,
  onHold,
}: {
  children: ReactNode;
  isResume?: boolean;
  onHold?: () => void;
}) {
  const held = useRef(false);
  const press = useLongPress({
    onLongPress: () => {
      held.current = true;
      onHold?.();
    },
  });
  const className = isResume ? 'um-card um-resume' : 'um-card';
  if (!onHold) return <article className={className}>{children}</article>;
  return (
    <article
      className={className}
      {...press}
      onTouchStart={(e) => {
        held.current = false;
        if (e.touches.length === 1) press.onTouchStart(e);
        else press.onTouchEnd(e);
      }}
      onTouchCancel={press.onTouchEnd}
      onClickCapture={(e) => {
        if (!held.current) return;
        held.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest('[data-button]')) return;
        e.preventDefault();
        if (!held.current) onHold();
      }}
    >
      {children}
    </article>
  );
}

function LibraryRow({ children }: { children: ReactNode }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const start = useRef<{ id: number; x: number; left: number } | null>(null);
  const dragged = useRef(false);
  const [edges, setEdges] = useState({ left: false, right: false });

  const syncEdges = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    const left = row.scrollLeft > 2;
    const right = row.scrollWidth - (row.scrollLeft + row.clientWidth) > 2;
    setEdges((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right }
    );
  }, []);

  useEffect(() => {
    syncEdges();
    window.addEventListener('resize', syncEdges);
    const row = rowRef.current;
    let observer: ResizeObserver | undefined;
    if (row && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(syncEdges);
      observer.observe(row);
    }
    return () => {
      window.removeEventListener('resize', syncEdges);
      observer?.disconnect();
    };
  }, [children, syncEdges]);

  function step(direction: -1 | 1) {
    const row = rowRef.current;
    if (!row) return;
    const distance = Math.max(240, Math.floor(row.clientWidth * 0.82));
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (typeof row.scrollBy === 'function') {
      row.scrollBy({
        left: direction * distance,
        behavior: reduced ? 'auto' : 'smooth',
      });
    } else {
      row.scrollLeft += direction * distance;
    }
    syncEdges();
  }

  function endDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (start.current?.id !== e.pointerId) return;
    start.current = null;
    delete e.currentTarget.dataset.dragging;
    syncEdges();
  }

  const scrollable = edges.left || edges.right;

  return (
    <div
      className='um-row-wrap'
      data-fade-left={edges.left ? 'true' : undefined}
      data-fade-right={edges.right ? 'true' : undefined}
      onMouseEnter={syncEdges}
    >
      <div
        ref={rowRef}
        className='um-row'
        data-scrollable={scrollable ? 'true' : undefined}
        onScroll={syncEdges}
        onPointerDown={(e) => {
          dragged.current = false;
          if (e.pointerType !== 'mouse' || e.button !== 0) return;
          const row = e.currentTarget;
          if (row.scrollWidth <= row.clientWidth) return;
          start.current = {
            id: e.pointerId,
            x: e.clientX,
            left: row.scrollLeft,
          };
        }}
        onPointerMove={(e) => {
          const origin = start.current;
          if (!origin || origin.id !== e.pointerId) return;
          const dx = e.clientX - origin.x;
          const row = e.currentTarget;
          // 超过阈值再捕获指针，避免普通点击被重定向到容器。
          if (!dragged.current) {
            if (Math.abs(dx) < 6) return;
            row.setPointerCapture(e.pointerId);
            row.dataset.dragging = 'true';
            dragged.current = true;
          }
          row.scrollLeft = origin.left - dx;
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onPointerLeave={endDrag}
        onClickCapture={(e) => {
          if (!dragged.current || e.detail === 0) return;
          dragged.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {children}
      </div>
      {edges.left && (
        <button
          type='button'
          className='um-row-step um-row-prev'
          aria-label='向左滚动'
          onClick={() => step(-1)}
        >
          <ChevronLeft size={20} aria-hidden='true' />
        </button>
      )}
      {edges.right && (
        <button
          type='button'
          className='um-row-step um-row-next'
          aria-label='向右滚动'
          onClick={() => step(1)}
        >
          <ChevronRight size={20} aria-hidden='true' />
        </button>
      )}
    </div>
  );
}

function Shelf({
  name,
  action,
  className,
  children,
}: {
  name: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={className}>
      <div className='um-heading'>
        <h2>{name}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function SkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div className='um-grid' aria-label='正在加载'>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className='um-skeleton' aria-hidden='true'>
          <div className='um-placeholder' />
          <div className='um-skel-line' />
          <div className='um-skel-line um-skel-short' />
          <div className='um-skel-meta' />
        </div>
      ))}
    </div>
  );
}

function Empty({
  busy,
  text = '暂时没有内容',
  action,
}: {
  busy: boolean;
  text?: string;
  action?: ReactNode;
}) {
  return busy ? (
    <SkeletonGrid count={6} />
  ) : (
    <div className='um-state-card'>
      <FilmIcon size={22} aria-hidden='true' />
      <p className='um-note'>{text}</p>
      {action}
    </div>
  );
}

type QuickTarget = {
  film: Film;
  list: Film[];
  kind: string;
};

type SearchSort = 'match' | 'latest' | 'sources';

export default function UnderLibrary() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('um-active');
    const preventZoom = (e: Event) => e.preventDefault();
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    };
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        ['+', '=', '-', '_', '0'].includes(e.key)
      ) {
        e.preventDefault();
      }
    };
    const syncVisualViewport = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      const top = Math.max(0, Math.round(vv.offsetTop));
      const height = Math.max(240, Math.round(vv.height));
      root.style.setProperty('--um-vv-top', `${top}px`);
      root.style.setProperty('--um-vv-height', `${height}px`);
      root.classList.toggle('um-vv-shifted', top > 0);
    };
    syncVisualViewport();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncVisualViewport);
    vv?.addEventListener('scroll', syncVisualViewport);
    window.addEventListener('resize', syncVisualViewport);
    document.addEventListener('wheel', onWheel, { passive: false });
    document.addEventListener('keydown', onKey);
    document.addEventListener('gesturestart', preventZoom, { passive: false });
    return () => {
      root.classList.remove('um-active', 'um-vv-shifted');
      root.style.removeProperty('--um-vv-top');
      root.style.removeProperty('--um-vv-height');
      vv?.removeEventListener('resize', syncVisualViewport);
      vv?.removeEventListener('scroll', syncVisualViewport);
      window.removeEventListener('resize', syncVisualViewport);
      document.removeEventListener('wheel', onWheel);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('gesturestart', preventZoom);
    };
  }, []);

  const router = useRouter(),
    params = useSearchParams();
  const lib = useLibrary(params.get('q') || '');
  const {
    view: { q, round, limit },
    prefs,
    change,
    watched,
    saved,
    loading,
    searching,
    records,
    stars,
  } = lib;
  const [quick, setQuick] = useState<QuickTarget | null>(null);
  const [coverPreview, setCoverPreview] = useState<{
    url: string;
    title: string;
  } | null>(null);
  const removeRecord = (f: Film) =>
    deletePlayRecords([keyOf(f)]).catch(() => say('移除失败'));
  const [input, setInput] = useState(''),
    [focus, setFocus] = useState(false),
    [activeSuggest, setActiveSuggest] = useState(-1);
  const [panel, setPanel] = useState(''),
    [filter, setFilter] = useState(''),
    [selection, select] = useState<string[]>([]),
    [selectMode, setSelectMode] = useState(false),
    [confirmingRemove, setConfirmingRemove] = useState(false),
    [sources, setSources] = useState<Film[]>([]);
  const [message, say] = useState(''),
    [count, setCount] = useState(36);
  const [searchSort, setSearchSort] = useState<SearchSort>('match'),
    [sourceFilter, setSourceFilter] = useState('');
  const [pendingFav, setPendingFav] = useState<Record<string, boolean>>({});
  const [optimisticFav, setOptimisticFav] = useState<Record<string, boolean>>(
    {}
  );
  const [showTop, setShowTop] = useState(false);
  const [barHeight, setBarHeight] = useState(0);

  const searchBarRef = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const dismissClickGuardRef = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null),
    trigger = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setInput(q);
    setCount(36);
    setSearchSort('match');
    setSourceFilter('');
  }, [q]);

  useEffect(() => {
    setActiveSuggest(-1);
  }, [input, focus]);

  useEffect(() => {
    setOptimisticFav({});
    setPendingFav({});
  }, [stars]);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => say(''), 2200);
    return () => clearTimeout(t);
  }, [message]);

  useEffect(() => {
    const onScroll = () => {
      const y = document.body.scrollTop || window.scrollY;
      setShowTop(y > 560);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    document.body.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.body.removeEventListener('scroll', onScroll);
    };
  }, []);

  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if (
        e.key !== '/' ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        panel ||
        quick ||
        coverPreview
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      searchInput.current?.focus();
      searchInput.current?.select();
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [panel, quick, coverPreview]);

  useEffect(() => {
    if (q || lib.failure || !trigger.current || loading) return;
    if (!('IntersectionObserver' in window)) {
      lib.activate();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          lib.activate();
          io.disconnect();
        }
      },
      { rootMargin: '350px' }
    );
    io.observe(trigger.current);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, loading, lib.failure]);

  useEffect(() => {
    if (!focus) return;
    const sync = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      const root = document.documentElement;
      const top = Math.max(0, Math.round(vv.offsetTop));
      const height = Math.max(240, Math.round(vv.height));
      root.style.setProperty('--um-vv-top', `${top}px`);
      root.style.setProperty('--um-vv-height', `${height}px`);
      root.classList.toggle('um-vv-shifted', top > 0);
    };
    sync();
    const t1 = window.setTimeout(sync, 120);
    const t2 = window.setTimeout(sync, 320);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [focus]);

  function dismissSearch(guardClick = false) {
    if (guardClick) {
      dismissClickGuardRef.current = Date.now() + 450;
    }
    setFocus(false);
    setActiveSuggest(-1);
    searchInput.current?.blur();
  }

  function open(name: string, films: Film[] = []) {
    setFocus(false);
    setActiveSuggest(-1);
    searchInput.current?.blur();
    setQuick(null);
    setSources(films);
    setPanel(name);
    select([]);
    setSelectMode(false);
    setConfirmingRemove(false);
    setFilter('');
    dialog.current?.showModal();
  }

  function close() {
    dialog.current?.close();
    setPanel('');
    setSelectMode(false);
    setConfirmingRemove(false);
  }

  useModalBackHandler(focus, () => dismissSearch(false));
  useModalBackHandler(Boolean(panel), close);
  useModalBackHandler(
    Boolean(panel) && confirmingRemove && selection.length > 0,
    () => setConfirmingRemove(false)
  );

  function openCover(f: Film) {
    if (!f.cover) return;
    setQuick(null);
    setCoverPreview({
      url: f.cover,
      title: f.title,
    });
  }

  function search(term: string) {
    close();
    setQuick(null);
    setCoverPreview(null);
    setInput(term);
    setFocus(false);
    setActiveSuggest(-1);
    searchInput.current?.blur();
    lib.search(term);
  }

  function play(f: Film) {
    const args = new URLSearchParams({
      special: '1',
      source: f.source,
      id: f.id,
      title: f.title,
    });
    const chart = lib.view.charts;
    if (chart && [...chart.popular, ...chart.recent].some((g) => g.includes(f)))
      args.set('chart', code(f.title));
    if (f.year && f.year !== 'unknown') args.set('year', f.year);
    const record = records[keyOf(f)];
    if (record?.index) args.set('episode', String(record.index));
    lib.save(f);
    close();
    setQuick(null);
    router.push('/play?' + args);
  }

  function isStarred(f: Film) {
    const k = keyOf(f);
    if (Object.prototype.hasOwnProperty.call(optimisticFav, k)) {
      return optimisticFav[k];
    }
    return Boolean(stars[k]);
  }

  async function favorite(f: Film) {
    const k = keyOf(f);
    if (pendingFav[k]) return;
    const currentlyFav = isStarred(f);
    setPendingFav((prev) => ({ ...prev, [k]: true }));
    setOptimisticFav((prev) => ({ ...prev, [k]: !currentlyFav }));
    try {
      if (currentlyFav) {
        await deleteFavorite(f.source, f.id);
        say('已取消收藏');
      } else {
        lib.remember(f);
        await saveFavorite(f.source, f.id, {
          title: f.title,
          source_name: f.source_name,
          cover: f.cover,
          year: f.year,
          total_episodes: f.total_episodes,
          search_title: f.title,
          save_time: Date.now(),
          origin: 'vod',
        });
        say('已加入收藏');
      }
    } catch {
      setOptimisticFav((prev) => {
        const next = { ...prev };
        delete next[k];
        return next;
      });
      say('收藏同步失败，请重试');
    } finally {
      setPendingFav((prev) => {
        const next = { ...prev };
        delete next[k];
        return next;
      });
    }
  }

  async function copyCode(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      say('番号已复制');
    } catch {
      say('复制失败');
    }
  }

  async function confirmRemove() {
    if (!selection.length) return;
    const total = selection.length;
    try {
      await (panel === '我的收藏' ? deleteFavorites : deletePlayRecords)(
        selection
      );
      select([]);
      setConfirmingRemove(false);
      setSelectMode(false);
      say(`已移除 ${total} 项`);
    } catch {
      setConfirmingRemove(false);
      say('移除失败，请重试');
    }
  }

  function toggleSelection(k: string) {
    setConfirmingRemove(false);
    select((prev) =>
      prev.includes(k) ? prev.filter((item) => item !== k) : [...prev, k]
    );
  }

  function scrollToTop() {
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior = reduced ? 'auto' : 'smooth';
    window.scrollTo?.({ top: 0, behavior });
    if (document.body.scrollTop > 0) {
      document.body.scrollTo?.({ top: 0, behavior });
    }
  }

  function card(list: Film[], kind = '') {
    const f = list.find((x) => records[keyOf(x)]) || list[0];
    const favFilm = list.find((x) => isStarred(x));
    const favTarget = favFilm || f;
    const favKey = keyOf(favTarget);
    const id = code(f.title);
    const rec = records[keyOf(f)];
    const p = kind === 'resume' ? progress(f) : rec ? progress({ ...f, ...rec }) : 0;
    const watchedDone = kind !== 'resume' && rec ? finished({ ...f, ...rec }) : false;
    const totalEpisodes = rec?.total_episodes || f.total_episodes || 1;
    const currentEpisode = rec?.index || f.index || 0;
    const showProgressBar = kind === 'resume' || (p > 0 && !watchedDone);
    const showSourceLabel =
      list.length === 1 &&
      Boolean(f.source_name) &&
      kind !== 'resume' &&
      kind !== 'latest' &&
      kind !== 'pick' &&
      !(id && kind === 'hit');

    return (
      <LibraryCard
        key={keyOf(f)}
        isResume={kind === 'resume'}
        onHold={() => setQuick({ film: f, list, kind })}
      >
        <button
          className='um-cover'
          onClick={() => play(f)}
          aria-label={'播放 ' + f.title}
        >
          <Poster film={f} showHoverPlay />
          {f.duration && <small>{f.duration}</small>}
          {kind === 'resume' && totalEpisodes > 1 && currentEpisode > 0 && (
            <span className='um-cover-tag'>第 {currentEpisode} 集</span>
          )}
          {kind !== 'resume' && watchedDone && (
            <span className='um-cover-tag um-cover-done'>已看完</span>
          )}
          {kind !== 'resume' && !watchedDone && p > 0 && (
            <span className='um-cover-tag'>已看 {p}%</span>
          )}
          {showProgressBar && (
            <span className='um-progress' aria-hidden='true'>
              <i style={{ width: p + '%' }} />
            </span>
          )}
        </button>
        <button
          data-button
          className={'um-star' + (favFilm ? ' um-on' : '')}
          aria-label={favFilm ? '取消收藏' : '收藏'}
          aria-pressed={Boolean(favFilm)}
          disabled={Boolean(pendingFav[favKey])}
          onClick={() => favorite(favTarget)}
        >
          <Heart size={18} fill={favFilm ? 'currentColor' : 'none'} />
        </button>
        {list.length > 1 && (
          <button
            data-button
            className='um-sources'
            onClick={() => open('选择片源', list)}
          >
            {list.length} 个片源
          </button>
        )}
        <button className='um-title' title={f.title} onClick={() => play(f)}>
          {f.title}
        </button>
        <div className={'um-meta' + (showSourceLabel ? ' um-meta-sourced' : '')}>
          {id && (
            <span className='um-code-group'>
              <button
                data-button
                className='um-id'
                title={id}
                onClick={() => search(id)}
              >
                <span>{id}</span>
              </button>
              <button
                data-button
                className='um-copy'
                aria-label='复制番号'
                onClick={() => copyCode(id)}
              >
                <Copy size={14} />
              </button>
            </span>
          )}
          {kind === 'latest' && <time>{when(list[0].updated)}</time>}
          {kind === 'resume' && (
            <>
              <span className='um-pct'>{p}%</span>
              <button
                className='um-end'
                data-button
                aria-label='移除播放记录'
                onClick={() => removeRecord(f)}
              >
                <X size={17} />
              </button>
            </>
          )}
          {kind === 'pick' && (
            <button
              data-button
              className='um-end'
              aria-label='不感兴趣'
              title='不感兴趣'
              onClick={() => {
                change({
                  hidden: [identity(f), ...prefs.hidden].slice(0, 150),
                });
                say('已减少此类推荐');
              }}
            >
              <ThumbsDown size={16} />
            </button>
          )}
          {id && kind === 'hit' && (
            <button
              data-button
              className='um-end'
              onClick={() => search(id.split('-')[0])}
            >
              同系列
            </button>
          )}
          {showSourceLabel && (
            <span className='um-source-tag' title={f.source_name}>
              {f.source_name}
            </span>
          )}
        </div>
      </LibraryCard>
    );
  }

  const resume = watched.filter((f) => !finished(f));
  const fullManaged = panel === '我的收藏' ? saved : watched;
  const managed = fullManaged.filter((f) =>
    compact(f.title).includes(compact(filter))
  );
  const picking = selectMode;

  const suggestions =
    focus && input.trim()
      ? Array.from(
          new Set(
            [...saved, ...watched, ...lib.pool.map((x) => x[0])]
              .filter((f) => compact(f.title).includes(compact(input)))
              .map((f) => f.title)
          )
        ).slice(0, 5)
      : [];
  const suggestItems = input.trim() ? suggestions : prefs.history.slice(0, 6);

  const sourceOptions = useMemo(() => {
    const counts = new Map<string, { key: string; name: string; count: number }>();
    for (const group of lib.hits) {
      const seenInGroup = new Set<string>();
      for (const f of group) {
        if (seenInGroup.has(f.source)) continue;
        seenInGroup.add(f.source);
        const existing = counts.get(f.source);
        if (existing) existing.count += 1;
        else {
          counts.set(f.source, {
            key: f.source,
            name: f.source_name || f.source,
            count: 1,
          });
        }
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [lib.hits]);

  const filteredHits = useMemo(() => {
    const base = sourceFilter
      ? lib.hits.filter((g) => g.some((f) => f.source === sourceFilter))
      : lib.hits;
    if (searchSort === 'latest') {
      return base
        .slice()
        .sort(
          (a, b) =>
            Math.max(...b.map((x) => x.updated || 0)) -
            Math.max(...a.map((x) => x.updated || 0))
        );
    }
    if (searchSort === 'sources') {
      return base.slice().sort((a, b) => b.length - a.length);
    }
    return base;
  }, [lib.hits, sourceFilter, searchSort]);

  const quickActions = useMemo<ActionItem[]>(() => {
    if (!quick) return [];
    const { film, list, kind } = quick;
    const favFilm = list.find((x) => isStarred(x));
    const id = code(film.title);
    const items: ActionItem[] = [];
    if (kind !== 'resume') {
      items.push({
        id: 'play',
        label: '立即播放',
        color: 'primary',
        icon: <Play size={20} />,
        onClick: () => play(film),
      });
    }
    if (film.cover) {
      items.push({
        id: 'cover',
        label: '查看封面',
        icon: <ImageIcon size={20} />,
        onClick: () => openCover(film),
      });
    }
    items.push({
      id: 'favorite',
      label: favFilm ? '取消收藏' : '添加收藏',
      icon: <Heart size={20} fill={favFilm ? 'currentColor' : 'none'} />,
      onClick: () => favorite(favFilm || film),
    });
    if (list.length > 1) {
      items.push({
        id: 'sources',
        label: `选择片源（${list.length} 个）`,
        icon: <Layers size={20} />,
        onClick: () => open('选择片源', list),
      });
    }
    if (id) {
      items.push({
        id: 'copy-code',
        label: `复制番号 ${id}`,
        icon: <Copy size={20} />,
        onClick: () => copyCode(id),
      });
      items.push({
        id: 'series',
        label: `搜同系列 ${id.split('-')[0]}`,
        icon: <Search size={20} />,
        onClick: () => search(id.split('-')[0]),
      });
    }
    if (kind === 'pick') {
      items.push({
        id: 'dislike',
        label: '不感兴趣',
        icon: <ThumbsDown size={20} />,
        onClick: () => {
          change({
            hidden: [identity(film), ...prefs.hidden].slice(0, 150),
          });
          say('已减少此类推荐');
        },
      });
    }
    if (kind === 'resume') {
      items.push({
        id: 'remove',
        label: '删除记录',
        color: 'danger',
        icon: <Trash2 size={20} />,
        onClick: () => removeRecord(film),
      });
    }
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quick, stars, optimisticFav, prefs.hidden]);

  const searchCodePrefix = q ? code(q).split('-')[0] : '';
  const canSearchSeriesFallback =
    Boolean(searchCodePrefix) &&
    compact(searchCodePrefix) !== compact(q);

  const searchRatio =
    lib.searchProgress.total > 0
      ? Math.round((100 * lib.searchProgress.done) / lib.searchProgress.total)
      : 0;

  return (
    <PageLayout
      activePath='/under'
      headerAction={
        <button
          className='app-icon-button um-header-fav'
          onClick={() => open('我的收藏')}
          aria-label='我的收藏'
          aria-haspopup='dialog'
          title={saved.length ? `我的收藏（${saved.length}）` : '我的收藏'}
        >
          <Heart size={20} aria-hidden='true' />
          {saved.length > 0 && (
            <span className='um-count-badge' aria-hidden='true'>
              {saved.length > 99 ? '99+' : saved.length}
            </span>
          )}
        </button>
      }
    >
      <div
        className='um'
        onClickCapture={(e) => {
          if (Date.now() < dismissClickGuardRef.current) {
            if (
              !(e.target as Element).closest('.um-bar, .um-search-backdrop')
            ) {
              dismissClickGuardRef.current = 0;
              e.preventDefault();
              e.stopPropagation();
            }
          }
        }}
        onContextMenuCapture={(e) => {
          if ((e.target as Element).closest('.um-card, .um-item'))
            e.preventDefault();
        }}
      >
        {focus && (
          <div
            className='um-search-backdrop'
            aria-hidden='true'
            onTouchStart={() => {
              dismissClickGuardRef.current = Date.now() + 450;
            }}
            onMouseDown={(e) => {
              e.preventDefault();
              dismissClickGuardRef.current = Date.now() + 450;
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              dismissClickGuardRef.current = 0;
              dismissSearch(false);
            }}
          />
        )}
        {focus && barHeight > 0 && (
          <div
            className='um-bar-placeholder'
            style={{ height: barHeight }}
            aria-hidden='true'
          />
        )}
        <div
          ref={searchBarRef}
          className={'um-bar' + (focus ? ' um-bar-focused' : '')}
        >
          <form
            role='search'
            onSubmit={(e) => {
              e.preventDefault();
              search(input.trim());
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false);
            }}
          >
            <Search size={19} aria-hidden='true' />
            <input
              ref={searchInput}
              aria-label='搜索专区'
              placeholder='搜索影片、番号或关键词'
              maxLength={100}
              autoComplete='off'
              type='text'
              value={input}
              onFocus={() => {
                if (searchBarRef.current) {
                  setBarHeight(searchBarRef.current.offsetHeight);
                }
                setFocus(true);
              }}
              onChange={(e) => {
                setInput(e.target.value);
                setFocus(true);
                if (!e.target.value && q) search('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setFocus(false);
                  setActiveSuggest(-1);
                } else if (e.key === 'ArrowDown' && suggestItems.length > 0) {
                  e.preventDefault();
                  setFocus(true);
                  setActiveSuggest((i) => (i + 1) % suggestItems.length);
                } else if (e.key === 'ArrowUp' && suggestItems.length > 0) {
                  e.preventDefault();
                  setFocus(true);
                  setActiveSuggest((i) =>
                    i <= 0 ? suggestItems.length - 1 : i - 1
                  );
                } else if (
                  e.key === 'Enter' &&
                  focus &&
                  activeSuggest >= 0 &&
                  suggestItems[activeSuggest]
                ) {
                  e.preventDefault();
                  search(suggestItems[activeSuggest]);
                }
              }}
            />
            {!focus && !input && !q && (
              <kbd className='um-kbd' aria-hidden='true'>
                /
              </kbd>
            )}
            {(q || input) && (
              <button
                type='button'
                aria-label='清空搜索'
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => search('')}
              >
                <X size={18} />
              </button>
            )}
            <button type='submit' className='um-submit'>
              搜索
            </button>
            {focus && (
              <div className='um-suggest'>
                {!input && (
                  <div className='um-heading'>
                    <strong>最近搜索</strong>
                    {prefs.history.length > 0 && (
                      <button
                        type='button'
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => change({ history: [] })}
                      >
                        清空
                      </button>
                    )}
                  </div>
                )}
                {!input && prefs.history.length === 0 && (
                  <p className='um-suggest-empty'>暂无搜索记录</p>
                )}
                {suggestItems.map((t, idx) => (
                  <div
                    className={
                      'um-suggestion' +
                      (idx === activeSuggest ? ' um-suggestion-active' : '')
                    }
                    key={t}
                  >
                    <button
                      type='button'
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveSuggest(idx)}
                      onClick={() => search(t)}
                    >
                      <Clock3 size={14} />
                      <span>{t}</span>
                    </button>
                    {!input && (
                      <button
                        type='button'
                        className='um-delete-search'
                        aria-label={'删除搜索记录：' + t}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          searchInput.current?.focus({ preventScroll: true });
                          change({
                            history: prefs.history.filter((x) => x !== t),
                          });
                        }}
                      >
                        <X size={16} aria-hidden='true' />
                      </button>
                    )}
                  </div>
                ))}
                {!input && (
                  <label onMouseDown={(e) => e.preventDefault()}>
                    <input
                      type='checkbox'
                      checked={prefs.remember}
                      onChange={(e) => change({ remember: e.target.checked })}
                    />
                    在此设备记录专区搜索
                  </label>
                )}
                {input && !suggestions.length && (
                  <p className='um-suggest-empty'>按回车搜索全部专区片源</p>
                )}
              </div>
            )}
          </form>
        </div>
        {lib.failure ? (
          <div className='um-state-card'>
            <AlertCircle size={24} aria-hidden='true' />
            <p className='um-note'>{lib.failure}</p>
            <button
              type='button'
              className='um-primary-btn'
              onClick={lib.retry}
            >
              重试
            </button>
          </div>
        ) : q ? (
          <Shelf
            name={`搜索结果 · ${
              sourceFilter
                ? `${filteredHits.length}/${lib.hits.length}`
                : lib.hits.length
            }`}
            action={<button onClick={() => search('')}>返回片库</button>}
          >
            {searching && (
              <div className='um-search-status' role='status'>
                <div className='um-search-status-row'>
                  <Loader2 size={16} className='um-spin' aria-hidden='true' />
                  <span>
                    {lib.searchProgress.total > 0
                      ? `正在检索专区片源（${lib.searchProgress.done}/${lib.searchProgress.total}）…`
                      : '正在检索专区片源…'}
                  </span>
                </div>
                {lib.searchProgress.total > 0 && (
                  <div className='um-search-progress' aria-hidden='true'>
                    <span style={{ width: Math.max(8, searchRatio) + '%' }} />
                  </div>
                )}
              </div>
            )}
            {lib.partial && !searching && (
              <div className='um-partial-banner'>
                <span>
                  {lib.failedCount > 0
                    ? `有 ${lib.failedCount} 个片源未响应`
                    : '部分片源未响应'}
                </span>
                <button type='button' onClick={lib.retrySearch}>
                  <RefreshCw size={14} aria-hidden='true' />
                  重新检索
                </button>
              </div>
            )}
            {lib.hits.length > 0 && (
              <div className='um-filter-bar'>
                <div className='um-filter-group' role='group' aria-label='排序方式'>
                  {(
                    [
                      ['match', '综合匹配'],
                      ['latest', '最近更新'],
                      ['sources', '多源优先'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type='button'
                      className={
                        'um-chip' + (searchSort === key ? ' um-chip-on' : '')
                      }
                      aria-pressed={searchSort === key}
                      onClick={() => {
                        setSearchSort(key);
                        setCount(36);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {sourceOptions.length > 1 && (
                  <div
                    className='um-filter-group'
                    role='group'
                    aria-label='按片源筛选'
                  >
                    <button
                      type='button'
                      className={
                        'um-chip' + (!sourceFilter ? ' um-chip-on' : '')
                      }
                      aria-pressed={!sourceFilter}
                      onClick={() => {
                        setSourceFilter('');
                        setCount(36);
                      }}
                    >
                      全部片源
                    </button>
                    {sourceOptions.map((opt) => (
                      <button
                        key={opt.key}
                        type='button'
                        className={
                          'um-chip' +
                          (sourceFilter === opt.key ? ' um-chip-on' : '')
                        }
                        aria-pressed={sourceFilter === opt.key}
                        onClick={() => {
                          setSourceFilter(
                            sourceFilter === opt.key ? '' : opt.key
                          );
                          setCount(36);
                        }}
                      >
                        {`${opt.name} (${opt.count})`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {searching && !filteredHits.length ? (
              <SkeletonGrid count={6} />
            ) : (
              <div className='um-grid um-results' key={q}>
                {filteredHits.slice(0, count).map((g) => card(g, 'hit'))}
              </div>
            )}
            {!searching && !filteredHits.length && (
              <div className='um-state-card'>
                <Search size={22} aria-hidden='true' />
                <p className='um-note'>
                  {sourceFilter
                    ? '当前片源下没有匹配内容'
                    : '没有找到匹配内容，试试缩短关键词。'}
                </p>
                <div className='um-state-actions'>
                  {sourceFilter ? (
                    <button
                      type='button'
                      className='um-primary-btn'
                      onClick={() => setSourceFilter('')}
                    >
                      查看全部片源
                    </button>
                  ) : (
                    <>
                      {canSearchSeriesFallback && (
                        <button
                          type='button'
                          className='um-primary-btn'
                          onClick={() => search(searchCodePrefix)}
                        >
                          搜同系列 {searchCodePrefix}
                        </button>
                      )}
                      <button type='button' onClick={() => search('')}>
                        返回片库
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
            {filteredHits.length > count && (
              <button
                className='um-more'
                onClick={() => setCount(count + 36)}
              >
                加载更多（还有 {filteredHits.length - count} 部）
              </button>
            )}
          </Shelf>
        ) : (
          <>
            {watched.length > 0 && (
              <Shelf
                name='继续观看'
                action={
                  <button onClick={() => open('观看记录')}>
                    全部记录与管理
                  </button>
                }
              >
                {resume.length ? (
                  <LibraryRow>
                    {resume.slice(0, 24).map((f) => card([f], 'resume'))}
                  </LibraryRow>
                ) : (
                  <p className='um-note'>最近观看的内容已看完</p>
                )}
              </Shelf>
            )}
            {(['popular', 'recent'] as const).map((chart) => {
              const groups = lib.view.charts?.[chart]?.filter(
                (group) =>
                  !group.some((f) => prefs.hidden.includes(identity(f)))
              );
              if (!groups?.length) return null;
              return (
                <Shelf
                  key={chart}
                  className='um-fade-in'
                  name={chart === 'popular' ? '人气精选' : '近期热门'}
                >
                  <LibraryRow>{groups.map((g) => card(g, 'chart'))}</LibraryRow>
                </Shelf>
              );
            })}
            <Shelf
              name='为你推荐'
              action={
                <button onClick={lib.nextPicks}>
                  <RefreshCw size={16} />
                  换一批
                </button>
              }
            >
              {lib.recommended.length ? (
                <div className='um-grid um-fade-in' key={round}>
                  {lib.recommended.map((g) => card(g, 'pick'))}
                </div>
              ) : (
                <Empty busy={loading} text='暂无新推荐，试试随机探索' />
              )}
            </Shelf>
            <Shelf
              name='最近更新'
              action={
                <button disabled={loading} onClick={lib.nextLatest}>
                  <RefreshCw
                    size={16}
                    className={loading ? 'um-spin' : undefined}
                  />
                  {loading ? '加载中…' : '换一批'}
                </button>
              }
            >
              {lib.fresh.length ? (
                <div
                  className={
                    'um-grid um-fade-in' + (loading ? ' um-busy' : '')
                  }
                  key={`${limit}-${keyOf(lib.fresh[0][0])}`}
                >
                  {lib.fresh.map((g) => card(g, 'latest'))}
                </div>
              ) : (
                <Empty busy={loading} text='暂未获取到更新' />
              )}
            </Shelf>
            <div ref={trigger} className='um-explore'>
              <Shelf
                name='随机探索'
                action={
                  <div className='um-actions'>
                    {lib.explore.length > 0 && (
                      <button
                        onClick={() =>
                          play(
                            lib.explore[
                              Math.floor(Math.random() * lib.explore.length)
                            ][0]
                          )
                        }
                      >
                        <Dice5 size={17} />
                        随便看一部
                      </button>
                    )}
                    <button disabled={lib.rolling} onClick={lib.reroll}>
                      {lib.rolling ? (
                        <Loader2 size={17} className='um-spin' />
                      ) : (
                        <Shuffle size={17} />
                      )}
                      {lib.rolling ? '探索中…' : '换一批'}
                    </button>
                  </div>
                }
              >
                {lib.explore.length ? (
                  <div
                    className={
                      'um-grid um-fade-in' + (lib.rolling ? ' um-busy' : '')
                    }
                    key={keyOf(lib.explore[0][0])}
                  >
                    {lib.explore.map((g) => card(g))}
                  </div>
                ) : (
                  <Empty
                    busy={lib.rolling || loading}
                    text='这批没有新内容，换一批试试'
                  />
                )}
              </Shelf>
            </div>
          </>
        )}
        {showTop && !panel && !quick && !coverPreview && !focus && (
          <button
            type='button'
            className='um-back-top'
            aria-label='回到顶部'
            title='回到顶部'
            onClick={scrollToTop}
          >
            <ArrowUp size={20} aria-hidden='true' />
          </button>
        )}
        {quick && (
          <MobileActionSheet
            isOpen
            surface='app'
            posterAspect='landscape'
            poster={
              quick.film.cover ? processImageUrl(quick.film.cover) : undefined
            }
            sourceName={quick.film.source_name}
            title={quick.film.title}
            description={
              quick.kind === 'resume'
                ? `已观看 ${progress(quick.film)}%`
                : [
                    code(quick.film.title),
                    quick.film.duration,
                    quick.list.length > 1
                      ? `${quick.list.length} 个片源`
                      : quick.film.category,
                  ]
                    .filter(Boolean)
                    .join(' · ') || '快捷操作'
            }
            onPosterClick={
              quick.film.cover ? () => openCover(quick.film) : undefined
            }
            onClose={() => setQuick(null)}
            actions={quickActions}
          />
        )}
        {coverPreview && (
          <ImageViewer
            isOpen
            onClose={() => setCoverPreview(null)}
            imageUrl={coverPreview.url}
            alt={coverPreview.title}
            disableContextMenu
          />
        )}
        <dialog
          ref={dialog}
          className={
            panel === '我的收藏' || panel === '观看记录'
              ? 'um-manage-dialog'
              : panel === '选择片源'
              ? 'um-source-dialog'
              : undefined
          }
          aria-label={panel}
          onCancel={close}
          onClick={(e) => {
            if (e.target === dialog.current) close();
          }}
        >
          {panel && (
            <div className='um-panel'>
              <div className='um-heading'>
                <h2>
                  {panel}
                  {(panel === '我的收藏' || panel === '观看记录') && (
                    <span className='um-pill-count'>
                      {filter
                        ? `${managed.length}/${fullManaged.length}`
                        : fullManaged.length}
                    </span>
                  )}
                </h2>
                <div className='um-panel-actions'>
                  {(panel === '我的收藏' || panel === '观看记录') &&
                    (fullManaged.length > 0 || selectMode) && (
                      <button
                        type='button'
                        className={
                          'um-manage-toggle' + (selectMode ? ' um-on' : '')
                        }
                        onClick={() => {
                          setConfirmingRemove(false);
                          setSelectMode((on) => {
                            if (on) select([]);
                            return !on;
                          });
                        }}
                      >
                        {!selectMode && (
                          <CheckSquare size={15} aria-hidden='true' />
                        )}
                        {selectMode ? '完成' : '管理'}
                      </button>
                    )}
                  <button onClick={close} aria-label='关闭'>
                    <X size={20} />
                  </button>
                </div>
              </div>
              {panel === '选择片源' ? (
                <div className='um-source-list'>
                  {sources[0]?.title && (
                    <p className='um-source-subtitle' title={sources[0].title}>
                      {sources[0].title}
                    </p>
                  )}
                  {sources.map((f) => {
                    const rec = records[keyOf(f)];
                    const recPct = rec ? progress({ ...f, ...rec }) : 0;
                    const fav = isStarred(f);
                    const meta = [
                      f.duration,
                      f.updated ? when(f.updated) : '',
                      f.category,
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <button
                        key={keyOf(f)}
                        className='um-source-option'
                        onClick={() => play(f)}
                      >
                        <Play size={16} aria-hidden='true' />
                        <span className='um-source-main'>
                          <span className='um-source-name'>
                            <span>{f.source_name}</span>
                            {rec && (
                              <span className='um-source-badge'>
                                上次观看{recPct > 0 ? ` ${recPct}%` : ''}
                              </span>
                            )}
                            {fav && (
                              <span className='um-source-badge um-source-badge-fav'>
                                已收藏
                              </span>
                            )}
                          </span>
                          {meta && (
                            <span className='um-source-sub'>{meta}</span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <>
                  <div className='um-dialog-search'>
                    <Search size={16} aria-hidden='true' />
                    <input
                      type='text'
                      placeholder={'搜索' + panel}
                      aria-label={'搜索' + panel}
                      value={filter}
                      onChange={(e) => {
                        select([]);
                        setConfirmingRemove(false);
                        setFilter(e.target.value);
                      }}
                    />
                    {filter && (
                      <button
                        type='button'
                        aria-label='清空筛选'
                        onClick={() => {
                          select([]);
                          setConfirmingRemove(false);
                          setFilter('');
                        }}
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>
                  {selectMode && (
                    <div className='um-heading um-manage-tools'>
                      <div className='um-manage-tools-left'>
                        <button
                          type='button'
                          disabled={!managed.length}
                          onClick={() => {
                            setConfirmingRemove(false);
                            if (
                              managed.length > 0 &&
                              selection.length === managed.length
                            ) {
                              select([]);
                            } else {
                              select(managed.map(keyOf));
                            }
                          }}
                        >
                          {managed.length > 0 &&
                          selection.length === managed.length
                            ? '取消全选'
                            : '全选'}
                        </button>
                        <span className='um-selected-count'>
                          已选 {selection.length} 项
                        </span>
                      </div>
                      <button
                        type='button'
                        className={
                          selection.length ? 'um-danger-link' : undefined
                        }
                        disabled={!selection.length}
                        onClick={() => setConfirmingRemove(true)}
                      >
                        <Trash2 size={16} />
                        移除 {selection.length || ''}
                      </button>
                    </div>
                  )}
                  {confirmingRemove && selection.length > 0 && (
                    <div
                      className='um-confirm-bar'
                      role='alertdialog'
                      aria-label='确认移除'
                    >
                      <span>
                        确定从{panel}移除选中的 {selection.length} 项？
                      </span>
                      <div className='um-confirm-actions'>
                        <button
                          type='button'
                          onClick={() => setConfirmingRemove(false)}
                        >
                          取消
                        </button>
                        <button
                          type='button'
                          className='um-danger-btn'
                          onClick={confirmRemove}
                        >
                          确认移除
                        </button>
                      </div>
                    </div>
                  )}
                  {!managed.length && (
                    <p className='um-note'>
                      {filter ? '没有匹配结果' : '暂无' + panel}
                    </p>
                  )}
                  <div
                    className={
                      'um-managed' + (picking ? ' um-managed-picking' : '')
                    }
                  >
                    {managed.map((f) => {
                      const k = keyOf(f);
                      const checked = selection.includes(k);
                      return (
                        <div className='um-item' key={k}>
                          {selectMode && (
                            <label
                              className={checked ? 'um-checked' : undefined}
                            >
                              <input
                                type='checkbox'
                                aria-label={'选择 ' + f.title}
                                checked={checked}
                                onChange={() => toggleSelection(k)}
                              />
                            </label>
                          )}
                          <button
                            onClick={() =>
                              picking ? toggleSelection(k) : play(f)
                            }
                            title={f.title}
                          >
                            <span className='um-cover'>
                              <Poster film={f} />
                              {panel === '观看记录' && (
                                <span
                                  className='um-progress'
                                  aria-hidden='true'
                                >
                                  <i style={{ width: progress(f) + '%' }} />
                                </span>
                              )}
                            </span>
                            <span className='um-title'>{f.title}</span>
                            {panel === '观看记录' && (
                              <span className='um-item-meta'>
                                <span>已看 {progress(f)}%</span>
                                {f.save_time ? (
                                  <time>{when(f.save_time)}</time>
                                ) : null}
                              </span>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
              {message && (
                <div className='um-message um-dialog-message' role='status'>
                  {message}
                </div>
              )}
            </div>
          )}
        </dialog>
        {message && !panel && (
          <div className='um-message' role='status'>
            {message}
          </div>
        )}
      </div>
    </PageLayout>
  );
}
