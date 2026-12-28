// 弹幕 API 服务封装（通过本地代理转发）
import {
  clearAllDanmakuCache,
  clearDanmakuCache,
  clearDanmakuCacheByTitle,
  clearExpiredDanmakuCache,
  generateCacheKey,
  getDanmakuCacheStats,
  getDanmakuFromCache,
  saveDanmakuToCache,
} from './cache';
import { requestDanmaku, withDanmakuDeadline } from './request';
import type {
  DanmakuComment,
  DanmakuCommentsResponse,
  DanmakuEpisodesResponse,
  DanmakuMatchRequest,
  DanmakuMatchResponse,
  DanmakuSearchResponse,
  DanmakuSettings,
} from './types';

// 初始化弹幕模块（清理过期缓存）
let _cacheCleanupInitialized = false;

export function initDanmakuModule(): void {
  if (typeof window === 'undefined') return;
  if (_cacheCleanupInitialized) return;

  _cacheCleanupInitialized = true;

  // 启动时清理一次过期缓存
  clearExpiredDanmakuCache()
    .then((count) => {
      if (count > 0) {
        console.log(`[弹幕缓存] 启动清理: 已删除 ${count} 个过期缓存`);
      }
    })
    .catch((error) => {
      console.error('[弹幕缓存] 清理失败:', error);
    });
}

// 导出缓存管理函数
export {
  clearAllDanmakuCache,
  clearDanmakuCache,
  clearDanmakuCacheByTitle,
  clearExpiredDanmakuCache,
  generateCacheKey,
  getDanmakuCacheStats,
  getDanmakuFromCache,
};

// 网络/业务错误交给调用方提示并重试，不能降级成“本集没有弹幕”。
function fetchDanmakuJson<T>(
  url: string,
  signal: AbortSignal | undefined,
  ms: number
) {
  return requestDanmaku<T>(
    url,
    signal,
    async (response) => {
      const data = await response.json();
      if (!data || data.success === false) throw new Error('弹幕请求失败');
      return data;
    },
    ms
  );
}

export function searchAnime(keyword: string, signal?: AbortSignal) {
  return fetchDanmakuJson<DanmakuSearchResponse>(
    `/api/danmaku/search?keyword=${encodeURIComponent(keyword)}`,
    signal,
    18000
  );
}

// 自动匹配（根据文件名）
export async function matchAnime(
  fileName: string
): Promise<DanmakuMatchResponse> {
  try {
    const url = '/api/danmaku/match';
    const requestBody: DanmakuMatchRequest = { fileName };

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      throw new Error('弹幕服务器连接异常，请检查你的设置');
    }

    const data = (await response.json()) as DanmakuMatchResponse;
    return data;
  } catch (error) {
    console.error('自动匹配失败:', error);
    return {
      errorCode: -1,
      success: false,
      errorMessage: error instanceof Error ? error.message : '匹配失败',
      isMatched: false,
      matches: [],
    };
  }
}

// 获取剧集列表
export function getEpisodes(animeId: number, signal?: AbortSignal) {
  return fetchDanmakuJson<DanmakuEpisodesResponse>(
    `/api/danmaku/episodes?animeId=${animeId}`,
    signal,
    15000
  );
}

// IndexedDB 被其他标签页阻塞时，不让可选缓存挡住网络请求。
export async function readPlaybackCache(
  key: string,
  index: number,
  required = false
) {
  try {
    return await withDanmakuDeadline(new AbortController(), 1000, () =>
      getDanmakuFromCache(key, index)
    );
  } catch (error) {
    // 用户上传的 XML 没有网络副本，读取超时不能当作缓存不存在。
    if (required) throw error;
    return null;
  }
}

// 通过剧集 ID 获取弹幕（优先从缓存读取）
export async function getDanmakuById(
  episodeId: number,
  title?: string,
  episodeIndex?: number,
  options?: {
    bypassCache?: boolean;
    signal?: AbortSignal;
  },
  metadata?: {
    animeId?: number;
    animeTitle?: string;
    episodeTitle?: string;
    searchKeyword?: string;
    danmakuCount?: number;
  }
): Promise<DanmakuComment[]> {
  try {
    const signal = options?.signal;
    if (signal?.aborted || !Number.isSafeInteger(episodeId) || episodeId <= 0)
      return [];
    if (title && episodeIndex !== undefined && !options?.bypassCache) {
      const cached = await readPlaybackCache(title, episodeIndex);
      if (signal?.aborted) return [];
      const stored = cached?.metadata;
      if (
        cached?.comments.length &&
        stored?.episodeId === episodeId &&
        stored.animeId === metadata?.animeId &&
        stored.episodeTitle === metadata?.episodeTitle &&
        stored.animeTitle === metadata?.animeTitle
      )
        return cached.comments;
    }
    const { comments } = await fetchDanmakuJson<DanmakuCommentsResponse>(
      `/api/danmaku/comment?episodeId=${episodeId}`,
      signal,
      27000
    );
    if (signal?.aborted) return [];
    if (!Array.isArray(comments)) throw new Error('弹幕数据格式异常');
    if (comments.length && title && episodeIndex !== undefined) {
      // 先交给播放器，缓存写入仍由本次请求的 signal 管理。
      void saveDanmakuToCache(
        title,
        episodeIndex,
        comments,
        {
          ...metadata,
          episodeId,
          danmakuCount: comments.length,
        },
        signal
      ).catch(() => undefined);
    }
    return comments;
  } catch (error) {
    if (options?.signal?.aborted) return [];
    throw error;
  }
}

// 通过视频 URL 获取弹幕
export async function getDanmakuByUrl(url: string): Promise<DanmakuComment[]> {
  try {
    const apiUrl = `/api/danmaku/comment?url=${encodeURIComponent(url)}`;
    const response = await fetch(apiUrl);

    if (!response.ok) {
      throw new Error('弹幕服务器连接异常，请检查你的设置');
    }

    const data = (await response.json()) as DanmakuCommentsResponse;
    return data.comments || [];
  } catch (error) {
    console.error('获取弹幕失败:', error);
    return [];
  }
}

// opencc-js 繁简转换逻辑已拆到独立客户端文件，避免服务端 bundle 内联其字典
import { convertDanmakuText } from './traditional-to-simplified';

const DEFAULT_DANMAKU_COLOR = 0xffffff;

function parseDanmakuColor(raw: string | undefined): number {
  if (!raw) return DEFAULT_DANMAKU_COLOR;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return DEFAULT_DANMAKU_COLOR;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 0 || value > DEFAULT_DANMAKU_COLOR) {
    return DEFAULT_DANMAKU_COLOR;
  }
  return value;
}

function resolveDanmakuColorRaw(parts: string[]): string | undefined {
  // 8 字段 Bilibili XML 格式: "时间,类型,字体,颜色,时间戳,弹幕池,用户Hash,弹幕ID"
  if (parts.length >= 5) {
    return parts[3];
  }
  // 4 字段 dandanplay / danmu-api JSON 格式: "时间,类型,颜色,来源/用户"
  // 兼容极少数截断的 4 字段 Bilibili 格式: "时间,类型,字体(1..64),颜色"
  if (parts.length === 4) {
    const p2 = parts[2].trim();
    const p3 = parts[3].trim();
    const isTruncatedBilibili =
      /^\d+$/.test(p3) &&
      Number(p3) <= DEFAULT_DANMAKU_COLOR &&
      /^\d+$/.test(p2) &&
      p2 !== '0' &&
      Number(p2) >= 1 &&
      Number(p2) <= 64;
    return isTruncatedBilibili ? p3 : p2;
  }
  // 3 字段格式: "时间,类型,颜色"
  if (parts.length === 3) {
    return parts[2];
  }
  // 2 字段精简测试格式等无颜色字段时回落默认白色
  return undefined;
}

// 将 danmu_api 的弹幕格式转换为 artplayer-plugin-danmuku 格式
export function convertDanmakuFormat(comments: DanmakuComment[]): Array<{
  text: string;
  time: number;
  color: string;
  border: boolean;
  mode: number;
}> {
  return comments.map((comment) => {
    const parts = typeof comment?.p === 'string' ? comment.p.split(',') : [];
    const parsedTime = parseFloat(parts[0]);
    const time = Number.isFinite(parsedTime) ? parsedTime : 0;
    const type = parseInt(parts[1], 10) || 1; // 1=滚动, 4=底部, 5=顶部
    const colorValue = parseDanmakuColor(resolveDanmakuColorRaw(parts));

    // 将十进制颜色值转换为十六进制
    const color = `#${colorValue.toString(16).padStart(6, '0')}`;

    // 转换弹幕类型: 1=滚动(0), 5=顶部(1), 4=底部(2)
    let mode = 0; // 默认滚动
    if (type === 5) mode = 1; // 顶部
    else if (type === 4) mode = 2; // 底部

    const rawText = typeof comment?.m === 'string' ? comment.m : '';

    return {
      text: convertDanmakuText(rawText),
      time,
      color,
      border: false,
      mode,
    };
  });
}

// 默认弹幕设置
export const DEFAULT_DANMAKU_SETTINGS: DanmakuSettings = {
  enabled: true,
  opacity: 1,
  fontSize: 25,
  speed: 5,
  marginTop: 10,
  marginBottom: '50%',
  maxlength: 100,
  filterRules: [],
  unlimited: false,
  synchronousPlayback: false,
};

// 从 localStorage 读取弹幕设置
export function loadDanmakuSettings(): DanmakuSettings {
  if (typeof window === 'undefined') return DEFAULT_DANMAKU_SETTINGS;

  try {
    const saved = localStorage.getItem('danmaku_settings');
    let settings = DEFAULT_DANMAKU_SETTINGS;

    if (saved) {
      settings = { ...DEFAULT_DANMAKU_SETTINGS, ...JSON.parse(saved) };
    }

    return settings;
  } catch (error) {
    console.error('读取弹幕设置失败:', error);
  }
  return DEFAULT_DANMAKU_SETTINGS;
}

// 保存弹幕设置到 localStorage
export function saveDanmakuSettings(settings: DanmakuSettings): void {
  if (typeof window === 'undefined') return;

  try {
    localStorage.setItem('danmaku_settings', JSON.stringify(settings));
  } catch (error) {
    console.error('保存弹幕设置失败:', error);
  }
}

// 保存弹幕显示状态到 localStorage（独立的 key）
export function saveDanmakuDisplayState(enabled: boolean): void {
  if (typeof window === 'undefined') return;

  try {
    localStorage.setItem('danmaku_display_enabled', String(enabled));
  } catch (error) {
    console.error('保存弹幕显示状态失败:', error);
  }
}

// 读取弹幕显示状态
export function loadDanmakuDisplayState(): boolean | null {
  if (typeof window === 'undefined') return null;

  try {
    const saved = localStorage.getItem('danmaku_display_enabled');
    if (saved === null) return null;
    return saved === 'true';
  } catch (error) {
    console.error('读取弹幕显示状态失败:', error);
    return null;
  }
}

// 记忆上次选择的弹幕
export interface DanmakuMemory {
  videoTitle: string;
  animeId: number;
  episodeId: number;
  animeTitle: string;
  episodeTitle: string;
  timestamp: number;
  searchKeyword?: string; // 用户手动搜索时使用的关键词
}

// 保存弹幕选择记忆
export function saveDanmakuMemory(
  videoTitle: string,
  animeId: number,
  episodeId: number,
  animeTitle: string,
  episodeTitle: string,
  searchKeyword?: string // 可选的搜索关键词
): void {
  if (typeof window === 'undefined') return;

  try {
    const memory: DanmakuMemory = {
      videoTitle,
      animeId,
      episodeId,
      animeTitle,
      episodeTitle,
      timestamp: Date.now(),
      searchKeyword, // 保存搜索关键词
    };

    // 获取现有的记忆
    const memoriesJson = localStorage.getItem('danmaku_memories');
    const memories: Record<string, DanmakuMemory> = memoriesJson
      ? JSON.parse(memoriesJson)
      : {};

    // 保存新记忆
    memories[videoTitle] = memory;

    // 只保留最近 100 条记忆
    const entries = Object.entries(memories);
    if (entries.length > 100) {
      entries.sort((a, b) => b[1].timestamp - a[1].timestamp);
      const top100 = entries.slice(0, 100);
      const newMemories = Object.fromEntries(top100);
      localStorage.setItem('danmaku_memories', JSON.stringify(newMemories));
    } else {
      localStorage.setItem('danmaku_memories', JSON.stringify(memories));
    }
  } catch (error) {
    console.error('保存弹幕记忆失败:', error);
  }
}

// 读取弹幕选择记忆
export function loadDanmakuMemory(videoTitle: string): DanmakuMemory | null {
  if (typeof window === 'undefined') return null;

  try {
    const memoriesJson = localStorage.getItem('danmaku_memories');
    if (!memoriesJson) return null;

    const memories: Record<string, DanmakuMemory> = JSON.parse(memoriesJson);
    return memories[videoTitle] || null;
  } catch (error) {
    console.error('读取弹幕记忆失败:', error);
    return null;
  }
}
