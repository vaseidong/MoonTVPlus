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
  type PlaybackRequest,
  cachedCatalog,
  episodeScope,
  resolveDanmaku,
  showScope,
} from '@/lib/danmaku/playback';
import type {
  DanmakuAnime,
  DanmakuComment,
  DanmakuSelection,
  DanmakuSettings,
} from '@/lib/danmaku/types';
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
  index: number;
  player: MutableRefObject<Player | null>;
  plugin: MutableRefObject<Plugin | null>;
  settings: MutableRefObject<DanmakuSettings>;
  filter: MutableRefObject<DanmakuFilterConfig | null>;
};

function autoDisabled(video: SearchResult) {
  if (video.source === 'directplay') return true;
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
  selection: DanmakuSelection | null;
  catalog?: Catalog;
  loading: boolean;
  settled: boolean;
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
  index,
  player,
  plugin,
  settings,
  filter,
}: Props) {
  const [state, setState] = useState<State>(empty);
  const [owner, setOwner] = useState<Player | null>(null);
  const attached = useRef<Player | null>(null);
  const current = useRef<AbortController | null>(null);
  const next = useRef<AbortController | null>(null);
  const scope = video ? episodeScope(video, index) : '';
  // 仅标题、线路、分集目录等改变才新建访问身份；A→B→A 也不能复用第一次的回调。
  const titles = video?.episodes_titles;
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
  useCommitEffect(() => {
    latestVideo.current = video;
  }, [video]);

  const cancel = useCallback(() => {
    current.current?.abort();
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
      setOwner(art);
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
      const live = () =>
        !signal.aborted &&
        active.current === visit &&
        player.current === art &&
        plugin.current === instance;
      try {
        clear(art, instance);
        const catalog = cachedCatalog(showScope(item));
        if (!request && autoDisabled(item)) {
          setState({ ...empty, settled: true, catalog });
          return;
        }
        setState({ ...empty, loading: true, catalog });
        const result = await resolveDanmaku(item, index, signal, request);
        if (!live()) return;
        const { selection, comments, choices } = result;
        const { rows, original } = prepare(comments || [], filter.current);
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
          if (loadDanmakuDisplayState() === false) instance.hide();
          else instance.show();
        }
        if (!live()) return;
        setState({
          ...empty,
          settled: true,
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
        if (request && art.notice) {
          if (request.upload)
            art.notice.show = `上传成功，共 ${rows.length} 条弹幕`;
          else if (!selection)
            art.notice.show = '未能确认当前分集，请在弹幕面板手动选集';
          else if (!comments?.length) art.notice.show = '此分集暂无可用弹幕';
        }
      } catch {
        if (!live()) return;
        setState({ ...empty, settled: true });
        if (request && art.notice) art.notice.show = '弹幕加载失败';
      }
    },
    [visit, index, cancel, filter, player, plugin, settings]
  );

  useCommitEffect(() => {
    active.current = visit;
    if (intent.current?.visit !== visit) intent.current = null;
    if (owner && owner === attached.current && visit.scope)
      void run(intent.current?.request);
    else {
      const item = latestVideo.current;
      if (owner && owner === player.current && plugin.current)
        clear(owner, plugin.current);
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
  }, [owner, visit, run, cancel, player, plugin]);

  const select = useCallback(
    (request: PlaybackRequest) => {
      if (!visit.scope || active.current !== visit) return;
      intent.current = { visit, request };
      void run(request);
    },
    [visit, run]
  );
  const dismiss = useCallback(() => {
    if (active.current === visit) setState((s) => ({ ...s, choices: [] }));
  }, [visit]);
  // 播放器事件只注册一次，从当前已提交的访问身份读取下一集。
  const preload = useCallback(() => {
    const item = latestVideo.current;
    if (
      !item ||
      !active.current ||
      !attached.current ||
      player.current !== attached.current ||
      next.current ||
      autoDisabled(item)
    )
      return;
    const i = active.current.index + 1;
    if (i >= item.episodes.length) return;
    const controller = new AbortController();
    next.current = controller;
    void resolveDanmaku(item, i, controller.signal, { background: true }).catch(
      () => undefined
    );
  }, [player]);
  return { ...state, scope, select, dismiss, attach, detach, preload };
}
