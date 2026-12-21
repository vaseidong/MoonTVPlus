/** @jest-environment node */
// @author yangxingdong
import * as charts from '@/lib/under-charts';
import { updateFeeds } from '@/lib/under-chart-job';
test('popular pagination uses the canonical path instead of redirecting query URLs', async () => {
  const urls = [];
  const page = '<main>' + Array.from({ length: 12 }, (_, i) => link('xy-' + (100 + i))).join('') + '</main>';
  await updateFeeds(charts.bootstrap(), async (url) => {
    urls.push(url);
    return page;
  });
  expect(urls).toContain(origin + '/most-popular-jav-movies/page/2/');
  expect(urls).not.toContain(origin + '/most-popular-jav-movies/?paged=2');
});
test('retry a failed feed soon instead of deferring it for half a day', async () => {
  const state = charts.bootstrap();
  const before = Date.now();
  await updateFeeds(state, async () => { throw Error('offline'); });
  expect(state.nextFeed - before).toBeLessThan(60 * 60 * 1000);
});
test('keep previous lists on failures and independently replace valid weekly feeds', async () => {
  const state = charts.bootstrap(),
    before = JSON.stringify([state.popular, state.recent]);
  await updateFeeds(state, async () => {
    throw Error('down');
  });
  expect(JSON.stringify([state.popular, state.recent])).toBe(before);
  const archive = ['01', '02', '03', '04', '05']
    .map((d) => `<a href="${week(d)}">`)
    .join('');
  const page =
    '<main>' +
    Array.from({ length: 12 }, (_, i) => link('xy-' + (100 + i))).join('') +
    '</main>';
  await updateFeeds(state, async (url) =>
    url.includes('category')
      ? archive
      : url.includes('most-popular')
      ? ''
      : page,
    state.nextFeed
  );
  expect(state.recent).toHaveLength(12);
  expect(state.feeds.recent.lastSuccess).toBeGreaterThan(0);
  expect(state.feeds.popular.error).toBe('short page');
  expect(state.feeds.popular.next - state.feeds.popular.attempt).toBe(1800000);
  expect(state.feeds.recent.next - state.feeds.recent.attempt).toBe(43200000);
  expect(state.popular).toEqual(charts.bootstrap().popular);
});
const origin = 'https://www.javdatabase.com';
const site = { key: 'a', name: '甲', api: 'https://a.invalid' };
const row = {
  vod_name: 'ABC-001 正片',
  vod_id: 1,
  vod_pic: 'https://a.invalid/1.jpg',
  vod_play_url: '正片$https://a.invalid/1.m3u8',
};
test('require full code, poster, complete film and a usable episode', () => {
  const convert = (change) =>
    charts.chartFilm({ ...row, ...change }, site, 'ABC-001');
  expect(convert({})).toMatchObject({ source: 'a', id: '1' });
  for (const vod_name of [
    'ABC-0011',
    'ABC-01',
    'ABC-001 预告',
    'ABC-001 上集',
    'ABC-001-CD2',
    'ABC-001-C',
    'ABC-001 其他 XYZ-234',
  ])
    expect(convert({ vod_name })).toBeNull();
  expect(convert({ vod_play_url: '' })).toBeNull();
  expect(convert({ vod_pic: '' })).toBeNull();
});
test('refresh confirms detail id and protects prior rows on errors, filters per account', async () => {
  const b = { ...site, key: 'b', name: '乙' };
  const state = charts.bootstrap();
  state.popular = ['ABC-001'];
  state.recent = ['ABC-001', 'ZZ-123'];
  state.matches = {};
  const load = jest.fn(async (s, p) => ({
    list: [p.includes('ids=') && s === site ? { ...row, vod_id: 2 } : row],
  }));
  expect(await charts.matchOne(state, 'ABC-001', [site, b], load)).toBe(2);
  expect(charts.visibleCharts(state, [site], () => true).popular).toEqual([]);
  expect(charts.visibleCharts(state, [b], () => false).popular).toEqual([]);
  await charts.matchOne(state, 'ABC-001', [b], async () => {
    throw Error('timeout');
  });
  const result = charts.visibleCharts(state, [b], () => true);
  expect(result.popular[0].map((x) => x.source)).toEqual(['b']);
  expect(result.recent).toEqual([]);
  expect(JSON.stringify(result)).not.toContain('m3u8');
  expect(
    charts.visibleCharts(
      state,
      [{ ...b, api: 'https://new.invalid' }],
      () => true
    ).popular
  ).toEqual([]);
});
const link = (id) => `<a href="${origin}/movies/${id}/">${id}</a>`;
const week = (d) => `${origin}/2026/12/${d}/top-jav-movies-2026-week-49-abc/`;
test('only main chart IDs; recent weekly articles in date order, no arbitrary URLs', () => {
  const html = `${link('abc-999')}<main class="test">${link('abc-001')}${link(
    'abc-001'
  )}${link('abc-112-c')}${link('xy-111')}</main><a href="${week(
    '01'
  )}"></a><a href="${week('12')}"></a><a href="${week('14').replace(
    origin,
    'https://else.invalid'
  )}"></a>`;
  expect(charts.parseChart(html)).toEqual(['ABC-001', 'XY-111']);
  expect(charts.weekLinks(html)).toEqual([week('12'), week('01')]);
});
