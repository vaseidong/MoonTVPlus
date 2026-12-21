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
import { matchDanmakuEpisode, matchesDanmakuSource } from './match';
import { readChoice, saveChoice } from './selection-memory';
import type {
  DanmakuAnime,
  DanmakuComment,
  DanmakuEpisode,
  DanmakuSelection,
} from './types';
import type { SearchResult } from '../types';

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
  source?: DanmakuAnime;
  manual?: DanmakuSelection;
  episodes?: DanmakuEpisode[];
  upload?: DanmakuComment[];
  background?: boolean;
  tv?: boolean;
};
export type PlaybackResult = {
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
    if (remember) {
      saveChoice(scope, { manual });
      if (matchesDanmakuSource(video, index, manual))
        saveChoice(show, { source: manual, keyword: manual.searchKeyword });
    }
    const catalog = request.episodes && {
      animeTitle: manual.animeTitle,
      episodes: request.episodes,
    };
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
  const preference = remember ? readChoice(show) : null;
  const keyword = preference?.keyword || video.title;
  let source: Source | undefined = request.source || preference?.source;
  if (source && !matchesDanmakuSource(video, index, source)) {
    if (request.source) return {};
    source = undefined;
  }
  if (!source) {
    if (!keyword) return {};
    const search = await searchAnime(keyword, signal);
    if (signal.aborted || !search.success) return {};
    const choices = search.animes.filter(
      (a) => validId(a.animeId) && matchesDanmakuSource(video, index, a)
    );
    if (!choices.length) return {};
    // TV 没有选源弹窗；仅在通过片名、年份、类型和季号校验的源内按原顺序择源。
    if (choices.length > 1 && !request.tv)
      return request.background ? {} : { choices };
    source = choices[0];
  }
  if (!source || !validId(source.animeId)) return {};
  const result = await getEpisodes(source.animeId, signal);
  if (signal.aborted || !result.success || !result.bangumi?.episodes?.length)
    return {};
  const catalog = result.bangumi;
  if (!matchesDanmakuSource(video, index, catalog)) return {};
  if (remember && request.source) {
    const { animeId, animeTitle, startDate } = source;
    saveChoice(show, { source: { animeId, animeTitle, startDate }, keyword });
    saveChoice(scope, null);
  }
  const episode = matchDanmakuEpisode(video, index, catalog);
  if (!episode) return { catalog };
  const selection = {
    animeId: source.animeId,
    animeTitle: catalog.animeTitle,
    episodeId: episode.episodeId,
    episodeTitle: episode.episodeTitle,
    searchKeyword: keyword,
  };
  return selectedComments(video, index, signal, selection, request, catalog);
}
