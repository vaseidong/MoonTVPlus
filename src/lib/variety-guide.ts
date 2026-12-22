import { parseSeasonFromTitle } from './season-parser';
import type { SearchResult } from './types';
import type { VarietyRow } from './variety';
import { isVariety, sameSeasonTitle, splitBroadcastDate, varietyRows } from './variety';

// 仅在本次播放目录内使用；不改变原名、下标、换源进度或缓存键。
export type Airing = { date: string; issue: number; part: string; aliasOf?: number };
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

  // 有的目录同时收录「当日上、当日下、次日」；次日已核实为同一期下段。
  // 只关联这类重复标签，不从上段单独推断下段，也不覆盖已有映射或冲突。
  for (const row of rows) {
    if (hints[row.index] !== null || !row.date || row.part !== '下' || row.issue !== null || !simpleMain(row)) continue;
    const day = row.date;
    const sameDay = rows.filter(r => r.date === day && r.kind === '正片');
    const upper = sameDay.find(r => r.part === '上');
    if (sameDay.length !== 2 || !upper) continue;
    const first = hints[upper.index];
    if (!first || first === 'blocked' || first.part !== '上') continue;
    const next = new Date(Date.UTC(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6) + 1))
      .toISOString().slice(0, 10).replace(/-/g, '');
    const nextDay = rows.filter(r => r.date === next && r.kind === '正片');
    if (nextDay.length !== 1 || nextDay[0].part) continue;
    const lower = hints[nextDay[0].index];
    if (!lower || lower === 'blocked' || lower.issue !== first.issue || lower.part !== '下') continue;

    // 同一批站点须同时支持两天的分段，至少一个站点两段都明示期号。
    const witnesses = (date: string, part: string) => {
      const peers = (days.get(date) || []).filter(e => e.row.kind === '正片');
      if (peers.some(e => !simpleMain(e.row) || e.row.part !== part)) return [];
      return peers;
    };
    const a = witnesses(day, '上'), b = witnesses(next, '下');
    const pairs = a.filter(x => b.some(y => y.source === x.source));
    if (new Set(pairs.map(e => e.source)).size < 2 || !pairs.some(x => x.row.issue === first.issue &&
        b.some(y => y.source === x.source && y.row.issue === first.issue))) continue;
    hints[row.index] = { date: day, issue: first.issue, part: '下', aliasOf: nextDay[0].index };
  }
  return { rows, hints };
}
