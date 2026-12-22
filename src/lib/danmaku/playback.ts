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
import { danmakuMainTitle, danmakuSourceTier, matchDanmakuEpisode } from './match';
import { readChoice, saveChoice } from './selection-memory';
import type {
  DanmakuAnime,
  DanmakuComment,
  DanmakuEpisode,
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

async function resolveSource(
  video: SearchResult,
  index: number,
  signal: AbortSignal,
  request: PlaybackRequest,
  preference: ReturnType<typeof readChoice>
): Promise<Verified | PlaybackResult> {
  // undefined 表示未能查到目录，null 才表示查过但没有唯一匹配。
  const inspect = async (source: Source, keyword: string): Promise<Verified | null | undefined> => {
    const result = await getEpisodes(source.animeId, signal);
    const catalog = result.bangumi;
    if (signal.aborted || !result.success || !catalog?.animeTitle || !catalog.episodes?.length) return undefined;
    const episode = matchDanmakuEpisode(video, index, catalog, source, request.hints);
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
    const search = await searchAnime(keyword, signal);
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
    // 仅有同季日期映射时才进一步核验多个精确源，不能因某个目录失败就把另一个当成唯一。
    const hint = request.hints?.[index];
    if (exact.length > 1 && (!hint || hint === 'blocked' || exact.length > MAX_CATALOG_CHECKS))
      return ask(exact);
    const fallback = { candidates, keyword };
    if (candidates.length > MAX_CATALOG_CHECKS) return fallback;
    const checked = await Promise.all(candidates.map((item) => {
      const result = inspect(item, keyword);
      return exact.length > 1 ? result.catch(() => undefined) : result;
    }));
    if (signal.aborted) return {};
    if (exact.length > 1 && checked.includes(undefined)) return ask(exact);
    const hits = checked.filter((hit): hit is Verified => !!hit);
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
    const data = await getEpisodes(manual.animeId, signal);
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
  const { source, catalog, episode, keyword } = resolved;
  if (remember && request.source && !request.background) {
    const { animeId, animeTitle, startDate } = source;
    saveChoice(show, { source: { animeId, animeTitle, startDate }, keyword });
    saveChoice(scope, null);
  }
  const selection = {
    animeId: source.animeId,
    animeTitle: catalog.animeTitle,
    episodeId: episode.episodeId,
    episodeTitle: episode.episodeTitle,
    searchKeyword: keyword,
  };
  return selectedComments(video, index, signal, selection, request, catalog);
}
