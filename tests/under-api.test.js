/** @jest-environment node */
// @author yangxingdong
// Jest 27 的 node 沙箱没有 Web Fetch 全局对象。
const web = require('next/dist/compiled/@edge-runtime/primitives');
for (const name of [
  'Request',
  'Response',
  'Headers',
  'AbortController',
  'AbortSignal',
  'ReadableStream',
  'TextEncoder',
  'TextDecoder',
])
  global[name] = web[name];
const { POST } = require('@/app/api/under/route');
import { getAvailableApiSites } from '@/lib/config';
import { getAuthInfoFromCookie } from '@/lib/auth';
jest.mock('@/lib/auth', () => ({ getAuthInfoFromCookie: jest.fn() }));
jest.mock('@/lib/config', () => ({
  API_CONFIG: { search: { headers: {}, path: '?ac=videolist&wd=' } },
  getAvailableApiSites: jest.fn(),
  getConfig: async () => ({ SiteConfig: { DisableYellowFilter: false } }),
}));
jest.mock('@/lib/yellow', () => ({ yellowWords: ['excluded'] }));
const site = { key: 'a', name: '甲', api: 'https://example.invalid' };
const call = (body, enabled = true) =>
  POST({
    cookies: { get: () => ({ value: enabled ? '1' : '0' }) },
    json: async () => body,
    signal: new AbortController().signal,
  });
const row = {
  vod_name: 'ABC123',
  vod_id: 20,
  vod_play_url: '正片$https://example.invalid/1.m3u8',
  vod_time: '2025-01-01 08:00:00',
};
const original = global.fetch;
test('charts require special access, refresh is restricted, payload never selects ordinary sources',async()=>{
  getAuthInfoFromCookie.mockReturnValue({username:'test',role:'user'});
  getAvailableApiSites.mockResolvedValue([]);
  expect((await call({mode:'charts'},false)).status).toBe(404);
  expect((await call({mode:'charts'})).status).toBe(403);
  getAvailableApiSites.mockResolvedValue([site]);
  expect((await call({mode:'refreshCharts'})).status).toBe(403);
  getAuthInfoFromCookie.mockReset();
});
jest.mock('@/lib/db', () => ({ db: { syncUnder: jest.fn() } }));
test('sync uses the signed-in account and only recommendation fields', async () => {
  const {db} = require('@/lib/db');
  getAuthInfoFromCookie.mockReturnValue({username:'alice'});
  getAvailableApiSites.mockResolvedValue([site]);
  db.syncUnder.mockResolvedValue({hidden:['x'], categories:{}});
  const res = await call({mode:'preferences',username:'bob',history:['private'],hidden:['x'],categories:{}});
  expect(res.status).toBe(200);
  expect(db.syncUnder).toHaveBeenCalledWith('alice',{hidden:['x'],categories:{}});
  getAuthInfoFromCookie.mockReset();
});
afterEach(() => {
  global.fetch = original;
});
test('device and user scoped API; no fallback to ordinary sources', async () => {
  expect((await call({ mode: 'sources' })).status).toBe(401);
  getAuthInfoFromCookie.mockReturnValue({ username: 'test' });
  expect((await call({ mode: 'sources' }, false)).status).toBe(404);
  getAvailableApiSites.mockResolvedValue([site]);
  expect((await call({ mode: 'latest', sources: ['normal'] })).status).toBe(
    403
  );
  expect(getAvailableApiSites).toHaveBeenCalledWith('test', true);
});
test('alias fallback stops on exact hit; excludes filtered categories and addresses', async () => {
  getAuthInfoFromCookie.mockReturnValue({ username: 'test' });
  getAvailableApiSites.mockResolvedValue([site]);
  global.fetch = jest.fn(
    async (url) =>
      new Response(
        JSON.stringify({
          list: url.endsWith('ABC123')
            ? [row, { ...row, type_name: 'excluded' }]
            : [],
        })
      )
  );
  const res = await call({ mode: 'search', sources: ['a'], q: 'abc_123' });
  expect(res.headers.get('cache-control')).toMatch(/no-store/);
  const data = await res.json();
  expect(data.films).toHaveLength(1);
  expect(data.films[0]).not.toHaveProperty('vod_play_url');
  expect(global.fetch).toHaveBeenCalledTimes(2);
});
test('random samples a permitted page, latest tolerates failed source', async () => {
  getAuthInfoFromCookie.mockReturnValue({ username: 'test' });
  getAvailableApiSites.mockResolvedValue([
    site,
    { ...site, key: 'b', api: 'https://down.invalid' },
  ]);
  global.fetch = jest.fn(async (url) => {
    if (url.includes('down.invalid')) throw Error('down');
    return new Response(
      JSON.stringify(
        url.endsWith('ac=list')
          ? { class: [{ type_id: 5, type_name: 'ok' }] }
          : { list: [row], pagecount: 4 }
      )
    );
  });
  const r = await call({ mode: 'random', sources: ['a'] });
  expect((await r.json()).films).toHaveLength(1);
  expect(global.fetch.mock.calls[1][0]).toContain('t=5&pg=1');
  const data = await (
    await call({ mode: 'latest', sources: ['b', 'a'] })
  ).json();
  expect(data.failed).toBe(1);
  expect(data.films).toHaveLength(1);
});
