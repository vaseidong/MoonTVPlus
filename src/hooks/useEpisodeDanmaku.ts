import {
  type MutableRefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  convertDanmakuFormat,
  loadDanmakuDisplayState,
} from '@/lib/danmaku/api';
import {
  type Catalog,
  type DanmakuSessionCache,
  type PlaybackRequest,
  cachedCatalog,
  createDanmakuSessionCache,
  episodeScope,
  resolveDanmaku,
  showScope,
} from '@/lib/danmaku/playback';
import {
  DanmakuTimeoutError,
  withDanmakuDeadline,
} from '@/lib/danmaku/request';
import type {
  DanmakuAnime,
  DanmakuComment,
  DanmakuSelection,
  DanmakuSettings,
} from '@/lib/danmaku/types';
import {
  isSpecialSourceContext,
  isSpecialSourceKey,
} from '@/lib/special-source.client';
import type { DanmakuFilterConfig, SearchResult } from '@/lib/types';

const useCommitEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

type Plugin = {
  reset(): void;
  config(options: Record<string, unknown>): void;
  load(): void;
  show(): void;
  hide(): void;
};
type Player = {
  plugins: { artplayerPluginDanmuku?: Plugin };
  emit(event: string): void;
  notice?: { show: string };
};
type Props = {
  video: SearchResult | null;
  hints?: PlaybackRequest['hints'];
  index: number;
  disabled?: boolean;
  player: MutableRefObject<Player | null>;
  plugin: MutableRefObject<Plugin | null>;
  settings: MutableRefObject<DanmakuSettings>;
  filter: MutableRefObject<DanmakuFilterConfig | null>;
};

function isDanmakuDisabled(video: SearchResult | null, disabled?: boolean) {
  if (disabled) return true;
  if (isSpecialSourceContext()) return true;
  return !!(video?.source && isSpecialSourceKey(video.source));
}

export const NEXT_EPISODE_DANMAKU_PRELOAD_DELAY_MS = 3000;

export function isNextEpisodeDanmakuPreloadEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem('nextEpisodeDanmakuPreload') !== 'false';
}

export function isAutoLoadDanmakuDisabled(
  video?: Pick<SearchResult, 'source'> | null
): boolean {
  if (video?.source === 'directplay') return true;
  if (typeof window === 'undefined') return false;
  const config = (
    window as Window & {
      RUNTIME_CONFIG?: { DANMAKU_AUTO_LOAD_DEFAULT?: boolean };
    }
  ).RUNTIME_CONFIG;
  const saved = localStorage.getItem('disableAutoLoadDanmaku');
  return saved === null
    ? config?.DANMAKU_AUTO_LOAD_DEFAULT === false
    : saved === 'true';
}

function autoDisabled(video: SearchResult) {
  return isAutoLoadDanmakuDisabled(video);
}

function prepare(
  comments: DanmakuComment[],
  filter: DanmakuFilterConfig | null
) {
  const blocked: ((text: string) => boolean)[] = [];
  for (const rule of filter?.rules || []) {
    if (!rule.enabled) continue;
    if (rule.type === 'normal')
      blocked.push((text) => text.includes(rule.keyword));
    else if (rule.type === 'regex') {
      try {
        const regex = new RegExp(rule.keyword);
        blocked.push((text) => regex.test(text));
      } catch {
        /* 忽略无效的用户正则。 */
      }
    }
  }
  const rows = convertDanmakuFormat(comments).filter(
    (row) => !blocked.some((test) => test(row.text))
  );
  const max = parseInt(localStorage.getItem('danmakuMaxCount') || '5000', 10);
  if (!(max > 0 && rows.length > max)) return { rows, original: 0 };
  const step = rows.length / max;
  return {
    rows: Array.from({ length: max }, (_, i) => rows[Math.floor(i * step)]),
    original: rows.length,
  };
}

function clear(player: Player, plugin: Plugin) {
  plugin.reset();
  plugin.config({ danmuku: [] });
  plugin.load();
  player.emit('danmaku:loaded');
}

type State = {
  choices: DanmakuAnime[];
  keyword?: string;
  candidates?: DanmakuAnime[];
  notice?: 'notFound' | 'unmatched' | 'empty' | 'filtered';
  picker?: { candidates: DanmakuAnime[]; keyword: string };
  selection: DanmakuSelection | null;
  catalog?: Catalog;
  loading: boolean;
  error?: 'timeout' | 'failed';
  settled: boolean;
  hidden?: boolean;
  count: number;
  original: number;
};
const empty: State = {
  choices: [],
  selection: null,
  loading: false,
  settled: false,
  count: 0,
  original: 0,
};

export function useEpisodeDanmaku({
  video,
  hints,
  index,
  disabled = false,
  player,
  plugin,
  settings,
  filter,
}: Props) {
  const [state, setState] = useState<State>(empty);
  const [owner, setOwner] = useState<{ art: Player; instance: Plugin } | null>(
    null
  );
  const attached = useRef<Player | null>(null);
  const current = useRef<AbortController | null>(null);
  const next = useRef<AbortController | null>(null);
  const danmakuDisabled = isDanmakuDisabled(video, disabled);
  const currentShow = video && !danmakuDisabled ? showScope(video) : '';
  const scope = video && !danmakuDisabled ? episodeScope(video, index) : '';
  // 按剧集会话（showScope）复用 search/episodes 目录缓存，切剧/换源/换线路、禁用弹幕或显式重试时重置。
  const sessionCacheRef = useRef<{ show: string; cache: DanmakuSessionCache }>({
    show: '',
    cache: createDanmakuSessionCache(),
  });
  const resetSessionCache = useCallback((show = '') => {
    sessionCacheRef.current.cache.clear();
    sessionCacheRef.current = { show, cache: createDanmakuSessionCache() };
  }, []);
  const getSessionCache = useCallback(
    (show: string) => {
      if (!show) {
        resetSessionCache('');
        return sessionCacheRef.current.cache;
      }
      if (sessionCacheRef.current.show !== show) {
        resetSessionCache(show);
      }
      return sessionCacheRef.current.cache;
    },
    [resetSessionCache]
  );
  useCommitEffect(() => {
    if (danmakuDisabled || !currentShow) {
      resetSessionCache('');
    } else if (sessionCacheRef.current.show !== currentShow) {
      resetSessionCache(currentShow);
    }
  }, [currentShow, danmakuDisabled, resetSessionCache]);
  // 等值目录刷新不应反复中断同一请求，但任一标题变化都可能影响双向唯一性。
  const titles = useMemo(
    () => JSON.stringify(video?.episodes_titles),
    [video?.episodes_titles]
  );
  const visit = useMemo(
    () => ({ scope, titles, index }),
    [scope, titles, index]
  );
  const active = useRef<typeof visit | null>(null);
  const intent = useRef<{
    visit: typeof visit;
    request: PlaybackRequest;
  } | null>(null);
  const latestVideo = useRef(video);
  const latestHints = useRef(hints);
  const hintKey = useMemo(() => JSON.stringify(hints), [hints]);
  useCommitEffect(() => {
    latestVideo.current = video;
    latestHints.current = hints;
  }, [video, hints]);

  const cancel = useCallback(() => {
    current.current?.abort();
    current.current = null;
    next.current?.abort();
    next.current = null;
  }, []);
  const attach = useCallback(
    (art: Player) => {
      const instance = art.plugins?.artplayerPluginDanmuku;
      if (
        !instance ||
        player.current !== art ||
        (attached.current === art && plugin.current === instance)
      )
        return;
      cancel();
      attached.current = art;
      plugin.current = instance;
      setOwner({ art, instance });
    },
    [cancel, player, plugin]
  );
  const detach = useCallback(
    (art: Player) => {
      if (attached.current !== art) return;
      cancel();
      attached.current = null;
      plugin.current = null;
      setOwner(null);
    },
    [cancel, plugin]
  );

  const run = useCallback(
    async (request?: PlaybackRequest) => {
      const item = latestVideo.current;
      const instance = plugin.current;
      const art = attached.current;
      if (isDanmakuDisabled(item, disabled)) {
        cancel();
        resetSessionCache('');
        if (art && instance && player.current === art) clear(art, instance);
        setState({ ...empty, settled: true });
        return;
      }
      if (
        !item ||
        !instance ||
        !art ||
        player.current !== art ||
        active.current !== visit
      )
        return;
      cancel();
      const controller = new AbortController();
      current.current = controller;
      const { signal } = controller;
      // 超时会 abort，但仍由当前请求负责收起加载提示；主动切集则移交给新请求。
      const ownsRequest = () =>
        current.current === controller && active.current === visit;
      const live = () =>
        ownsRequest() &&
        !signal.aborted &&
        player.current === art &&
        plugin.current === instance;
      try {
        clear(art, instance);
        const show = showScope(item);
        const catalog = cachedCatalog(show);
        if (!request && autoDisabled(item)) {
          setState({ ...empty, settled: true, catalog });
          return;
        }
        setState({ ...empty, loading: true, catalog });
        const sessionCache = request?.sessionCache ?? getSessionCache(show);
        const result = await withDanmakuDeadline(controller, 30000, () =>
          resolveDanmaku(item, index, signal, {
            ...request,
            hints: latestHints.current,
            sessionCache,
          })
        );
        if (!live()) return;
        const { selection, comments, choices } = result;
        const { rows, original } = prepare(comments || [], filter.current);
        const hidden = rows.length > 0 && loadDanmakuDisplayState() === false;
        if (rows.length) {
          const s = settings.current;
          instance.config({
            danmuku: rows,
            speed: s.speed,
            opacity: s.opacity,
            fontSize: s.fontSize,
            margin: [s.marginTop, s.marginBottom],
            synchronousPlayback: s.synchronousPlayback,
          });
          instance.load();
          art.emit('danmaku:loaded');
          if (hidden) instance.hide();
          else instance.show();
        }
        if (!live()) return;
        let notice: State['notice'];
        if (!rows.length && !choices?.length) {
          if (comments?.length) notice = 'filtered';
          else if (selection) notice = 'empty';
          else notice = result.notFound ? 'notFound' : 'unmatched';
        }
        setState({
          ...empty,
          settled: true,
          hidden,
          notice,
          candidates: result.candidates,
          keyword: result.keyword || selection?.searchKeyword || item.title,
          choices: choices || [],
          catalog: result.catalog ?? catalog,
          selection: selection
            ? {
                ...selection,
                danmakuCount: rows.length,
                danmakuOriginalCount: original || undefined,
              }
            : null,
          count: rows.length,
          original,
        });
        if (request?.upload && art.notice && rows.length)
          art.notice.show = `上传成功，共 ${rows.length} 条弹幕`;
      } catch (error) {
        if (!ownsRequest()) return;
        setState({
          ...empty,
          settled: true,
          error: error instanceof DanmakuTimeoutError ? 'timeout' : 'failed',
        });
      } finally {
        // 插件在等待时失效且没有触发 destroy，也要结束这次加载。
        if (
          ownsRequest() &&
          (player.current !== art || plugin.current !== instance)
        )
          setState({ ...empty, settled: true });
      }
    },
    [
      visit,
      index,
      disabled,
      cancel,
      resetSessionCache,
      getSessionCache,
      filter,
      player,
      plugin,
      settings,
    ]
  );

  // 换源搜索可能晚于播放器就绪。同一集内只重验自动匹配或所选源，不打断手选分集和 XML。
  const checkedHints = useRef(hintKey);
  useCommitEffect(() => {
    active.current = visit;
    checkedHints.current = JSON.stringify(latestHints.current);
    if (intent.current?.visit !== visit) intent.current = null;
    const ready =
      owner &&
      owner.art === attached.current &&
      owner.art === player.current &&
      owner.instance === plugin.current;
    if (danmakuDisabled) {
      cancel();
      if (ready) clear(owner.art, owner.instance);
      setState({ ...empty, settled: true });
      return () => {
        active.current = null;
        cancel();
      };
    }
    if (ready && visit.scope) void run(intent.current?.request);
    else {
      const item = latestVideo.current;
      if (ready) clear(owner.art, owner.instance);
      setState({
        ...empty,
        settled: !!item && autoDisabled(item),
        catalog: item ? cachedCatalog(showScope(item)) : undefined,
      });
    }
    return () => {
      active.current = null;
      cancel();
    };
  }, [owner, visit, danmakuDisabled, run, cancel, player, plugin]);

  useCommitEffect(() => {
    if (checkedHints.current === hintKey) return;
    checkedHints.current = hintKey;
    next.current?.abort();
    next.current = null;
    if (danmakuDisabled) return;
    const request = intent.current?.request;
    if (request?.manual || request?.upload) return;
    if (owner && visit.scope && active.current === visit) void run(request);
  }, [hintKey, owner, visit, danmakuDisabled, run]);

  const select = useCallback(
    (request: PlaybackRequest) => {
      if (danmakuDisabled || !visit.scope || active.current !== visit) return;
      intent.current = { visit, request };
      void run(request);
    },
    [danmakuDisabled, visit, run]
  );
  const retry = useCallback(() => {
    if (!danmakuDisabled && active.current === visit) {
      const item = latestVideo.current;
      resetSessionCache(item ? showScope(item) : '');
      void run(intent.current?.request);
    }
  }, [danmakuDisabled, visit, resetSessionCache, run]);
  const dismiss = useCallback(() => {
    if (active.current === visit)
      setState((s) => ({
        ...s, choices: [], candidates: undefined, picker: undefined,
        notice: undefined, error: undefined, hidden: false,
      }));
  }, [visit]);
  const choose = useCallback(() => {
    if (active.current !== visit) return;
    setState((s) => s.notice !== 'unmatched' ? s : {
      ...s,
      notice: undefined,
      picker: { candidates: s.candidates || [], keyword: s.keyword || '' },
    });
  }, [visit]);
  const clearHidden = useCallback(() => {
    setState((s) => s.hidden ? { ...s, hidden: false } : s);
  }, []);
  const reveal = useCallback(() => {
    if (!state.hidden || active.current !== visit || !owner ||
        player.current !== owner.art || plugin.current !== owner.instance) return;
    owner.instance.show();
    clearHidden();
  }, [state.hidden, visit, owner, player, plugin, clearHidden]);
  // 连播按选集分组跳过非正片，预加载也必须使用同一目标。
  const preload = useCallback(
    (target?: number) => {
      const item = latestVideo.current;
      if (
        !item ||
        isDanmakuDisabled(item, disabled) ||
        !active.current ||
        !attached.current ||
        player.current !== attached.current ||
        next.current ||
        autoDisabled(item)
      )
        return;
      const i = target ?? active.current.index + 1;
      if (i < 0 || i >= item.episodes.length || i === active.current.index)
        return;
      const sessionCache = getSessionCache(showScope(item));
      const controller = new AbortController();
      next.current = controller;
      void resolveDanmaku(item, i, controller.signal, {
        background: true,
        hints: latestHints.current,
        sessionCache,
      }).catch(() => {
        if (next.current === controller) {
          next.current = null;
        }
      });
    },
    [disabled, player, getSessionCache]
  );
  return { ...state, scope, select, retry, dismiss, choose, reveal, clearHidden, attach, detach, preload };
}

type DeferredPreloadProps = {
  video: SearchResult | null;
  disabled?: boolean;
  settled: boolean;
  loading: boolean;
  selection: DanmakuSelection | null;
  scope: string;
  getNextEpisodeIndex: () => number;
  preload: (target?: number) => void;
  delayMs?: number;
};

// 当前集弹幕加载完成并成功匹配后，延迟数秒在后台预加载下一集弹幕；切集/卸载或条件变化时立即取消。
export function useDeferredDanmakuPreload({
  video,
  disabled = false,
  settled,
  loading,
  selection,
  scope,
  getNextEpisodeIndex,
  preload,
  delayMs = NEXT_EPISODE_DANMAKU_PRELOAD_DELAY_MS,
}: DeferredPreloadProps) {
  const latestGetNext = useRef(getNextEpisodeIndex);
  const latestVideo = useRef(video);
  const show = video ? showScope(video) : '';
  useCommitEffect(() => {
    latestGetNext.current = getNextEpisodeIndex;
    latestVideo.current = video;
  }, [getNextEpisodeIndex, video]);

  useEffect(() => {
    const item = latestVideo.current;
    if (
      !settled ||
      loading ||
      !selection ||
      !scope ||
      !show ||
      isDanmakuDisabled(item, disabled) ||
      isAutoLoadDanmakuDisabled(item) ||
      !isNextEpisodeDanmakuPreloadEnabled()
    ) {
      return;
    }

    const timer = setTimeout(() => {
      const currentItem = latestVideo.current;
      if (
        isDanmakuDisabled(currentItem, disabled) ||
        isAutoLoadDanmakuDisabled(currentItem) ||
        !isNextEpisodeDanmakuPreloadEnabled()
      ) {
        return;
      }
      const target = latestGetNext.current();
      if (target >= 0) {
        preload(target);
      }
    }, delayMs);

    return () => {
      clearTimeout(timer);
    };
  }, [settled, loading, selection, scope, show, disabled, preload, delayMs]);
}
