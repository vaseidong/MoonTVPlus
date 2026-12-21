// @author yangxingdong
import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import {
  API_CONFIG,
  ApiSite,
  getAvailableApiSites,
  getConfig,
} from '@/lib/config';
import { parseJsonLosslessIntegers } from '@/lib/json';
import { SPECIAL_SOURCE_COOKIE } from '@/lib/special-source.client';
import { Cms, Film, queries, rank, shuffle, toFilm } from '@/lib/under';
import { yellowWords } from '@/lib/yellow';

export const runtime = 'nodejs';
const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
type Page = { list?: Cms[]; class?: Cms[]; pagecount?: number };
// 只缓存公开源列表元数据；鉴权、可见分类筛选在每个请求内执行。
const latest = new Map<string, { expires: number; films: Film[] }>();
async function load(site: ApiSite, path: string) {
  const res = await fetch(site.api + path, {
    headers: API_CONFIG.search.headers,
    cache: 'no-store',
    signal: AbortSignal.timeout(4800),
  });
  if (!res.ok) throw Error('source unavailable');
  return parseJsonLosslessIntegers<Page>(await res.text());
}
export async function POST(req: NextRequest) {
  const user = getAuthInfoFromCookie(req)?.username;
  if (!user) return reply({ error: 'Unauthorized' }, 401);
  if (req.cookies.get(SPECIAL_SOURCE_COOKIE)?.value !== '1')
    return reply({}, 404);
  const body = await req.json().catch(() => null);
  if (body?.mode === 'preferences') {
    const {hidden,categories} = body;
    const valid = (x:unknown) => typeof x === 'string' && x.length > 0 && x.length <= 512;
    if (!Array.isArray(hidden) || hidden.length > 150 || !hidden.every(valid) || !categories || typeof categories !== 'object' || Array.isArray(categories) || Object.keys(categories).length > 500 || !Object.entries(categories).every(([k,v]) => valid(k) && k.includes('+') && valid(v))) return reply({},400);
    if (!(await getAvailableApiSites(user,true)).length) return reply({},403);
    try {
      const { db } = await import('@/lib/db');
      return reply(await db.syncUnder(user,{hidden,categories}));
    } catch {
      return reply({},503);
    }
  }
  if (body?.mode === 'charts' || body?.mode === 'refreshCharts') {
    const sites = await getAvailableApiSites(user, true);
    if (!sites.length) return reply({}, 403);
    const refresh = body.mode === 'refreshCharts';
    if (refresh && (user !== process.env.USERNAME || getAuthInfoFromCookie(req)?.role !== 'owner'))
      return reply({}, 403);
    try {
      const { getD1Adapter } = await import('@/lib/db');
      const { readCharts, refreshCharts } = await import('@/lib/under-chart-job');
      const { visibleCharts } = await import('@/lib/under-charts');
      const db = getD1Adapter();
      if (refresh) {
        if (typeof body.code !== 'string' || !/^[A-Z]{2,10}-\d{2,8}$/.test(body.code)) return reply({},400);
        return reply(await refreshCharts(db,body.code,sites));
      }
      const {state} = await readCharts(db);
      const config = await getConfig();
      const result = visibleCharts(state, sites, (category) => config.SiteConfig.DisableYellowFilter || !yellowWords.some((word) => category.includes(word)));
      if (body.code) {
        if (typeof body.code !== 'string' || !/^[A-Z]{2,10}-\d{2,8}$/.test(body.code)) return reply({},400);
        const group = [...result.popular, ...result.recent].find((g) =>
          g.some((f) => f.source === body.source && f.id === body.id && rank(f.title, body.code) < 2));
        return reply({ films: group || [] });
      }
      return reply(result);
    } catch {
      return reply({}, 503);
    }
  }
  if (!body || !['sources', 'latest', 'random', 'search'].includes(body.mode))
    return reply({}, 400);
  const sites = await getAvailableApiSites(user, true);
  if (body.mode === 'sources') return reply({ keys: sites.map((s) => s.key) });
  const q = typeof body.q === 'string' ? body.q.trim() : '';
  if (body.mode === 'search' && (!q || q.length > 100)) return reply({}, 400);
  const requested = Array.isArray(body.sources) ? body.sources.slice(0, 4) : [];
  const batch = sites.filter((s) => requested.includes(s.key)).slice(0, 4);
  if (!batch.length) return reply({}, 403);
  const config = await getConfig();
  const allowed = (category: string) =>
    config.SiteConfig.DisableYellowFilter ||
    !yellowWords.some((w) => category.includes(w));
  const page = Math.min(100, Math.max(1, Number.parseInt(body.page, 10) || 1));
  const settled = await Promise.allSettled(
    batch.map(async (site) => {
      const convert = (data: Page) =>
        Array.isArray(data?.list)
          ? data.list
              .slice(0, 100)
              .map((row) => toFilm(row, site))
              .filter((x): x is Film => !!x)
          : [];
      const visible = (f: Film) => allowed(f.category);
      if (body.mode === 'random') {
        const classes = (await load(site, '?ac=list')).class || [];
        const choices = shuffle(
          classes.filter(
            (c) =>
              /^\d+$/.test(String(c.type_id)) &&
              allowed(String(c.type_name || ''))
          )
        );
        for (const c of choices.slice(0, 2)) {
          const path = `?ac=videolist&t=${c.type_id}&pg=`;
          const first = await load(site, path + '1');
          const n =
            1 +
            Math.floor(
              Math.random() *
                Math.max(1, Math.floor(Number(first.pagecount) || 1))
            );
          const result =
            n === 1 ? first : await load(site, path + n).catch(() => first);
          const films = convert(result).filter(visible);
          if (films.length) return shuffle(films).slice(0, 14);
        }
        return [];
      }
      if (body.mode === 'search') {
        const films: Film[] = [];
        for (const alias of queries(q)) {
          if (req.signal.aborted) break;
          const data = await load(
            site,
            API_CONFIG.search.path + encodeURIComponent(alias)
          );
          films.push(...convert(data).filter(visible));
          if (films.some((f) => rank(f.title, q) < 2)) break;
        }
        return films;
      }
      const k = JSON.stringify([site.key, site.api, site.name, page]);
      const hit = latest.get(k);
      if (hit && hit.expires > Date.now()) return hit.films.filter(visible);
      const films = convert(await load(site, '?ac=videolist&pg=' + page));
      if (films.length) {
        const oldest = latest.keys().next().value;
        if (latest.size >= 96 && oldest) latest.delete(oldest);
        latest.set(k, { films, expires: Date.now() + 600000 });
      }
      return films.filter(visible);
    })
  );
  return reply({
    films: settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
    failed: settled.filter((r) => r.status === 'rejected').length,
  });
}
