// @author yangxingdong
import type { ApiSite } from './config';
import { chartEdition, Cms, code, Film, queries, toFilm } from './under';

// 缓存站内元数据，不存播放链接、账号或查询历史。源地址变更后旧映射失效。
type Match = { film: Film; endpoint: string; checked: number };
export type ChartState = {
  popular: string[];
  recent: string[];
  matches: Record<string, Match[]>;
  cursor: number;
  round: number;
  nextFeed: number;
  feeds?: Partial<Record<'popular' | 'recent', {
    attempt: number;
    lastSuccess: number;
    next: number;
    error?: string;
  }>>;
  lastMatch?: { attempt: number; responded: number; total: number };
};
export type LoadPage = (
  site: ApiSite,
  path: string
) => Promise<{ list?: Cms[] }>;
// 冷启动仅给出采样时已命中的候选编号，仍必须在当前环境核实片源和详情。
export function bootstrap(): ChartState {
  return {
    popular:
      'WAWA-031 STARS-848 SONE-614 NIMA-037 HIKR-246 DEAB-001 MIDV-964 HUNTC-303 HIKR-215 MIDA-493 JUQ-893 IPZZ-798 MIMK-231 SNOS-073 SONE-666 ABF-292 WWMM-003 JUR-462 OFJE-594 MVSD-663 SONE-436 SONE-385 MIDV-726'.split(
        ' '
      ),
    recent:
      'AOFR-004 SDNM-535 DVMM-421 SNOS-461 IDPC-035 JUR-653 JUR-872 IPZZ-990'.split(
        ' '
      ),
    matches: {},
    cursor: 0,
    round: 0,
    nextFeed: 0,
  };
}
function endpoint(site: ApiSite) {
  let hash = 2166136261;
  for (let i = 0; i < site.api.length; i++)
    hash = Math.imul(hash ^ site.api.charCodeAt(i), 16777619);
  return hash.toString(36);
}
export async function matchOne(
  state: ChartState,
  id: string,
  sites: ApiSite[],
  load: LoadPage
) {
  const hits = new Map(
    (state.matches[id] || []).map((m) => [m.film.source, m])
  );
  // 每个源至多两种编号写法和一次详情复核；超时不覆盖之前的成功结果。
  let responded = 0;
  for (let i = 0; i < sites.length; i += 4) {
    const results = await Promise.allSettled(
      sites.slice(i, i + 4).map(async (site) => {
        for (const q of queries(id)) {
          const rows = (
            await load(site, '?ac=videolist&wd=' + encodeURIComponent(q))
          ).list;
          if (!Array.isArray(rows)) throw Error('invalid source');
          const found = rows
            .slice(0, 100)
            .filter((r) => code(String(r.vod_name || '')) === id)
            .map((row) => chartFilm(row, site, id))
            .find(Boolean);
          if (!found) continue;
          const detail = (
            await load(
              site,
              '?ac=videolist&ids=' + encodeURIComponent(found.id)
            )
          ).list?.[0];
          const film = detail && chartFilm(detail, site, id);
          if (
            film &&
            film.id === found.id &&
            chartEdition(film.title) === chartEdition(found.title)
          )
            hits.set(site.key, {
              film,
              endpoint: endpoint(site),
              checked: Date.now(),
            });
          else hits.delete(site.key);
          return;
        }
        if ((hits.get(site.key)?.checked || 0) < Date.now() - 48 * 3600000)
          hits.delete(site.key);
      })
    );
    responded += results.filter((r) => r.status === 'fulfilled').length;
  }
  state.matches[id] = Array.from(hits.values()).slice(-20);
  return responded;
}
export function visibleCharts(
  state: ChartState,
  sites: ApiSite[],
  allowed: (category: string) => boolean
) {
  const byKey = new Map(sites.map((s) => [s.key, s]));
  const seen = new Set<string>();
  const shelf = (ids: string[]) => {
    const groups: Film[][] = [];
    for (const id of ids) {
      if (seen.has(id)) continue;
      const versions = new Map<string, Film[]>();
      for (const { film, endpoint: token } of state.matches[id] || []) {
        const site = byKey.get(film.source);
        if (
          !site ||
          endpoint(site) !== token ||
          !allowed(film.category) ||
          code(film.title) !== id
        )
          continue;
        const key = chartEdition(film.title) + ':' + film.total_episodes;
        const version = versions.get(key) || [];
        version.push({ ...film, source_name: site.name });
        versions.set(key, version);
      }
      const best = Array.from(versions.values()).sort(
        (a, b) => b.length - a.length
      )[0];
      if (!best) continue;
      seen.add(id);
      groups.push(best.slice(0, 5));
      if (groups.length >= 24) break;
    }
    return groups;
  };
  return { popular: shelf(state.popular), recent: shelf(state.recent) };
}

export function chartFilm(row: Cms, site: ApiSite, id: string) {
  const title = String(row.vod_name || '')
    .normalize('NFKC')
    .toUpperCase();
  if (
    code(title) !== id ||
    !/^[\w-]{1,64}$/.test(String(row.vod_id ?? '')) ||
    title.length > 500 ||
    /预告|預告|试看|試看|片段|花絮|[上下中][集部篇]|TRAILER|SAMPLE|PREVIEW|(?:PART|CD|DISC)\s*[-_.]?\d|\d[-_](?:[A-Z]|\d+)(?![A-Z0-9])|未成年|幼女|儿童|兒童|小学生|中学生|初中生|未满18|萝莉|蘿莉|\b1[0-7]岁/.test(
      title
    )
  )
    return null;
  if ((title.match(/[A-Z]{2,10}[-_]+\d{2,8}/g) || []).length > 1) return null;
  if (
    !/^https?:\/\/\S{1,1000}$/.test(String(row.vod_pic || '')) ||
    !String(row.vod_play_url || '')
      .split('$$$')
      .some((line) =>
        line
          .split('#')
          .some((ep) => /^[^$]*\$https?:\/\/[^$\s]+\.m3u8$/.test(ep))
      )
  )
    return null;
  return toFilm(row, site);
}
// 只读取榜单链接中的作品编号，不复制外站海报、正文或播放地址。
export function parseChart(html: string) {
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || '';
  const links = main.matchAll(
    /href=["'](?:https:\/\/www\.javdatabase\.com)?\/movies\/([a-z]{2,10}-\d{2,8})\/["']/gi
  );
  return Array.from(new Set(Array.from(links, (m) => m[1].toUpperCase())));
}
export function weekLinks(html: string) {
  const links = html.matchAll(
    /href=["'](https:\/\/www\.javdatabase\.com\/20\d\d\/\d\d\/\d\d\/top-jav-movies-20\d\d-week-[\da-z-]+\/)["']/gi
  );
  return Array.from(new Set(Array.from(links, (m) => m[1])))
    .sort()
    .reverse()
    .slice(0, 5);
}
