import { chineseNumberToInt, parseSeasonFromTitle } from '../season-parser';
import type { SearchResult } from '../types';
import { immersiveEdition, isVariety, varietyEpisode } from '../variety';
import { cleanEpisodeDisplayName } from './format';
import type { DanmakuAnime, DanmakuBangumi, DanmakuEpisode } from './types';

type Catalog = Pick<DanmakuBangumi, 'animeTitle' | 'episodes'>;
type Source = Pick<DanmakuAnime, 'animeTitle' | 'startDate'>;

// 弹幕平台在片名后追加年份、分类和 from；保留加更版、导演版等片名信息。
function showInfo(title: string) {
  const text = (title || '')
    .normalize('NFKC')
    .replace(/(】|\s+)from\s+[\w.-]+\s*$/i, '$1')
    .trim();
  const category = text.match(/【([^】]{1,12})】\s*$/)?.[1] || '';
  const kind = genre(category);
  const info = parseSeasonFromTitle(
    kind ? text.replace(/【[^】]+】\s*$/, '') : text
  );
  return {
    ...info,
    kind,
    name: info.cleanTitle.toLowerCase().replace(/[\s·:._-]/g, ''),
  };
}

function genre(category: string) {
  if (/电影|電影|movie|片$/i.test(category)) return 'film';
  if (/综艺|綜藝|真人秀/.test(category)) return 'variety';
  if (/动漫|動畫|动画|番剧|番劇|anime/i.test(category)) return 'animation';
  if (/剧|劇|TV|drama/i.test(category)) return 'series';
  return '';
}

// chineseNumberToInt 对无效数字默认返回 1，不能将这种结果当作第一集。
function invalidOrdinal(text: string) {
  return Array.from(
    text.matchAll(/([一二三四五六七八九十]+)\s*[季部期集话話]/g)
  ).some(
    ([, n]) =>
      !/^(?:[一二三四五六七八九]|[一二三四五六七八九]?十[一二三四五六七八九]?)$/.test(
        n
      )
  );
}

function seasonOf(text = '') {
  const se = text.match(/S(\d{1,3})[ ._-]*E\d/i);
  return se ? Number(se[1]) : parseSeasonFromTitle(text).seasonNumber;
}

export function matchesDanmakuSource(
  video: SearchResult,
  index: number,
  source: Source
) {
  const v = showInfo(video.title);
  const d = showInfo(source.animeTitle);
  if (
    !v.name ||
    v.name !== d.name ||
    invalidOrdinal(video.title) ||
    invalidOrdinal(source.animeTitle)
  )
    return false;
  const kind = genre(video.type_name || '');
  if (kind && d.kind && kind !== d.kind) return false;
  const year = Number(video.year) || v.year;
  const start = Number(source.startDate?.match(/^(?:19|20)\d{2}/)?.[0]);
  if (year && ((d.year && year !== d.year) || (start && year !== start)))
    return false;
  const season = seasonOf(video.episodes_titles?.[index]) ?? v.seasonNumber;
  if (d.seasonNumber != null) return d.seasonNumber === season;
  // 合集可由 SxxExx 自证季号，单季综艺不能仅凭节目名推测是哪一季。
  return season == null || !isVariety(video);
}

// 仅去掉开头的平台，不得吞掉分集名内的【下】或【加更】。
function label(text: string) {
  return (text || '')
    .normalize('NFKC')
    .trim()
    .replace(/^(?:【[\w .+-]+】\s*)+/, '');
}

const dateToken = /第?(?:\d{4}|\d{2})[年./-]?\d{2}[月./-]?\d{2}日?期?/;
const editionToken =
  /纯享|加更|加长|会员|特辑|回顾|花絮|预告|精简|精编|彩蛋|番外|抢先|先导|未播|直拍|特别版|特别篇|导演版|删减|合集/;

function varietyKey(raw: string, year: number | null) {
  let text = label(raw).replace(/\s/g, '');
  // 部分平台用「1112第5期（上）」；仅在年份明确且紧接期号时识别月日。
  const short = text.match(
    /^(\d{4})(?=第(?:\d{1,4}|[一二三四五六七八九十]{1,3})期)/
  );
  if (short) {
    if (!year || year < 1900 || year > 2100 || !Number.isInteger(year))
      return null;
    const stamp = `${year}${short[1]}`;
    if (varietyEpisode(stamp).date !== stamp) return null;
    const rest = text.slice(4);
    const explicit = varietyEpisode(rest).date;
    if (explicit && explicit !== stamp) return null;
    text = explicit ? rest : stamp + rest;
  }
  const { date } = varietyEpisode(text);
  // 日期可能附在简介末尾；简介里的数字与人名不是期号或版本。
  const body = date ? text.replace(dateToken, '') : text;
  const [head, ...description] = body.split(':');
  const row = varietyEpisode(head);
  const extra = description.join(':');
  if (
    invalidOrdinal(head) ||
    editionToken.test(extra) ||
    immersiveEdition.test(extra) ||
    /第[\d一二三四五六七八九十]+期/.test(extra)
  )
    return null;
  if (!date && row.issue == null && row.kind !== '先导') return null;
  if (!date && /\d{6,}/.test(head)) return null;
  let edition = head
    .replace(/第?[\d一二三四五六七八九十]+期/, '')
    .replace(/[()【】[\]·:._-]/g, '')
    .replace(/(纯享|加更)版/g, '$1');
  // 「甲纯享」与「纯享·甲」是同一版本；不能把甲、乙两段合并。
  if (edition.includes('纯享')) edition = '纯享:' + edition.replace('纯享', '');
  return {
    date,
    issue: row.issue,
    part: row.part,
    edition,
    pilot: row.kind === '先导',
  };
}

type VarietyKey = ReturnType<typeof varietyKey>;
function sameIssue(a: VarietyKey, b: VarietyKey): boolean {
  if (!a || !b || a.part !== b.part || a.edition !== b.edition) return false;
  if (a.date && b.date && a.date !== b.date) return false;
  if (a.issue != null && b.issue != null) return a.issue === b.issue;
  return (
    !!(a.date && a.date === b.date) ||
    (a.pilot && b.pilot && a.issue === b.issue)
  );
}

function seriesKey(raw: string, showSeason: number | null) {
  const text = label(raw);
  if (
    !text ||
    invalidOrdinal(text) ||
    editionToken.test(text) ||
    /(?:OVA|OAD|SP|PV|特别|特別|特典|总集|第?\d+期)/i.test(text)
  )
    return null;
  const se = text.match(/S(\d{1,3})[ ._-]*E(\d{1,4}(?:\.\d+)?)(?!\d)/i);
  const season = se ? Number(se[1]) : seasonOf(text);
  if (season != null && showSeason != null && season !== showSeason)
    return null;
  const number =
    text.match(
      /(?:第|^)\s*(\d{1,4}(?:\.\d+)?|[一二三四五六七八九十]{1,3})\s*[集话話]/
    ) || text.match(/^(?:E(?:P)?\s*)?(\d{1,4}(?:\.\d+)?)(?=$|[\s:（(【])/i);
  const token = se || number;
  if (!token) return null;
  const value = se ? se[2] : token[1];
  const episode = /^\d/.test(value) ? Number(value) : chineseNumberToInt(value);
  const rest = text.slice((token.index || 0) + token[0].length);
  if (
    /^\s*(?:[至到~+-]\s*第?\d|E\d|[(【[]\s*[一二三四五六七八九十\d])/i.test(
      rest
    ) ||
    /第\s*[\d一二三四五六七八九十]+\s*[集话話]|S\d+E\d/i.test(rest)
  )
    return null;
  const part =
    rest.match(/^[\s:·_-]*[(【[]?([上中下])(?=$|[)】\]篇半部集: ·])/i)?.[1] ||
    '';
  return JSON.stringify([season ?? showSeason, episode, part]);
}

// 同一个分集键在任一侧出现两次都不能自动选。映射一次建好，分集名复用。
function uniqueEpisodes<T>(rows: T[], key: (row: T) => string | null) {
  const byKey = new Map<string, T | null>();
  for (const row of rows) {
    const k = key(row);
    if (k) byKey.set(k, byKey.has(k) ? null : row);
  }
  return byKey;
}

function seriesMap(video: SearchResult, catalog: Catalog) {
  const vSeason = showInfo(video.title).seasonNumber;
  const dSeason = showInfo(catalog.animeTitle).seasonNumber;
  const titles = video.episodes_titles || [];
  const keys = titles.map((t) => seriesKey(t, vSeason));
  const unique = uniqueEpisodes(keys, (key) => key);
  const target = uniqueEpisodes(catalog.episodes, (e) =>
    seriesKey(e.episodeTitle, dSeason)
  );
  return keys.map((k) => (k && unique.get(k) ? target.get(k) ?? null : null));
}

export function seriesEpisodeNames(video: SearchResult, catalog: Catalog) {
  return seriesMap(video, catalog).map((ep, i) =>
    ep && matchesDanmakuSource(video, i, catalog)
      ? cleanEpisodeDisplayName(ep.episodeTitle) || undefined
      : undefined
  );
}

export function matchDanmakuEpisode(
  video: SearchResult,
  index: number,
  catalog: Catalog
): DanmakuEpisode | null {
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= video.episodes.length ||
    !catalog?.episodes?.length ||
    !matchesDanmakuSource(video, index, catalog)
  )
    return null;
  const titles = video.episodes_titles || [];
  const episodes = catalog.episodes;
  const ids = new Set(episodes.map((ep) => ep.episodeId));
  if (ids.size !== episodes.length) return null;
  if (isVariety(video)) {
    const year =
      Number(video.year) ||
      showInfo(video.title).year ||
      showInfo(catalog.animeTitle).year;
    const key = (title: string) => varietyKey(title, year);
    const current = key(titles[index]);
    if (!current) return null;
    const candidates = episodes.map((e) => key(e.episodeTitle));
    const hits = candidates
      .map((key, i) => (sameIssue(current, key) ? i : -1))
      .filter((i) => i >= 0);
    if (hits.length !== 1) return null;
    const found = candidates[hits[0]];
    if (titles.filter((t) => sameIssue(key(t), found)).length !== 1)
      return null;
    return episodes[hits[0]];
  }
  if (
    video.episodes.length === 1 &&
    episodes.length === 1 &&
    genre(video.type_name || '') === 'film'
  ) {
    const feature =
      /^(?:正片|国语|中字|HD|BD|蓝光|超清|高清|\d{3,4}p|4k|播放|电影)$/i;
    const main = (s: string) =>
      feature.test(label(s)) || label(s) === video.title;
    return main(titles[0]) && main(episodes[0].episodeTitle)
      ? episodes[0]
      : null;
  }
  return seriesMap(video, catalog)[index] ?? null;
}
