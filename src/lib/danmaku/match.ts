import { cleanEpisodeDisplayName } from './format';
import type { DanmakuAnime, DanmakuBangumi, DanmakuEpisode } from './types';
import { chineseNumberToInt, parseSeasonFromTitle } from '../season-parser';
import type { SearchResult } from '../types';
import { companionEdition, immersiveEdition, isVariety, spinOffEdition, splitBroadcastDate, varietyEpisode } from '../variety';
import type { VarietyHints } from '../variety-guide';

type Catalog = Pick<DanmakuBangumi, 'animeTitle' | 'episodes'> &
  Partial<Pick<DanmakuBangumi, 'animeId' | 'bangumiId'>>;
type Source = Pick<DanmakuAnime, 'animeTitle' | 'startDate'> &
  Partial<Pick<DanmakuAnime, 'animeId' | 'bangumiId' | 'typeDescription' | 'type'>>;

const nameKey = (s: string) => s.toLowerCase().replace(/[\s·:._-]/g, '');

// 只合并重复的同一年份，不吞掉续集数字、数字片名或版本名。
function showInfo(title: string) {
  const text = (title || '')
    .normalize('NFKC')
    .replace(/(】|\s+)from\s+[\w.-]+\s*$/i, '$1')
    .trim();
  const category = text.match(/【([^】]{1,12})】\s*$/)?.[1] || '';
  const kind = genre(category);
  const raw = (kind ? text.replace(/【[^】]+】\s*$/, '') : text).trim();
  const info = parseSeasonFromTitle(raw);
  let { cleanTitle, year, seasonNumber } = info;
  if (!cleanTitle && year) {
    cleanTitle = String(year);
    year = null;
  } else if (year && cleanTitle.endsWith(String(year))) {
    const base = cleanTitle.slice(0, -4).trim();
    if (base && !/\d$/.test(base)) cleanTitle = base;
  }
  // “节目2季”是显式季号，“节目2”则可能是另一部电影。
  const bare = cleanTitle.match(/^(.*[^\d第])(\d{1,2})季$/);
  if (bare && seasonNumber == null) {
    cleanTitle = bare[1].trim();
    seasonNumber = Number(bare[2]);
  }
  return { cleanTitle, year, seasonNumber, kind, name: nameKey(cleanTitle) };
}

type ShowInfo = ReturnType<typeof showInfo>;

function seasonAlias(a: ShowInfo, b: ShowInfo) {
  const [plain, numbered] = a.seasonNumber == null ? [a, b] : [b, a];
  const n = numbered.seasonNumber;
  return plain.seasonNumber == null && n != null && n > 0 && n < 100 &&
    !/\d$/.test(numbered.name) && plain.name === numbered.name + n;
}

function themeBase(title: string) {
  const theme = title.match(/^(.+?)[·:](.{1,16}季)$/);
  if (!theme || editionToken.test(theme[2]) || companionEdition.test(theme[2]) || /沉浸|衍生|特别|第|\d/.test(theme[2])) return '';
  return theme[1].trim();
}

export function danmakuMainTitle(video: SearchResult) {
  const { cleanTitle } = showInfo(video.title);
  const base = (isVariety(video) && themeBase(cleanTitle)) || cleanTitle;
  return base && base !== video.title.trim() ? base : '';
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

// 搜索结果只决定是否可以查目录，不能用“同年”替代分集校验。
export function danmakuSourceTier(
  video: SearchResult,
  index: number,
  source: Source
): 'exact' | 'verify' | null {
  const v = showInfo(video.title);
  const d = showInfo(source.animeTitle);
  if (!v.name || !d.name || invalidOrdinal(video.title) || invalidOrdinal(source.animeTitle))
    return null;
  const variety = isVariety(video);
  const kind = variety ? 'variety' : genre(video.type_name || '') || v.kind;
  const category = d.kind || genre(source.typeDescription || source.type || '');
  if (kind && category && kind !== category) return null;
  const year = Number(video.year) || v.year;
  const start = Number(source.startDate?.match(/^(?:19|20)\d{2}/)?.[0]);
  const sourceYear = d.year || start;
  if ((year && v.year && year !== v.year) || (d.year && start && d.year !== start) ||
      (year && sourceYear && year !== sourceYear)) return null;
  const season = seasonOf(video.episodes_titles?.[index]) ?? v.seasonNumber;
  if (v.seasonNumber != null && v.seasonNumber !== season) return null;
  if (d.seasonNumber != null && season != null && d.seasonNumber !== season) return null;
  if (v.name === d.name && (d.seasonNumber === season || (!variety && d.seasonNumber == null)))
    return 'exact'; // 合集仍需由分集的 SxxExx 自证季号。
  if (!variety || !year || year !== sourceYear) return null;
  // 仅综艺同年时，允许「节目3」与「节目第3季」进入目录复核。数字本身不是同季证据。
  if (seasonAlias(v, d)) return 'verify';
  // 主题季只允许完整主标题相等，不做包含或相似度匹配。
  if (v.name === d.name || nameKey(themeBase(d.cleanTitle)) === v.name ||
      nameKey(themeBase(v.cleanTitle)) === d.name) return 'verify';
  return null;
}

export function matchesDanmakuSource(video: SearchResult, index: number, source: Source) {
  return danmakuSourceTier(video, index, source) === 'exact';
}

// 仅去掉开头的平台，不得吞掉分集名内的【下】或【加更】。
function label(text: string) {
  return (text || '')
    .normalize('NFKC')
    .trim()
    .replace(/^(?:【[\w .+-]+】\s*)+/, '');
}

const editionToken =
  /[纯純]享|加更|加[长長]|[会會][员員]|特[辑輯]|回[顾顧]|花絮|[预預]告|精[简簡编編]|彩蛋|番外|[抢搶]先|先[导導]|未播|直拍|特[别別][版篇]|[导導]演版|删减|合集/;

const episodeOrdinal = /第\s*[\d一二三四五六七八九十]+\s*[集话話]/;

// 仅综艺目录中形如「第1集：第1期 副标题」的同号双标，才可按两种编号查询。
// 原名仍用于回显和缓存；不把单独的集号和期号互换。
function dualOrdinal(text: string, unit: '集' | '期') {
  const pair = text.match(/^第\s*(\d{1,4}|[一二三四五六七八九十]{1,3})\s*集\s*:\s*第\s*(\d{1,4}|[一二三四五六七八九十]{1,3})\s*期(?=$|[\s:])/);
  if (!pair || invalidOrdinal(text)) return text;
  const n = chineseNumberToInt(pair[1]);
  const tail = text.slice(pair[0].length).replace(/^[\s:]+/, '');
  if (!n || n !== chineseNumberToInt(pair[2]) || varietyEpisode(text).kind !== '正片' ||
      /[\d一二三四五六七八九十]+\s*[集话話期季部]|S\d+[ ._-]*E\d|特别|特別|特典|总集|\b(?:SP|PV|OVA|OAD)\b/i.test(tail) ||
      /^(?:[(【[]?[上中下]|[至到~+—–-]|\d)/.test(tail)) return '';
  return `第${n}${unit}:${tail}`;
}

function varietyKey(raw: string, year: number | null, show: ReturnType<typeof showInfo>) {
  let text = dualOrdinal(label(raw), '期');
  // 只剥掉与当前作品相符的片名前缀；不要把「花絮 第1期上」当作正片。
  const start = text.search(/第\s*[\d一二三四五六七八九十]+\s*期/);
  if (start > 0 && !/^\d/.test(text)) {
    const prefix = showInfo(text.slice(0, start).replace(/[:·-]\s*$/, ''));
    if (prefix.name === show.name && prefix.seasonNumber === show.seasonNumber &&
        (!prefix.year || prefix.year === year)) text = text.slice(start);
  }
  // 部分目录用空格而非冒号分隔分段与简介。版本词仍要检查。
  text = text.replace(/(第\s*[\d一二三四五六七八九十]+\s*期\s*[(【[]?[上中下][)】\]]?)\s+(?=[^:上中下\d])/, '$1:')
    .replace(/\s/g, '');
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
  // 日期可能附在简介末尾；简介里的数字与人名不是期号或版本。
  const { date, withoutDate: body } = splitBroadcastDate(text);
  if ((!date && body !== text) || (date && splitBroadcastDate(body).withoutDate !== body)) return null;
  const [head, ...description] = body.split(':');
  const row = varietyEpisode(head);
  const extra = description.join(':');
  if (
    invalidOrdinal(head) ||
    companionEdition.test(extra) || spinOffEdition.test(extra) || episodeOrdinal.test(extra) ||
    /加码|加碼|直播回放|捣蛋(?:版|篇|$)/.test(extra) ||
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

// 无明确季号时，只有两边都能核对的独立正片日期才作证。
// 用日期和分段各建一次索引；同一期的上中下、重复项和衍生版不重复计票。
function confirmsSeason(left: VarietyKey[], right: VarietyKey[], year: number | null) {
  const anchor = (row: VarietyKey) =>
    row?.date && row.date.startsWith(String(year)) && row.edition === row.part
      ? row.date + row.part : null;
  const a = uniqueEpisodes(left, anchor);
  const b = uniqueEpisodes(right, anchor);
  const dates = new Set<string>();
  const issues = new Set<number>();
  for (const row of left) {
    const id = anchor(row);
    if (!id || !row?.date || !a.get(id) || dates.has(row.date)) continue;
    const other = b.get(id);
    if (!other || !sameIssue(row, other)) continue;
    const issue = row.issue ?? other.issue;
    if (issue != null) {
      if (issues.has(issue)) continue;
      issues.add(issue);
    } else if (row.part) continue;
    dates.add(row.date);
    if (dates.size >= 2) return true;
  }
  return false;
}

function seriesKey(raw: string, showSeason: number | null) {
  const text = label(raw);
  if (
    !text ||
    invalidOrdinal(text) ||
    editionToken.test(text) || spinOffEdition.test(text) ||
    companionEdition.test(text) || immersiveEdition.test(text) ||
    /(?:OVA|OAD|SP|PV|特别|特別|特典|总集|第?\s*[\d一二三四五六七八九十]+\s*期)/i.test(text)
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
  // 中英文重复标号不择一取用，避免「第10集 S01E01」被识别成第1集。
  if (!token || (se && number)) return null;
  const value = se ? se[2] : token[1];
  const episode = /^\d/.test(value) ? Number(value) : chineseNumberToInt(value);
  const rest = text.slice((token.index || 0) + token[0].length);
  if (
    /^\s*(?:[至到~+—–-]\s*第?\d|E\d|[(【[]\s*[一二三四五六七八九十\d])/i.test(rest) ||
    /[\d一二三四五六七八九十]+(?:\.\d+)?\s*[集话話]|S\d+[ ._-]*E\d/i.test(rest)
  )
    return null;
  const part = rest.match(/^[\s:·_—–-]*[(【[]?([上中下])(?=$|[)】\]篇半部集:·\s,._—–-])/)?.[1] || '';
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
  const variety = isVariety(video);
  const key = (title: string, season: number | null) =>
    seriesKey(variety ? dualOrdinal(label(title), '集') : title, season);
  const keys = titles.map((t) => key(t, vSeason));
  const unique = uniqueEpisodes(keys, (k) => k);
  const target = uniqueEpisodes(catalog.episodes, (e) => key(e.episodeTitle, dSeason));
  return keys.map((k) => (k && unique.get(k) ? target.get(k) ?? null : null));
}

// 多源自动选择只用于片源原名明确标号的正片。日期映射、弱季号仍使用原有的消歧规则。
export function canCompareSources(video: SearchResult, index: number, sources: Source[]) {
  const show = showInfo(video.title);
  const year = Number(video.year) || show.year;
  if (!year || !sources.every(source => {
    const info = showInfo(source.animeTitle);
    return (info.year || Number(source.startDate?.slice(0, 4))) === year &&
      (danmakuSourceTier(video, index, source) === 'exact' ||
        (isVariety(video) && seasonAlias(show, info) && danmakuSourceTier(video, index, source) === 'verify'));
  })) return false;
  const title = label(video.episodes_titles?.[index] || '');
  if (episodeOrdinal.test(title)) return !!seriesKey(title, show.seasonNumber);
  if (!isVariety(video)) return false;
  const key = varietyKey(title, year, show);
  return !!key?.issue && key.edition === key.part;
}

// 片源只有期号时，两个目录虽能各自命中，也不能自动跨播出日期选择。
export function conflictingBroadcastDates(video: SearchResult, episodes: DanmakuEpisode[]) {
  if (!isVariety(video) || episodes.length < 2) return false;
  const show = showInfo(video.title);
  const dates = episodes.map(ep => varietyKey(ep.episodeTitle, Number(video.year) || show.year, show)?.date);
  return new Set(dates.filter(Boolean)).size > 1;
}

// 有些聚合目录在每期简介尾部都附上同一个首播日。只作为已核实正片的备用镜像：
// 本集及另一期的完整标题（含副标题）必须相同，不删除片源日期，不修正单独的日期冲突。
export function matchVarietyMirror(
  video: SearchResult, index: number, primary: { catalog: Catalog; episode: DanmakuEpisode },
  other: Catalog, source: Source
): DanmakuEpisode | null {
  if (!isVariety(video) || !canCompareSources(video, index, [primary.catalog, source, other]) ||
      !matchesDanmakuSource(video, index, primary.catalog) ||
      new Set(other.episodes.map(e => e.episodeId)).size !== other.episodes.length) return null;
  const show = showInfo(video.title);
  const year = Number(video.year) || show.year;
  const main = (title: string) => {
    const key = varietyKey(title, year, show);
    return key?.issue && key.edition === key.part ? `${key.issue}:${key.part}` : null;
  };
  const byMain = (catalog: Catalog) => uniqueEpisodes(catalog.episodes, e => main(e.episodeTitle));
  const first = byMain(primary.catalog);
  const second = byMain(other);
  const target = main(primary.episode.episodeTitle);
  if (!target || first.get(target) !== primary.episode || main(video.episodes_titles?.[index] || '') !== target) return null;
  const mirror = second.get(target);
  const tail = /\s+((?:19|20)\d{2}-\d{2}-\d{2}期)$/;
  const stamp = mirror?.episodeTitle.trim().match(tail)?.[1];
  if (!mirror || !stamp || !stamp.startsWith(String(year))) return null;
  // 只接受全部可识别正片都标同一日期的目录，混用真实日期的一律不覆盖。
  if (Array.from(second.values()).some(row => !row || row.episodeTitle.trim().match(tail)?.[1] !== stamp))
    return null;
  const equal = (id: string) => {
    const a = first.get(id), b = second.get(id);
    if (!a || !b) return false;
    const name = label(a.episodeTitle);
    return /:.{2,}/.test(name) && label(b.episodeTitle).replace(tail, '') === name;
  };
  if (!equal(target)) return null;
  const issue = target.split(':')[0];
  return Array.from(first.keys()).some(id => id.split(':')[0] !== issue && equal(id)) ? mirror : null;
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
  catalog: Catalog,
  source?: Source,
  hints?: VarietyHints
): DanmakuEpisode | null {
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= video.episodes.length ||
    !catalog?.episodes?.length
  )
    return null;
  const tier = danmakuSourceTier(video, index, catalog);
  const searchTier = source ? danmakuSourceTier(video, index, source) : tier;
  if (!tier || !searchTier) return null;
  if (source) {
    const from = showInfo(source.animeTitle);
    const to = showInfo(catalog.animeTitle);
    const year = from.year || Number(source.startDate?.slice(0, 4));
    if ((year && to.year && year !== to.year) || (from.kind && to.kind && from.kind !== to.kind) ||
        (from.seasonNumber != null && to.seasonNumber != null && from.seasonNumber !== to.seasonNumber)) return null;
  }
  const titles = video.episodes_titles || [];
  const episodes = catalog.episodes;
  const ids = new Set(episodes.map((ep) => ep.episodeId));
  if (ids.size !== episodes.length) return null;
  if (isVariety(video)) {
    // 按集编号的综艺不能按「期」或数组下标猜；两端都要明确标出集号。
    if (episodeOrdinal.test(titles[index] || '')) {
      if (tier !== 'exact' || searchTier !== 'exact') return null;
      const ep = seriesMap(video, catalog)[index];
      return ep && episodeOrdinal.test(ep.episodeTitle) ? ep : null;
    }
    const year =
      Number(video.year) ||
      showInfo(video.title).year ||
      showInfo(catalog.animeTitle).year;
    const show = showInfo(video.title);
    const key = (title: string) => varietyKey(title, year, show);
    const raw = titles.slice(0, video.episodes.length).map(key);
    // 同一正片的另一种日期标签只复用已独立核实的下段，不能影响原条目的反向唯一性。
    const alias = hints?.[index];
    if (alias && alias !== 'blocked' && alias.aliasOf !== undefined) {
      const current = raw[index];
      const lower = hints?.[alias.aliasOf];
      if (tier !== 'exact' || searchTier !== 'exact' || !current || current.issue !== null ||
          current.date !== alias.date || current.part !== '下' || current.edition !== '下' ||
          alias.part !== '下' || !lower || lower === 'blocked' || lower.aliasOf !== undefined ||
          lower.issue !== alias.issue || lower.part !== '下' || lower.date === alias.date) return null;
      const upper = hints?.findIndex(h => h && h !== 'blocked' && h.aliasOf === undefined &&
        h.date === alias.date && h.issue === alias.issue && h.part === '上');
      if (upper === undefined || upper < 0) return null;
      const verifiedPart = (i: number, part: string) => {
        const ep = matchDanmakuEpisode(video, i, catalog, source, hints);
        const k = ep && key(ep.episodeTitle);
        return k?.issue === alias.issue && k.edition === part && k.part === part ? ep : null;
      };
      return verifiedPart(upper, '上') && verifiedPart(alias.aliasOf, '下');
    }
    const keys = raw.map((row, i) => {
      const hint = hints?.[i];
      if (!hint || !row || row.issue !== null || row.edition !== row.part) return row;
      if (hint !== 'blocked' && hint.aliasOf !== undefined) return null;
      if (hint === 'blocked' || hint.date !== row.date || (row.part && row.part !== hint.part)) return null;
      return { ...row, issue: hint.issue, part: hint.part, edition: hint.part };
    });
    const current = keys[index];
    if (!current) return null;
    const candidates = episodes.map((e) => key(e.episodeTitle));
    // 有的目录把同一天重复附在多期简介后。不能用补出的期号绕开日期歧义。
    if (current !== raw[index] && candidates.some(other =>
      other && other.edition === current.edition && other.issue !== null && other.date &&
      ((other.issue === current.issue) !== (other.date === current.date))
    )) return null;
    // 两边原名都只有日期时，不因第三方补了「上/下」而破坏原有的一对一匹配。
    // 同日另有分段、同一期另有候选则仍有歧义，不能优先取其中一条。
    const original = raw[index];
    const directDate = (other: VarietyKey) => original && !original.part &&
      other?.issue === null && sameIssue(original, other);
    const useOriginal = current !== original && candidates.some(directDate);
    if (useOriginal && candidates.some(other => other && other.edition === other.part &&
        !directDate(other) && (other.date === current.date || other.issue === current.issue))) return null;
    const left = useOriginal ? raw : keys;
    const hits = candidates
      .map((key, i) => (sameIssue(left[index], key) ? i : -1))
      .filter((i) => i >= 0);
    if (hits.length !== 1) return null;
    // 原名没有分段时，同日多段仍有歧义。原名有分段也不能忽略同日异期。
    if (current !== original && candidates.some((other, i) =>
      i !== hits[0] && other && other.edition === other.part && other.date === current.date &&
      (!original?.part || !other.part || (other.issue !== null && other.issue !== current.issue))
    )) return null;
    const found = candidates[hits[0]];
    if (left.filter((k) => sameIssue(k, found)).length !== 1) return null;
    if ((tier === 'verify' || searchTier === 'verify') && !confirmsSeason(left, candidates, year)) {
      // 搜索写「节目3」、同一平台的详情写「节目 第3季」且未标播出日。
      // 只允许同一作品的明确期号；不为纯日期、推算期号或衍生版本放宽规则。
      if (!source || searchTier !== 'exact' || !seasonAlias(show, showInfo(catalog.animeTitle)) ||
          !source.animeId || source.animeId !== catalog.animeId || !source.bangumiId ||
          source.bangumiId !== catalog.bangumiId || !original?.issue || original.edition !== original.part ||
          found?.issue !== original.issue || found.date) return null;
      const mainKey = (row: VarietyKey) => row?.issue && row.edition === row.part
        ? `${row.issue}:${row.part}` : null;
      const main = uniqueEpisodes(raw, mainKey);
      const other = uniqueEpisodes(candidates, mainKey);
      const corroborated = Array.from(main).some(([id, row]) => {
        const peer = other.get(id);
        return row && row.issue !== original.issue && peer && !peer.date && sameIssue(row, peer);
      });
      if (!corroborated) return null;
    }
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
