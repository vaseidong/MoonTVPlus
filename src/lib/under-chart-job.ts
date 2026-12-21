// @author yangxingdong
import type { AdminConfig } from './admin.types';
import type { ApiSite } from './config';
import type { DatabaseAdapter } from './d1-adapter';
import { parseJsonLosslessIntegers } from './json';
import type { Cms } from './under';
import {
  bootstrap,
  ChartState,
  matchOne,
  parseChart,
  weekLinks,
} from './under-charts';

export async function readCharts(db: DatabaseAdapter) {
  const init = await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS under_charts (
    id INTEGER PRIMARY KEY CHECK(id=1), /* 专区共享榜单，仅一行 */
    payload TEXT NOT NULL, /* 候选编号、已核验的采集源卡片与轮询进度 */
    version INTEGER NOT NULL /* 防止手动刷新和定时任务相互覆盖 */
  )`
    )
    .run();
  if (!init.success) throw Error('chart storage');
  const row = await db
    .prepare('SELECT payload,version FROM under_charts WHERE id=1')
    .first<{ payload: string; version: number }>();
  return {
    state: row ? (JSON.parse(row.payload) as ChartState) : bootstrap(),
    version: row?.version || 0,
  };
}
const base = 'https://www.javdatabase.com/';
async function html(url: string) {
  const res = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw Error(`HTTP ${res.status}`);
  return res.text();
}
// 每栏独立更新。缺页、页面结构变化时保留原榜；新一轮未匹配完之前保留上一批已匹配项。
export async function updateFeeds(state: ChartState, get = html, now = Date.now()) {
  const popular = base + 'most-popular-jav-movies/';
  const feeds = (state.feeds ??= {});
  async function replace(key: 'popular' | 'recent') {
    const prev = feeds[key];
    if (prev && prev.next > now) return;
    try {
      const urls = key === 'popular' ? [popular, popular + 'page/2/']
        : weekLinks(await get(base + 'category/top-jav-movies/'));
      if (key === 'recent' && urls.length !== 5) throw Error('missing weeks');
      const pages = await Promise.all(
        urls.map(async (url) => parseChart(await get(url)))
      );
      if (pages.some((ids) => ids.length < 10)) throw Error('short page');
      const ids = Array.from(new Set(pages.flat())).slice(
        0,
        key === 'popular' ? 36 : 100
      );
      const old = state[key].filter(
        (id) =>
          !ids.includes(id) &&
          state.matches[id]?.some((m) => m.checked > Date.now() - 72 * 3600000)
      );
      state[key] = ids.concat(
        ids.some((id) => state.matches[id]?.length) ? [] : old.slice(0, 12)
      );
      feeds[key] = { attempt: now, lastSuccess: now, next: now + 43200000 };
    } catch (e) {
      const error = e instanceof Error && /^(HTTP \d{3}|short page|missing weeks)$/.test(e.message)
        ? e.message : e instanceof Error && /Timeout|Abort/.test(e.name) ? 'timeout' : 'fetch failed';
      feeds[key] = { attempt: now, lastSuccess: prev?.lastSuccess || 0, next: now + 1800000, error };
    }
  }
  await Promise.all([replace('popular'), replace('recent')]);
  state.nextFeed = Math.min(feeds.popular!.next, feeds.recent!.next);
  const keep = new Set([...state.popular, ...state.recent]);
  for (const id of Object.keys(state.matches))
    if (!keep.has(id)) delete state.matches[id];
}
async function load(site: ApiSite, path: string) {
  const res = await fetch(site.api + path, {
    headers: {
      Accept: 'application/json',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw Error('source unavailable');
  return parseJsonLosslessIntegers<{ list?: Cms[] }>(await res.text());
}
export async function refreshCharts(
  db: DatabaseAdapter,
  manual?: string,
  authorized?: ApiSite[]
) {
  let sites = authorized;
  if (!sites) {
    const row = await db
      .prepare('SELECT config FROM admin_config WHERE id = 1')
      .first<{ config: string }>();
    if (!row) return { matched: 0 };
    const cfg = JSON.parse(row.config) as AdminConfig;
    const special = new Set(cfg.SpecialSourceApis || []);
    sites = cfg.SourceConfig.filter((s) => !s.disabled && special.has(s.key));
  }
  if (!sites.length) return { matched: 0 };
  const { state, version } = await readCharts(db);
  // 旧缓存没有分栏状态，首次定时执行直接抓榜，不沿用旧的失败冷却时间。
  if (!manual && (!state.feeds || state.nextFeed <= Date.now())) await updateFeeds(state);
  const ids = Array.from(
    new Set(
      state.popular
        .flatMap((id, i) => [id, state.recent[i]])
        .concat(state.recent)
        .filter(Boolean)
    )
  );
  const id = manual || ids[state.cursor % ids.length];
  if (!ids.includes(id)) return { matched: 0 };
  // 限制单次 Worker 子请求，分轮覆盖所有启用的专区源。
  const start = manual ? 0 : (state.round * 11) % sites.length;
  const batch = sites.slice(start).concat(sites.slice(0, start)).slice(0, 11);
  const responded = await matchOne(state, id, batch, load);
  if (!manual) {
    state.lastMatch = { attempt: Date.now(), responded, total: batch.length };
  }
  if (!manual && responded > 0) {
    state.cursor = (state.cursor + 1) % ids.length;
    if (!state.cursor) state.round++;
  }
  let snapshot = state,
    revision = version;
  for (let attempt = 0; attempt < 4; attempt++) {
    const result = await db
      .prepare(
        `INSERT INTO under_charts(id,payload,version) VALUES(1,?,1)
      ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,version=under_charts.version+1 WHERE under_charts.version=?`
      )
      .bind(JSON.stringify(snapshot), revision)
      .run();
    if (result.success && result.meta?.changes)
      return { matched: state.matches[id].length };
    if (!manual) break;
    const next = await readCharts(db);
    snapshot = next.state;
    revision = next.version;
    if (!snapshot.popular.includes(id) && !snapshot.recent.includes(id)) break;
    snapshot.matches[id] = state.matches[id];
  }
  throw Error('chart conflict');
}
