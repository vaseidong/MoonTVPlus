import { parseSeasonFromTitle } from './season-parser';
import type { SearchResult } from './types';
import type { VarietyRow } from './variety';
import { isVariety, sameSeasonTitle, splitBroadcastDate, varietyRows } from './variety';

// 仅在本次播放目录内使用；不改变原名、下标、换源进度或缓存键。
export type Airing = { date: string; issue: number; part: string };
export type VarietyHints = ReadonlyArray<Airing | 'blocked' | null>;

type Evidence = { row: VarietyRow; source: string };

function seasonYear(show: SearchResult) {
  const parsed = parseSeasonFromTitle(show.title.normalize('NFKC'));
  const year = /^(19|20)\d{2}$/.test(show.year) ? Number(show.year) : parsed.year;
  if (!year || (parsed.year && parsed.year !== year)) return null;
  return String(year);
}

// 只接收片源原名里明示的日期、期号和分段；不使用简介、顺序或同日纯享的期号。
function simpleMain(row: VarietyRow) {
  if (row.kind !== '正片' || !row.date) return false;
  const text = row.title.normalize('NFKC').replace(/\s/g, '');
  const { withoutDate } = splitBroadcastDate(text);
  // 先匹配完整期号再处理分段标点，不能把「第1-2期」拼成「第12期」。
  const ordinal = /^第?(?:\d{1,4}|[一二三四五六七八九]|[一二三四五六七八九]?十[一二三四五六七八九]?)期/;
  if (row.issue !== null && (row.issue <= 0 || !ordinal.test(withoutDate))) return false;
  const rest = row.issue === null ? withoutDate : withoutDate.replace(ordinal, '');
  return rest.replace(/[()【】[\]·._-]/g, '') === row.part;
}

export function varietyGuide(video: SearchResult, sources: SearchResult[]) {
  const rows = varietyRows(video);
  const hints: Array<VarietyHints[number]> = rows.map(() => null);
  const year = seasonYear(video);
  if (!year || !isVariety(video) || !rows.some(r => r.date && r.issue === null && simpleMain(r)))
    return { rows, hints };

  const days = new Map<string, Evidence[]>();
  const datesByIssue = new Map<string, Set<string>>();
  const issueKey = (r: VarietyRow) => `${r.issue}:${r.part}`;
  for (const source of sources) {
    if (!source.source || source.source === video.source || !source.title || !isVariety(source) ||
        !sameSeasonTitle(video.title, source.title) || seasonYear(source) !== year ||
        (video.douban_id && source.douban_id && video.douban_id !== source.douban_id) ||
        (video.tmdb_id && source.tmdb_id && video.tmdb_id !== source.tmdb_id) ||
        !source.episodes?.length || source.episodes.length !== source.episodes_titles?.length) continue;
    for (const row of varietyRows(source)) {
      if (!row.date?.startsWith(year)) continue;
      const list = days.get(row.date) || [];
      list.push({ source: source.source, row });
      days.set(row.date, list);
      if (row.issue !== null && simpleMain(row)) {
        const key = issueKey(row);
        const dates = datesByIssue.get(key) || new Set<string>();
        dates.add(row.date);
        datesByIssue.set(key, dates);
      }
    }
  }

  for (const row of rows) {
    if (!row.date || row.issue !== null || !simpleMain(row)) continue;
    const peers = days.get(row.date);
    if (!peers) continue;
    const mains = peers.filter(e => e.row.kind === '正片');
    if (!mains.length) {
      // 有些源把整季加更、花絮也写成裸日期；两个不同站点一致且无正片反证才改分组。
      const { kind, group } = peers[0].row;
      if (!row.part && peers.every(e => e.row.kind !== '未标注' && e.row.group === group) &&
          new Set(peers.map(e => e.source)).size >= 2) {
        const label = peers.every(e => e.row.kind === kind) ? kind : '其他';
        rows[row.index] = { ...row, kind: label, group };
        hints[row.index] = 'blocked';
      }
      continue;
    }
    const matching = mains.filter(e => !row.part || e.row.part === row.part);
    const anchors = matching.filter(e => e.row.issue !== null && simpleMain(e.row));
    if (!anchors.length) continue;
    const anchor = anchors[0].row;
    if (anchor.issue === null) continue;
    // 本源已有重复日期或同一期同一段时，不得再把另一条裸日期映射到它。
    const collision = rows.some(other => other.index !== row.index && other.kind === '正片' &&
      ((other.date === row.date && (!row.part || !other.part || row.part === other.part)) ||
        (other.issue === anchor.issue && other.part === anchor.part)));
    // 未分段的同日记录不能用来推断分段，但它的期号仍能否定错误映射。
    const conflictingIssue = mains.some(({ row: peer }) =>
      peer.issue !== null && peer.issue !== anchor.issue);
    if (collision || conflictingIssue || matching.some(e =>
          (e.row.part || e.row.issue !== null) && e.row.part !== anchor.part) ||
        datesByIssue.get(issueKey(anchor))?.size !== 1 ||
        new Set(matching.map(e => e.source)).size !== matching.length) {
      hints[row.index] = 'blocked';
      continue;
    }
    hints[row.index] = { date: row.date, issue: anchor.issue, part: anchor.part };
  }
  return { rows, hints };
}
