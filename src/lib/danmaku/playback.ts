import {
  getDanmakuById,
  getEpisodes,
  readPlaybackCache,
  searchAnime,
} from './api';
import { saveDanmakuToCache } from './cache';
import {
  getCachedDanmakuEpisodes,
  setCachedDanmakuEpisodes,
} from './episodes-cache';
import {
  canCompareSources,
  conflictingBroadcastDates,
  danmakuMainTitle,
  danmakuSourceTier,
  matchDanmakuEpisode,
  matchVarietyMirror,
} from './match';
import { readChoice, saveChoice } from './selection-memory';
import type {
  DanmakuAnime,
  DanmakuComment,
  DanmakuEpisode,
  DanmakuEpisodesResponse,
  DanmakuSearchResponse,
  DanmakuSelection,
} from './types';
import type { SearchResult } from '../types';
import type { VarietyHints } from '../variety-guide';

// 不保存播放链接。旧版「片名 + 下标」无法证明分集身份，不再读入。
export function showScope(video: SearchResult) {
  return JSON.stringify([
    'danmaku:v3',
    video.source,
    video.id,
    video.activeLine || '',
    video.title,
    video.year,
    video.type_name,
  ]);
}

export function episodeScope(video: SearchResult, index: number) {
  return JSON.stringify([
    showScope(video),
    index,
    video.episodes_titles?.[index] || '',
    video.episodes.length,
  ]);
}

export const DANMAKU_SESSION_CACHE_TTL_MS = 10 * 60 * 1000;

type SessionCacheEntry<T> = {
  value?: T;
  expiresAt?: number;
  pending?: Promise<T>;
};

export type DanmakuSessionCache = {
  search: Map<string, SessionCacheEntry<DanmakuSearchResponse>>;
  episodes: Map<number, SessionCacheEntry<DanmakuEpisodesResponse>>;
  clear: () => void;
};

export function createDanmakuSessionCache(): DanmakuSessionCache {
  const search = new Map<string, SessionCacheEntry<DanmakuSearchResponse>>();
  const episodes = new Map<
    number,
    SessionCacheEntry<DanmakuEpisodesResponse>
  >();
  return {
    search,
    episodes,
    clear() {
      search.clear();
      episodes.clear();
    },
  };
}

function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal
): Promise<T> {
  if (signal.aborted) return Promise.reject(new Error('已取消'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error('已取消'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

// 共享底层请求不绑定单个调用方的 signal，防止切集/预加载取消误伤另一方；仅缓存有效成功响应。
function fetchWithSessionCache<K, V>(
  cache: Map<K, SessionCacheEntry<V>>,
  key: K,
  signal: AbortSignal,
  fetcher: () => Promise<V>,
  isValid: (value: V) => boolean
): Promise<V> {
  if (signal.aborted) return Promise.reject(new Error('已取消'));
  const now = Date.now();
  const existing = cache.get(key);
  if (existing) {
    if (existing.value !== undefined) {
      if (existing.expiresAt !== undefined && existing.expiresAt > now) {
        return Promise.resolve(existing.value);
      }
      cache.delete(key);
    } else if (existing.pending) {
      return raceWithAbort(existing.pending, signal);
    }
  }
  const entry: SessionCacheEntry<V> = {};
  const pending = Promise.resolve()
    .then(fetcher)
    .then(
      (data) => {
        if (cache.get(key) === entry) {
          if (isValid(data)) {
            cache.set(key, {
              value: data,
              expiresAt: Date.now() + DANMAKU_SESSION_CACHE_TTL_MS,
            });
          } else {
            cache.delete(key);
          }
        }
        return data;
      },
      (error) => {
        if (cache.get(key) === entry) {
          cache.delete(key);
        }
        throw error;
      }
    );
  entry.pending = pending;
  cache.set(key, entry);
  pending.catch(() => undefined);
  return raceWithAbort(pending, signal);
}

function isValidSearchResponse(data: DanmakuSearchResponse): boolean {
  return Boolean(
    data && data.success !== false && data.success && Array.isArray(data.animes)
  );
}

function isValidEpisodesResponse(data: DanmakuEpisodesResponse): boolean {
  return Boolean(
    data &&
      data.success !== false &&
      data.success &&
      data.bangumi &&
      data.bangumi.animeTitle &&
      Array.isArray(data.bangumi.episodes) &&
      data.bangumi.episodes.length > 0
  );
}

function searchAnimeWithCache(
  keyword: string,
  signal: AbortSignal,
  sessionCache?: DanmakuSessionCache
): Promise<DanmakuSearchResponse> {
  if (!sessionCache) return searchAnime(keyword, signal);
  return fetchWithSessionCache(
    sessionCache.search,
    keyword,
    signal,
    () => searchAnime(keyword),
    isValidSearchResponse
  );
}

function getEpisodesWithCache(
  animeId: number,
  signal: AbortSignal,
  sessionCache?: DanmakuSessionCache
): Promise<DanmakuEpisodesResponse> {
  if (!sessionCache) return getEpisodes(animeId, signal);
  return fetchWithSessionCache(
    sessionCache.episodes,
    animeId,
    signal,
    () => getEpisodes(animeId),
    isValidEpisodesResponse
  );
}

type Source = Pick<DanmakuAnime, 'animeId' | 'animeTitle' | 'startDate'>;
export type Catalog = { animeTitle: string; episodes: DanmakuEpisode[] };
export type PlaybackRequest = {
  hints?: VarietyHints;
  source?: DanmakuAnime;
  keyword?: string;
  manual?: DanmakuSelection;
  episodes?: DanmakuEpisode[];
  upload?: DanmakuComment[];
  background?: boolean;
  tv?: boolean;
  sessionCache?: DanmakuSessionCache;
};
export type PlaybackResult = {
  notFound?: boolean;
  keyword?: string;
  candidates?: DanmakuAnime[];
  choices?: DanmakuAnime[];
  selection?: DanmakuSelection;
  catalog?: Catalog;
  comments?: DanmakuComment[];
};

function catalogKey(show: string, source: Source) {
  return JSON.stringify([show, source.animeId, source.animeTitle]);
}

// 目录缓存只用于显示名称。自动加载必须核对当前返回的真实目录，不能由缓存决定分集。
export function cachedCatalog(
  show: string,
  source = readChoice(show)?.source
): Catalog | undefined {
  if (!source) return;
  const episodes = getCachedDanmakuEpisodes(catalogKey(show, source));
  if (episodes) return { animeTitle: source.animeTitle, episodes };
}

function validId(id: number) {
  return Number.isSafeInteger(id) && id > 0;
}

// 只有用户明确点中的分集可以绕过自动匹配。记忆恢复优先读相同选择的评论，
// 失效后必须在原目录中重新确认 ID 和标题，避免上游重新分配 ID 后串集。
async function selectedComments(
  video: SearchResult,
  index: number,
  signal: AbortSignal,
  selection: DanmakuSelection,
  request: PlaybackRequest,
  catalog?: Catalog
): Promise<PlaybackResult> {
  const scope = episodeScope(video, index);
  const { animeId, episodeId } = selection;
  if (signal.aborted || !validId(animeId) || !validId(episodeId)) return {};
  const key =
    video.source === 'directplay' || !video.id || !video.source
      ? undefined
      : JSON.stringify([scope, animeId, episodeId]);
  const comments = await getDanmakuById(
    episodeId,
    key,
    index,
    { signal, bypassCache: !!request.manual },
    selection
  );
  if (signal.aborted) return {};
  if (key && !request.background && catalog)
    setCachedDanmakuEpisodes(
      catalogKey(showScope(video), selection),
      catalog.episodes
    );
  return { selection, comments, catalog };
}

// 最多两次搜索。主题季和跨格式匹配须检查完整候选集，不能只取前几个来断言唯一。
const MAX_CATALOG_CHECKS = 3;
type Verified = { source: Source; catalog: Catalog; episode: DanmakuEpisode; keyword: string };
type Plan = Verified & { alternatives?: Verified[]; mirror?: () => Promise<Verified | null | undefined> };

// 只在已核实的同集之间排序，不把搜索结果顺序或分集里的【qq】当作来源。
function platformRank(source: DanmakuAnime) {
  const platform = (source.source || source.animeTitle.match(/from\s+([\w.-]+)\s*$/i)?.[1] || '').toLowerCase();
  if (platform === 'qq' || platform === 'tencent') return 0;
  if (platform === '360') return 2;
  return 1;
}

async function resolveSource(
  video: SearchResult,
  index: number,
  signal: AbortSignal,
  request: PlaybackRequest,
  preference: ReturnType<typeof readChoice>
): Promise<Plan | PlaybackResult> {
  // undefined 表示未能查到目录，null 才表示查过但没有唯一匹配。
  const inspect = async (source: Source, keyword: string, primary?: Verified): Promise<Verified | null | undefined> => {
    const result = await getEpisodesWithCache(source.animeId, signal, request.sessionCache);
    const catalog = result.bangumi;
    if (signal.aborted || !result.success || !catalog?.animeTitle || !catalog.episodes?.length) return undefined;
    const episode = matchDanmakuEpisode(video, index, catalog, source, request.hints) ||
      (primary && matchVarietyMirror(video, index, primary, catalog, source));
    return episode && validId(episode.episodeId) ? { source, catalog, episode, keyword } : null;
  };
  const preferred = request.source || preference?.source;
  if (preferred && validId(preferred.animeId) && danmakuSourceTier(video, index, preferred)) {
    const keyword = request.keyword || preference?.keyword || video.title;
    const verified = await inspect(preferred, keyword);
    if (verified || signal.aborted) return verified || {};
    // 未核实的单集不能改变整季选择；只选源时也不能改用其他源。
    if (request.source) return { candidates: [request.source], keyword };
  } else if (request.source) return { candidates: [request.source], keyword: request.keyword };

  for (const keyword of [video.title, danmakuMainTitle(video)]) {
    if (!keyword || signal.aborted) continue;
    const search = await searchAnimeWithCache(keyword, signal, request.sessionCache);
    if (signal.aborted) return {};
    if (!search.success || !Array.isArray(search.animes)) throw new Error('弹幕搜索失败');
    const exact: DanmakuAnime[] = [];
    const weak: DanmakuAnime[] = [];
    const seen = new Set<number>();
    const ambiguous = new Set<number>();
    for (const { animeId } of search.animes) {
      if (seen.has(animeId)) ambiguous.add(animeId);
      seen.add(animeId);
    }
    for (const item of search.animes) {
      if (!validId(item.animeId) || ambiguous.has(item.animeId)) continue;
      const tier = danmakuSourceTier(video, index, item);
      if (!tier) continue;
      (tier === 'exact' ? exact : weak).push(item);
    }
    const candidates = exact.length ? exact : weak;
    if (!candidates.length) continue;
    const ask = (choices: DanmakuAnime[]) =>
      request.tv || request.background ? {} : { choices, keyword };
    const fallback = { candidates, keyword };
    if (candidates.length > MAX_CATALOG_CHECKS) return exact.length ? ask(exact) : fallback;
    const hint = request.hints?.[index];
    const numbered = exact.length > 0 && hint !== 'blocked' && canCompareSources(video, index, exact);
    if (exact.length > 1 && !numbered && (!hint || hint === 'blocked')) return ask(exact);

    // 弱季名只在精确目录缺集或评论不可用时再查，不能抢走正常的首选源。
    const backup = numbered && weak.length === 1 && exact.length < MAX_CATALOG_CHECKS &&
      canCompareSources(video, index, weak) ? weak[0] : undefined;
    if (numbered) {
      candidates.sort((a, b) => platformRank(a) - platformRank(b) || a.animeId - b.animeId);
    }
    const checked = await Promise.all(candidates.map((item) => {
      const result = inspect(item, keyword);
      return exact.length > 1 || backup ? result.catch(() => undefined) : result;
    }));
    if (signal.aborted) return {};
    const hits = checked.filter((hit): hit is Verified => !!hit);
    if (numbered && hits.length) {
      if (conflictingBroadcastDates(video, hits.map(hit => hit.episode))) return ask(exact);
      // 每个目录都必须对同一片源原名双向唯一命中；重复评论 ID 不反复请求。
      const ids = new Set<number>();
      const unique = hits.filter(({ episode }) => {
        if (ids.has(episode.episodeId)) return false;
        ids.add(episode.episodeId);
        return true;
      });
      const [first, ...alternatives] = unique;
      return { ...first, alternatives, mirror: backup && (() => inspect(backup, keyword, first)) };
    }
    if (backup && !hits.length) {
      const verified = await inspect(backup, keyword);
      if (signal.aborted) return {};
      if (verified) return verified;
    }
    if (exact.length > 1 && checked.includes(undefined)) return ask(exact);
    if (hits.length > 1) return ask(candidates.filter((_, i) => checked[i]));
    if (hits[0]) return hits[0];
    // 有对应作品但分集缺段或歧义时，交由用户确认，不从宽泛搜索猜集。
    return fallback;
  }
  return { notFound: true };
}

export async function resolveDanmaku(
  video: SearchResult,
  index: number,
  signal: AbortSignal,
  request: PlaybackRequest = {}
): Promise<PlaybackResult> {
  if (
    signal.aborted ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= video.episodes.length
  )
    return {};
  const show = showScope(video);
  const scope = episodeScope(video, index);
  const explicit = request.manual || request.source;
  const remember =
    video.source !== 'directplay' && !!video.id && !!video.source;
  const saved = remember && !explicit ? readChoice(scope) : null;
  const uploadKey = JSON.stringify([scope, 'xml']);
  if (request.upload) {
    if (remember) {
      saveChoice(scope, { upload: true });
      await saveDanmakuToCache(
        uploadKey,
        index,
        request.upload,
        undefined,
        signal
      ).catch(() => undefined);
    }
    return signal.aborted ? {} : { comments: request.upload };
  }
  if (saved?.upload) {
    const cached = await readPlaybackCache(uploadKey, index, true);
    if (signal.aborted) return {};
    if (cached?.comments.length) return { comments: cached.comments };
    saveChoice(scope, null);
  }
  if (request.manual) {
    const manual = request.manual;
    if (!validId(manual.animeId) || !validId(manual.episodeId)) return {};
    const catalog = request.episodes && {
      animeTitle: manual.animeTitle,
      episodes: request.episodes,
    };
    if (remember) {
      saveChoice(scope, { manual });
      const source = {
        animeId: manual.animeId,
        animeTitle: manual.searchTitle || manual.animeTitle,
        startDate: manual.startDate,
      };
      // 用户可指定任意单集；只有能独立验证为本集的选择才能成为整季偏好。
      const verified = catalog && matchDanmakuEpisode(video, index, catalog, source, request.hints);
      if (verified?.episodeId === manual.episodeId && verified.episodeTitle === manual.episodeTitle)
        saveChoice(show, { source, keyword: manual.searchKeyword });
    }
    return selectedComments(video, index, signal, manual, request, catalog);
  }
  if (saved?.manual) {
    const manual = saved.manual;
    const key = JSON.stringify([scope, manual.animeId, manual.episodeId]);
    const cached = await readPlaybackCache(key, index);
    if (signal.aborted) return {};
    if (
      cached?.comments.length &&
      cached.metadata?.animeId === manual.animeId &&
      cached.metadata.episodeId === manual.episodeId &&
      cached.metadata.animeTitle === manual.animeTitle &&
      cached.metadata.episodeTitle === manual.episodeTitle
    ) {
      return {
        selection: manual,
        comments: cached.comments,
        catalog: cachedCatalog(show, manual),
      };
    }
    const data = await getEpisodesWithCache(
      manual.animeId,
      signal,
      request.sessionCache
    );
    const catalog = data.bangumi;
    if (
      signal.aborted ||
      !data.success ||
      catalog?.animeTitle !== manual.animeTitle
    )
      return {};
    const hits = catalog.episodes.filter(
      (ep) => ep.episodeId === manual.episodeId
    );
    if (hits.length !== 1 || hits[0].episodeTitle !== manual.episodeTitle)
      return {};
    return selectedComments(video, index, signal, manual, request, catalog);
  }
  const resolved = await resolveSource(video, index, signal, request, remember ? readChoice(show) : null);
  if (signal.aborted) return {};
  if (!('episode' in resolved)) return resolved;
  if (remember && request.source && !request.background) {
    const { animeId, animeTitle, startDate } = resolved.source;
    saveChoice(show, { source: { animeId, animeTitle, startDate }, keyword: resolved.keyword });
    saveChoice(scope, null);
  }
  // 只在没有评论或请求失败时尝试同集备用源，手选和记忆恢复没有备用计划。
  const attempts = [resolved, ...(resolved.alternatives || [])];
  const load = ({ source, catalog, episode, keyword }: Verified) =>
    selectedComments(video, index, signal, {
      animeId: source.animeId,
      animeTitle: catalog.animeTitle,
      episodeId: episode.episodeId,
      episodeTitle: episode.episodeTitle,
      searchKeyword: keyword,
    }, request, catalog);
  let empty: PlaybackResult | undefined;
  let failure: unknown;
  for (const candidate of attempts) {
    if (signal.aborted) return {};
    try {
      const result = await load(candidate);
      if (signal.aborted) return {};
      if (result.comments?.length) return result;
      empty ??= result;
    } catch (error) {
      if (signal.aborted) return {};
      failure ??= error;
    }
  }
  if (resolved.mirror && !signal.aborted) {
    const mirror = await resolved.mirror();
    if (signal.aborted) return {};
    if (mirror && !attempts.some(a => a.episode.episodeId === mirror.episode.episodeId) &&
        !conflictingBroadcastDates(video, [...attempts, mirror].map(hit => hit.episode))) {
      const result = await load(mirror);
      return signal.aborted ? {} : result;
    }
  }
  if (failure) throw failure;
  return empty || {};
}
