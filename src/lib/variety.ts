import { chineseNumberToInt, parseSeasonFromTitle } from './season-parser';
import type { PlayRecord, SearchResult } from './types';

// @author yangxingdong 只解析目录原名，不从播放位置推断期号。
export const varietyGroups = ['全部', '正片', '加更', '其他'] as const;
export type VarietyGroup = typeof varietyGroups[number];
type Show = Partial<Pick<SearchResult, 'type_name' | 'class' | 'episodes_titles'>>;

export function isVariety(show?: Show | null): boolean {
  if (!show) return false;
  const genre = `${show.type_name || ''} ${show.class || ''}`;
  if (/动漫|动画|動漫|動畫|anime|电影|電影|短剧/i.test(genre)) return false;
  if (/综艺|綜藝|真人秀|脱口秀|脫口秀|variety|reality show/i.test(genre)) return true;
  if (/剧|劇|drama/i.test(genre)) return false;
  // 缺少分类时至少要有两条带期号的记录；文件名中的日期本身不能作证。
  let issues = 0;
  return !!show.episodes_titles?.some(t =>
    /第?\s*[\d一二三四五六七八九十]+\s*期/.test(t) && ++issues >= 2
  );
}

// 有的片源只写「沉浸上/下」，也有把版本放在期号前的，均不属于正片。
export const immersiveEdition = /[沉沈]浸(?:式?版|式|[上中下]|第?\d+期|$)/;
export const companionEdition = /陪看|送机篇|送機篇|首映篇|超前营业|超前營業|超前Vlog|母带大放送/i;
export const spinOffEdition = /课间游戏|課間遊戲|展演[版篇]|喜[脑腦]王/;

const specials = [
  ['沉浸版', immersiveEdition],
  ['其他', companionEdition],
  ['先导', /先导|先導|引导片/], ['预告', /预告|預告|预热|抢先看/],
  ['回顾', /回顾|回顧|回看|回放|重温/], ['纯享', /纯享|純享|直拍|舞台版/],
  ['花絮', /花絮|幕后|未播|彩排/], ['彩蛋', /彩蛋|抢鲜|超前看/],
  ['加更', /加更|加长版|加碼|加码|会员版|會員版|plus版|加料/i],
  ['其他', /特辑|特輯|番外|衍生|特别篇|特别版|精编|合集|福利|直播|访谈|精华|片段|收官宴|捣蛋(?:版|篇)?$/],
  ['其他', spinOffEdition],
] as const;

// 日期校验和剥离必须使用同一个完整字段。即使日期无效也不能取日号作期号。
export function splitBroadcastDate(text: string) {
  const match = text.match(/(^|\D)(第?((?:19|20)\d{2}|\d{2})[年./-]?(\d{2})[月./-]?(\d{2})(?!\d)日?期?)/);
  if (!match) return { date: null, withoutDate: text };
  const [, prefix, token, y, m, d] = match;
  const year = y.length === 2 ? `20${y}` : y;
  const stamp = `${year}${m}${d}`;
  const day = new Date(Date.UTC(Number(year), Number(m) - 1, Number(d)));
  const date = day.toISOString().slice(0, 10).replace(/-/g, '') === stamp ? stamp : null;
  // 2026-12期 是年份+期号，不是 20 年 26 月 12 日。
  if (!date && /^第?(?:19|20)\d{2}[年./-]\d{2}期$/.test(token)) return { date, withoutDate: text };
  const start = (match.index || 0) + prefix.length;
  return { date, withoutDate: text.slice(0, start) + text.slice(start + token.length) };
}

export function varietyEpisode(title: string) {
  const text = title.normalize('NFKC').replace(/\s/g, '');
  const { date, withoutDate } = splitBroadcastDate(text);
  const issueMatch = withoutDate.match(/(?:第|^|[^\d])(\d{1,4}|[一二三四五六七八九十]{1,3})期/);
  const issue = issueMatch ? chineseNumberToInt(issueMatch[1]) : null;
  // 集号只用于分类，不把它作为换源续播或跨源推算的期号。
  const ordinalEpisode = /第(?:\d{1,4}|[一二三四五六七八九]|[一二三四五六七八九]?十[一二三四五六七八九]?)集/.test(withoutDate);
  const part = text.match(/(?:期|篇|集|版|片|纯享|加更|正片|\d|^)[·_-]?[(【[]?([上中下])(?=$|[)】\]·:，,._-]|篇|集|半|部|纯享|加更|正片|花絮|版)/)?.[1] || '';
  const kind = specials.find(([, pattern]) => pattern.test(text))?.[0] ||
    (issue !== null || ordinalEpisode || /正片|完整版/.test(text) || (date && (part || !withoutDate)) ? '正片' : '未标注');
  const group: VarietyGroup = kind === '正片' || kind === '加更' ? kind : '其他';
  return { title, date, issue, part, kind, group };
}

export function varietyRows(show: Pick<SearchResult, 'episodes' | 'episodes_titles'>) {
  return (show.episodes || []).map((_, index) => ({
    ...varietyEpisode(show.episodes_titles?.[index]?.trim() || `片源第 ${index + 1} 条`),
    index,
  }));
}
export type VarietyRow = ReturnType<typeof varietyRows>[number];

// 只归一明确的季号；不合并加更版、同名的不同季或不同年份。
export function sameSeasonTitle(left: string, right: string) {
  const key = (text: string) => {
    const { cleanTitle, seasonNumber, year } = parseSeasonFromTitle(text.normalize('NFKC'));
    const name = cleanTitle.toLowerCase().replace(/[\s·:._-]/g, '');
    return name && JSON.stringify([name, seasonNumber, year]);
  };
  const a = key(left);
  return !!a && a === key(right);
}

// 同日经常有多个纯享/衍生条目，保留副标题和版本字样参与比对。
function edition(row: VarietyRow) {
  let text = row.title.normalize('NFKC').replace(/\s/g, '');
  if (row.date) text = text.replace(/第?(?:\d{4}|\d{2})[年./-]?\d{2}[月./-]?\d{2}日?期?/, '');
  if (row.issue !== null) text = text.replace(/第?[\d一二三四五六七八九十]+期/, '');
  return text.replace(/[()【】[\]·:._-]/g, '').replace(/(纯享|加更)版/g, '$1');
}

function compatible(a: VarietyRow, b: VarietyRow) {
  if (a.kind !== b.kind || a.part !== b.part) return false;
  if (a.date && b.date && a.date !== b.date) return false;
  if (a.issue !== null && b.issue !== null && a.issue !== b.issue) return false;
  if (!(a.date && a.date === b.date) && !(a.issue !== null && a.issue === b.issue)) return false;
  return edition(a) === edition(b);
}

function sameShow(a: Pick<SearchResult, 'title' | 'year'>, b: Pick<SearchResult, 'title' | 'year'>) {
  if (!a.title || !b.title || !sameSeasonTitle(a.title, b.title)) return false;
  return !/^\d{4}$/.test(a.year) || !/^\d{4}$/.test(b.year) || String(a.year) === String(b.year);
}

// 双向唯一才允许迁移进度；仅有片源序号、缺失分段、多个候选都交给用户选。
export function matchVariety(from: SearchResult, index: number, to: SearchResult): number | null {
  if (!sameShow(from, to)) return null;
  const previous = varietyRows(from);
  const current = previous[index];
  if (!current) return null;
  const matches = varietyRows(to).filter(row => compatible(current, row));
  if (matches.length !== 1 || previous.filter(row => compatible(matches[0], row)).length !== 1) return null;
  return matches[0].index;
}

// 记录按 source+id 读取，但 TVBox 的不同线路共享这一把键。先还原旧线路目录。
export function varietyRecordIndex(
  show: SearchResult, record: Pick<PlayRecord, 'title' | 'year' | 'index' | 'line'>
): number | null {
  if (!sameShow(show, record) || !Number.isInteger(record.index) || record.index < 1) return null;
  const index = record.index - 1;
  if ((show.activeLine || '') === (record.line || '')) {
    return index < show.episodes.length ? index : null;
  }
  if (!record.line) return null;
  const lines = show.lines?.filter(line => line.name === record.line);
  if (lines?.length !== 1) return null;
  return matchVariety({
    ...show, activeLine: record.line, episodes: lines[0].episodes, episodes_titles: lines[0].episodes_titles,
  }, index, show);
}

export function varietyProgressKey(show?: SearchResult | null) {
  return show && isVariety(show)
    ? `variety:${JSON.stringify([show.source, show.id, show.activeLine || ''])}`
    : null;
}

export function stepEpisode(
  rows: VarietyRow[], current: number, direction: 1 | -1, group: VarietyGroup,
  hidden?: (title: string) => boolean
) {
  // 「全部」只影响目录展示，切集跟随当前播放条目的分类。
  const playbackGroup = group === '全部' ? rows[current]?.group : group;
  for (let i = current + direction; i >= 0 && i < rows.length; i += direction) {
    const row = rows[i];
    if (row.group === playbackGroup && !hidden?.(row.title)) return i;
  }
  return -1;
}
