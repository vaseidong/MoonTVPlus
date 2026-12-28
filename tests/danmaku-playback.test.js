/* eslint-env jest */
import { getDanmakuById } from '@/lib/danmaku/api';
import { getDanmakuFromCache, saveDanmakuToCache } from '@/lib/danmaku/cache';
import {
  createDanmakuSessionCache,
  DANMAKU_SESSION_CACHE_TTL_MS,
  episodeScope,
  resolveDanmaku,
  showScope,
} from '@/lib/danmaku/playback';
import { varietyGuide } from '@/lib/variety-guide';

jest.mock('@/lib/danmaku/traditional-to-simplified', () => ({
  convertDanmakuText: (s) => s,
}));
jest.mock('@/lib/danmaku/cache', () => ({
  getDanmakuFromCache: jest.fn(),
  saveDanmakuToCache: jest.fn(),
}));
const oldFetch = global.fetch;
const comments = [{ m: '正确', p: '1,1', cid: 123 }];
const old = [{ m: '错误', p: '1,1', cid: 124 }];
beforeEach(() => {
  jest.clearAllMocks();
  sessionStorage.clear();
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ comments }),
  }));
  getDanmakuFromCache.mockResolvedValue(null);
  saveDanmakuToCache.mockResolvedValue(undefined);
});
afterAll(() => {
  global.fetch = oldFetch;
});

const video = {
  source: 'a',
  id: '1',
  title: '出游第四季',
  year: '2026',
  type_name: '综艺',
  episodes: ['aa', 'bb', 'cc'],
  episodes_titles: ['第1期上', '第1期下', '花絮'],
};
const source = { animeId: 9, animeTitle: '出游 第4季(2026)【综艺】from qq' };
const selection = { ...source, episodeId: 23, episodeTitle: '第1期下' };
const episodes = [{ episodeId: 22, episodeTitle: '第1期上' }, selection];
function network(animes = [source], list = episodes) {
  global.fetch = jest.fn(async (url) => ({
    ok: true,
    json: async () => {
      if (url.includes('/search?')) return { success: true, animes };
      if (url.includes('/episodes?'))
        return { success: true, bangumi: { ...source, episodes: list } };
      return { comments };
    },
  }));
}
const run = (i = 1, options = {}) =>
  resolveDanmaku(video, i, new AbortController().signal, options);

const annual = { animeId: 6, animeTitle: '出游2026(2026)【综艺】from 360', startDate: '2026-01-01' };
const themed = { ...annual, animeId: 7, animeTitle: '出游·海岛季(2026)【综艺】from qq' };
const dated = { ...video, episodes_titles: ['20260910上', '20260910中', '20260918'] };
const datedEpisodes = ['第2期：归途 2026-09-18期', '第1期上：出发 2026-09-10期', '第1期中：途中 2026-09-10期']
  .map((episodeTitle, i) => ({ episodeTitle, episodeId: 41 + i }));
const play = (i = 0, options = {}, item = dated) =>
  resolveDanmaku(item, i, new AbortController().signal, options);
function directory(search, lookup) {
  const calls = [];
  global.fetch = jest.fn(async (url) => {
    const [path, q] = decodeURIComponent(url).split('?');
    calls.push(q);
    const value = q.split('=')[1];
    if (path.endsWith('/search')) return { ok: true, json: async () => ({ success: true, animes: search(value) }) };
    if (path.endsWith('/episodes')) return { ok: true, json: async () => ({ success: true, bangumi: lookup(Number(value)) }) };
    return { ok: true, json: async () => ({ comments }) };
  });
  return calls;
}

test.each(['电视剧', '动漫', '短剧', '综艺'])('%s 按原名第1集自动核验多个目录，同集腾讯优先，缺集不串集', async type => {
  const item = { ...video, type_name: type, title: '星河', episodes_titles: ['第1集', '第2集', '第3集'] };
  const sources = ['360', 'tencent'].map((name, i) => ({ animeId: 12 + i, source: name, animeTitle: `星河(2026)【${type}】from ${name}` }));
  const lookup = id => ({ ...sources[id - 12], episodes: [
    { episodeId: 10 * id, episodeTitle: '【qq】 第10集' },
    { episodeId: 10 * id + 1, episodeTitle: '【qq】 星河 第1集：相遇' },
    { episodeId: 10 * id + 2, episodeTitle: id === 12 ? '第2集：出发' : '第2集预告' },
  ] });
  for (const list of [sources, [...sources].reverse()]) {
    const calls = directory(() => list, lookup);
    for (const options of [{}, { tv: true }, { background: true }]) {
      expect((await play(0, options, item)).selection?.episodeId).toBe(131);
      expect((await play(1, options, item)).selection?.episodeId).toBe(122);
      expect((await play(2, options, item)).comments).toBeUndefined();
      expect(calls.splice(0).filter(q => q.startsWith('episodeId='))).toEqual(['episodeId=131', 'episodeId=122']);
    }
  }
  directory(() => sources, lookup);
  expect((await play(0, {source:sources[0]}, item)).selection.episodeId).toBe(121);
  expect((await play(0, {}, item)).selection.episodeId).toBe(121);
});

test('暴风分段：搜索为数字尾缀而目录改写为第N季，须核对同一作品和多期正片', async () => {
  const item = { ...video, title: '出游3', episodes_titles: ['20261211第1期上', '20261212第1期下', '20261218第2期上'] };
  const qq = { animeId: 21, bangumiId: 'abc', animeTitle: '出游3(2026)【综艺】from tencent' };
  const catalog = { ...qq, animeTitle: '出游 第3季(2026)【综艺】from tencent',
    episodes: ['第1期上纯享版', '第1期下：返程', '第1期上：出发', '第2期上：相聚']
      .map((episodeTitle, i) => ({ episodeTitle, episodeId: 100 + i })) };
  const calls = directory(() => [qq], () => catalog);
  for (const options of [{}, { tv: true }, { background: true }]) {
    expect((await play(0, options, item)).selection?.episodeId).toBe(102);
    expect((await play(1, options, item)).selection?.episodeId).toBe(101);
  }
  expect(calls.filter(q => q.startsWith('episodeId='))).toHaveLength(6);
  for (const change of [{ animeId: 42 }, { bangumiId: 'wrong' }, { bangumiId: '' },
    { animeTitle: '出游 第2季(2026)【综艺】from tencent' }, { animeTitle: '出游 第3季(2025)【综艺】from tencent' },
    { episodes: catalog.episodes.slice(0, 3) }, { episodes: [...catalog.episodes, {episodeId: 104, episodeTitle: '第1期上'}] }]) {
    const log = directory(() => [qq], () => ({ ...catalog, ...change }));
    expect((await play(0, {}, item)).selection).toBeUndefined();
    expect(log.some(q => q.startsWith('episodeId='))).toBe(false);
  }
});

test('明确期号的同集目录按平台而非排名选择，首选评论失败或为空时只回退到经核实的同集', async () => {
  const item = { ...video, episodes_titles: ['20261211第1期上', '第1期上纯享版', '20261212第1期下'] };
  const qq = { animeId: 21, animeTitle: '出游第四季(2026)【综艺】from tencent' };
  const alt = { animeId: 22, animeTitle: '出游 第4季(2026)【综艺】from 360' };
  const lookup = id => ({ ...(id === 21 ? qq : alt), episodes: [
    { episodeId: id * 10, episodeTitle: '【qq】 第1期上：出发' },
    { episodeId: id * 10 + 1, episodeTitle: '第1期下：返程' },
  ] });
  for (const mode of ['ok', 'empty', 'fail', 'abort', 'directoryFail']) {
    const stop = new AbortController();
    const calls = directory(() => [alt, qq], lookup);
    const fetch = global.fetch;
    global.fetch = async (...args) => {
      const result = await fetch(...args);
      if (args[0].endsWith('animeId=21') && mode === 'directoryFail') throw new Error('failed');
      if (!args[0].endsWith('episodeId=211') || mode === 'ok') return result;
      if (mode === 'abort') stop.abort();
      if (mode === 'fail') return { ok:false, status:503 };
      return { ok:true, json:async () => ({comments:[]}) };
    };
    const got = await resolveDanmaku(item, 2, stop.signal);
    expect(got.selection?.episodeId).toBe(mode === 'abort' ? undefined : mode === 'ok' ? 211 : 221);
    const ids = calls.filter(s => s.startsWith('episodeId='));
    expect(ids).toEqual(mode === 'directoryFail' ? ['episodeId=221'] :
      ['empty','fail'].includes(mode) ? ['episodeId=211','episodeId=221'] : ['episodeId=211']);
  }
});

test('同年综艺数字季号备用源的简介日期整批重复时，只凭跨目录多期相同标题确认镜像', async () => {
  const item = { ...video, title:'出游3', episodes_titles: ['20261211第1期上', '20261212第1期下', '20261218第2期上'] };
  const qq = { animeId: 21, animeTitle: '出游3(2026)【综艺】from tencent' };
  const alt = { animeId: 22, animeTitle: '出游 第3季(2026)【综艺】from 360' };
  const names = ['第1期上：准备出发', '第1期下：全员集合', '第2期上：抵达目的地'];
  for (const variant of ['mirror', 'mixed', 'unrelated', 'duplicate', 'single', 'date', 'wrongSeason', 'wrongEpisode']) {
    const calls = directory(() => [alt, qq], id => {
      const rows = [...names];
      if (id === 22) {
        if (variant === 'mixed') rows.push('第3期上：新的一天');
        if (variant === 'unrelated') rows[1]='第1期下：另一段';
        if (variant === 'duplicate') rows.push(rows[1]);
        if (variant === 'single') rows.pop();
        if (variant === 'wrongEpisode') rows[1]='第1期上：全员集合';
      }
      return { ...(id === 21 ? qq : variant === 'wrongSeason' ? { animeTitle:'出游 第4季(2026)' } : alt),
        episodes: rows.map((t,i)=>({episodeId:id*10+i,episodeTitle:`【qq】 ${t}` +
          (id === 21 ? '' : (variant === 'date' && i === 1) || (variant === 'mixed' && i === 3) ? ' 2026-12-15期' : ' 2026-12-11期')})) };
    });
    const fetch=global.fetch;
    global.fetch=async (...args)=>{const r=await fetch(...args);return args[0].endsWith('episodeId=211') ? {ok:true,json:async()=>({comments:[]})} : r;};
    const result=await play(1,{},item);
    expect(result.comments?.length).toBe(variant === 'mirror' ? 1 : 0);
    expect(calls.filter(q=>q.startsWith('episodeId='))).toEqual(variant === 'mirror' ? ['episodeId=211','episodeId=221'] : ['episodeId=211']);
  }
});

test('第1集三个目录命中同一集，直连源重复 ID 去重，失败再取聚合源', async () => {
  const item = { ...video, title:'星河', type_name:'国产剧', episodes_titles:['第01集','第02集','第03集'] };
  const list = ['360','iqiyi','iqiyi'].map((source,i)=>({animeId:i+1,source,animeTitle:`星河(2026)【电视剧】from ${source}`}));
  for(const order of [list, [...list].reverse()]) {
    const calls = directory(()=>order, id=>({ ...list[id-1], episodes: [
      { episodeId:id===1?10:20, episodeTitle:id===1?'【qiyi】 第1集':'【qiyi】 星河第1集 出发' },
    ] }));
    const original=global.fetch;
    global.fetch=async (...args)=>{const r=await original(...args);return args[0].endsWith('episodeId=20') ? {ok:true,json:async()=>({comments:[]})} : r;};
    expect((await play(0,{},item)).selection?.episodeId).toBe(10);
    expect(calls.filter(q=>q.startsWith('episodeId='))).toEqual(['episodeId=20','episodeId=10']);
  }
});

test('跨年、未知季、重复分集、衍生版和错误目录不能靠平台优先级抢选', async () => {
  const item = { ...video, title:'星河', type_name:'国产剧', episodes_titles:['第1集','第2集','第3集'] };
  const list = ['360','tencent'].map((source,i)=>({animeId:i+1,source,animeTitle:`星河(2026)【电视剧】from ${source}`}));
  for (const labels of [['第1集','第01集'], ['第1集下','第1集预告'], ['第10集','第11集'], ['第1集加更','第1集纯享版']]) {
    const calls=directory(()=>list, id=>({ ...list[id-1], episodes: labels.map((episodeTitle,i)=>({episodeTitle,episodeId:id*10+i})) }));
    expect((await play(0,{},item)).comments).toBeUndefined();
    expect(calls.some(q=>q.startsWith('episodeId='))).toBe(false);
  }
  const calls=directory(()=>list, id=>({ ...list[id-1],animeTitle:'星河第二季(2025)【电视剧】',episodes:[{episodeTitle:'第1集',episodeId:id*10}] }));
  expect((await play(0,{},item)).comments).toBeUndefined();
  expect(calls.some(q=>q.startsWith('episodeId='))).toBe(false);
});

test('片源只写第1期上，两个目录都带日期但日期不一致时不自动选', async () => {
  const alt = { animeId: 16, animeTitle: '出游 第4季(2026)【综艺】from 360' };
  const calls = directory(() => [alt, source], id => ({
    ...(id === 16 ? alt : source),
    episodes: [{ episodeId: id * 10, episodeTitle: `第1期上：出发 2026-12-${id === 16 ? 11 : 18}期` }],
  }));
  expect((await run(0)).choices).toHaveLength(2);
  expect((await run(0, { tv: true })).comments).toBeUndefined();
  expect(calls.some(q => q.startsWith('episodeId='))).toBe(false);
});

test('正片未标日期时，首选源无弹幕也不回退到同号异日的备用源', async () => {
  const item = { ...video, title: '出游3', episodes_titles: ['第1期上', '20261218第2期上', '20261225第3期上'] };
  const qq = { animeId: 21, animeTitle: '出游3(2026)【综艺】from tencent' };
  const alt = { animeId: 22, animeTitle: '出游 第3季(2026)【综艺】from 360' };
  const calls = directory(() => [qq, alt], id => ({
    ...(id === 21 ? qq : alt),
    episodes: [id === 21 ? 11 : 12, 18, 25].map((day, i) => ({
      episodeId: id * 10 + i, episodeTitle: `第${i + 1}期上：出发 2026-12-${day}期`,
    })),
  }));
  const fetch = global.fetch;
  global.fetch = async (...args) => {
    const response = await fetch(...args);
    return args[0].endsWith('episodeId=210') ? { ok: true, json: async () => ({ comments: [] }) } : response;
  };
  expect((await play(0, {}, item)).comments).toEqual([]);
  expect(calls.filter(q => q.startsWith('episodeId='))).toEqual(['episodeId=210']);
});

test('非凡同日下段和次日重复正片均匹配腾讯下段，自动、预载、TV 和只选源不串上段', async () => {
  const make = (source, names) => ({ ...video, source, episodes_titles: names, episodes: names.map(String) });
  const item = make('ff', ['第20261024期上','第20261024期下','第20261024期纯享','第20261025期']);
  const { hints } = varietyGuide(item, [make('a',['20261024第3期上','20261025第3期下']),
    make('b',['20261024上','20261024直播回放','20261025下'])]);
  const qq = {...source, source:'tencent'};
  const alt = {...source, animeId:10, animeTitle:'出游 第4季(2026)【综艺】from 360'};
  const titles = ['第3期下：返程','第3期上：出发','第3期下纯享'];
  const catalog = (s, labels) => ({...s, episodes:labels.map((episodeTitle,i)=>({episodeId:s.animeId*10+i,episodeTitle}))});
  const calls = directory(()=>[alt,qq],id=>id===9?catalog(qq,titles):catalog(alt,titles.map(t=>t+' 2026-10-10期')));
  for (const options of [{}, {background:true}, {tv:true}, {source:qq}]) {
    expect((await play(1,{hints,...options},item)).selection?.episodeId).toBe(90);
    expect((await play(3,{hints,...options},item)).selection?.episodeId).toBe(90);
    expect((await play(0,{hints,...options},item)).selection?.episodeId).toBe(91);
    expect(calls.splice(0).filter(x=>x.startsWith('episodeId='))).toEqual(['episodeId=90','episodeId=90','episodeId=91']);
  }
  for (const labels of [[titles[0]], [titles[1]], [...titles,titles[0]], [...titles,titles[1]], [titles[1],'第3期下：返程 2026-10-26期']]) {
    const log=directory(()=>[qq],()=>catalog(qq,labels));
    expect((await play(1,{hints,source:qq},item)).selection).toBeUndefined();
    expect(log.some(x=>x.startsWith('episodeId='))).toBe(false);
  }
});

test('同季日期正片只向唯一核实的期号请求评论，手选源、预载和 TV 也复核', async () => {
  const item = { ...video, episodes_titles: ['第20261010期', '第20261010期捣蛋', '第20261011期'] };
  const hints = [{date:'20261010',issue:1,part:'上'}, null, {date:'20261011',issue:1,part:'下'}];
  const other = { ...source, animeId: 10, animeTitle: '出游 第4季(2026)【综艺】from 360' };
  const broken = ['第1期上', '第2期上', '第1期下'].map((t,i) => ({episodeId: 51+i, episodeTitle:`${t}：旅途 2026-10-10期`}));
  for (const list of [[source, other], [other, source]]) {
    const calls = directory(() => list, id => id === 9 ? { ...source, episodes } : { ...other, episodes: broken });
    for (const [i, opts, id] of [[0, {}, 22], [2, {tv:true}, 23], [2, {background:true}, 23]]) {
      expect((await play(i, { ...opts, hints }, item)).selection?.episodeId).toBe(id);
      expect(calls.splice(0).filter(s => s.startsWith('episodeId='))).toEqual([`episodeId=${id}`]);
    }
    expect((await play(0, { source: other, hints }, item)).comments).toBeUndefined();
    expect((await play(1, { source, hints }, item)).comments).toBeUndefined();
    expect(calls.some(s => s.startsWith('episodeId='))).toBe(false);
  }
  const calls = directory(() => [source, other], id => ({ ...(id === 9 ? source : other), episodes }));
  expect((await play(0, { hints }, item)).choices).toHaveLength(2);
  expect((await play(2, { background:true, hints }, item)).comments).toBeUndefined();
  expect(calls.some(s => s.startsWith('episodeId='))).toBe(false);
  expect((await play(0, { source, hints }, item)).selection.episodeId).toBe(22);
  expect((await play(2, { hints }, item)).selection.episodeId).toBe(23);
});

test('日期映射核验多个精确源时，另一个目录失效不能算唯一命中', async () => {
  const item = { ...video, episodes_titles: ['第20261010期', '第20261010期捣蛋', '第20261011期'] };
  const hints = [{date:'20261010',issue:1,part:'上'}, null, {date:'20261011',issue:1,part:'下'}];
  const other = { ...source, animeId: 10 };
  const calls = directory(() => [source, other], id => id === 9 ? { ...source, episodes } : null);
  expect((await play(0, { hints }, item)).choices).toHaveLength(2);
  for (const opts of [{tv:true}, {background:true}]) {
    expect((await play(0, {...opts, hints}, item)).comments).toBeUndefined();
  }
  expect(calls.some(s => s.startsWith('episodeId='))).toBe(false);
});

test('完整标题命中年号时先核多期目录，切集中段和预载按身份取评论', async () => {
  const calls = directory(() => [{...source, animeTitle: '出游第三季(2025)'}, annual], () => ({ ...annual, episodes: datedEpisodes }));
  for (const [i, opts, id] of [[0, {}, 42], [1, { background: true }, 43], [2, { tv: true }, 41]]) {
    expect((await play(i, opts)).selection?.episodeId).toBe(id);
    expect(calls.splice(0)).toEqual(['keyword=出游第四季', 'animeId=6', `episodeId=${id}`]);
  }
});

test('无候选或只有不相干的候选时仅补搜一次主标题，拒绝同年直拍版', async () => {
  const extra = { ...themed, animeId: 20, animeTitle: '出游·海岛季 独家直拍(2026)【综艺】' };
  for (const initial of [[], [extra]]) {
    const calls = directory(q => q === '出游' ? [extra, themed] : initial, () => ({ ...themed, episodes: datedEpisodes }));
    expect((await play()).selection).toMatchObject({ animeId: 7, episodeId: 42, searchKeyword: '出游' });
    expect(calls).toEqual(['keyword=出游第四季', 'keyword=出游', 'animeId=7', 'episodeId=42']);
  }
  const calls = directory(() => [], () => null);
  expect(await play()).toMatchObject({ notFound: true });
  expect(calls).toEqual(['keyword=出游第四季', 'keyword=出游']);
});

test('补搜覆盖剧集、动漫和电影，但不凭季号缺失或预告片猜测', async () => {
  for (const [type_name, title, name, label, ep, ok] of [
    ['电视剧', '星河第二季', '星河S02(2026)', '第2集', '第2集', true],
    ['动漫', '星河第2季', '星河第二季(2026)', '第2集', '第2话', true],
    ['动漫', '星河第2季', '星河(2026)', '第2集', '第2话', false],
    ['电影', '星河(2026)', '星河(2026)', '正片', 'HD', true],
    ['电影', '星河(2026)', '星河(2026)', '正片', '预告片', false],
  ]) {
    const s = { animeId: 88, animeTitle: name };
    const calls = directory(q => q === '星河' ? [s] : [], () => ({ ...s, episodes: [{ episodeTitle: ep, episodeId: 99 }] }));
    const result = await play(0, {}, { ...video, type_name, title, episodes_titles: [label], episodes: ['a'] });
    expect(!!result.selection).toBe(ok);
    expect(calls.filter(q => q.startsWith('episodeId='))).toEqual(ok ? ['episodeId=99'] : []);
  }
});

test('多源冲突无论顺序都不请求评论，已明确的年份和精确季号优先', async () => {
  const older = { animeTitle: '出游 第4季(2025)【综艺】', animeId: 12 };
  for (const sources of [[source, older], [older, source]]) {
    const calls = directory(() => sources, id => ({ ...sources.find(s => s.animeId === id), episodes }));
    for (const opts of [{}, { tv: true }, { background: true }]) {
      const r = await play(0, opts, { ...video, year: '' });
      expect(r.comments).toBeUndefined();
      if (!opts.tv && !opts.background) expect(r.choices).toHaveLength(2);
    }
    expect(calls.some(q => q.startsWith('episodeId='))).toBe(false);
    expect((await run(0, { tv: true })).selection.animeId).toBe(9);
  }
  const calls = directory(() => [annual, source], () => ({ ...source, episodes: datedEpisodes }));
  expect((await play()).selection?.animeId).toBe(9);
  expect(calls).not.toContain('animeId=6');
});

test('弱候选必须复核实际目录；有多个通过时不按排名选取', async () => {
  for (const sources of [[annual, themed], [themed, annual]]) {
    const calls = directory(() => sources, id => ({ ...sources.find(s => s.animeId === id), episodes: datedEpisodes }));
    expect((await play()).choices).toHaveLength(2);
    expect((await play(0, { tv: true })).comments).toBeUndefined();
    expect((await play(0, { background: true })).comments).toBeUndefined();
    expect(calls.some(q => q.startsWith('episodeId='))).toBe(false);
    directory(() => sources, id => ({ ...sources.find(s => s.animeId === id), episodes: id === 7 ? datedEpisodes : datedEpisodes.slice(1) }));
    expect((await play()).selection?.animeId).toBe(7);
  }
  for (const animeTitle of ['出游第三季(2026)', '出游·海岛季(2025)', '无关节目(2026)']) {
    const calls = directory(() => [annual], () => ({ animeTitle, episodes: datedEpisodes }));
    expect((await play()).comments).toBeUndefined();
    expect(calls.some(q => q.startsWith('episodeId='))).toBe(false);
  }
});

test('有候选但缺中段时保留手选入口；只选源没验过不能记成整季，ID 重用不取评论', async () => {
  const calls = directory(() => [annual], () => ({ ...annual, episodes: datedEpisodes.slice(0, 2) }));
  expect(await play(1)).toMatchObject({ candidates: [annual], keyword: dated.title });
  expect(await play(1, { source: annual })).toMatchObject({ candidates: [annual] });
  expect(sessionStorage.length).toBe(0);
  expect(calls.some(q => q.startsWith('episodeId='))).toBe(false);
  const other = { ...annual, animeTitle: '出游·海岛季(2026)【综艺】' };
  const duplicate = directory(() => [other, annual], () => ({ ...annual, episodes: datedEpisodes }));
  expect((await play()).comments).toBeUndefined();
  expect(duplicate.some(q => q.startsWith('episodeId='))).toBe(false);
});

test('补搜和多目录核验都遵守取消；候选过多不检查排名靠前的子集', async () => {
  const many = Array.from({ length: 6 }, (_, i) => ({ ...annual, animeId: i + 20 }));
  const calls = directory(() => many, () => null);
  expect((await play()).candidates).toHaveLength(6);
  expect(calls).toEqual(['keyword=出游第四季']);
  const stop = new AbortController();
  const log = directory(q => {
    if (q === '出游') stop.abort();
    return q === '出游' ? [annual] : [];
  }, () => null);
  await resolveDanmaku(dated, 0, stop.signal).catch(() => undefined);
  expect(log).toEqual(['keyword=出游第四季', 'keyword=出游']);
  expect(saveDanmakuToCache).not.toHaveBeenCalled();
});

test('手选经核实的年号目录后下一集沿用并重新验集，手选错位仅影响本集', async () => {
  const calls = directory(() => [], () => ({ ...annual, episodes: datedEpisodes }));
  const manual = { ...annual, ...datedEpisodes[1], searchKeyword: '出游' };
  await play(0, { manual, episodes: datedEpisodes });
  calls.length = 0;
  expect((await play(1)).selection?.episodeId).toBe(43);
  expect(calls).toEqual(['animeId=6', 'episodeId=43']);
  const changed = directory(() => [], () => ({ ...annual, episodes: datedEpisodes.slice(0,2) }));
  expect((await play(1)).comments).toBeUndefined();
  expect(changed.some(q => q.startsWith('episodeId='))).toBe(false);
  sessionStorage.clear();
  const other = directory(() => [], () => ({ ...annual, episodes: datedEpisodes }));
  await play(0, { manual: { ...manual, ...datedEpisodes[0] }, episodes: datedEpisodes });
  other.length = 0;
  expect((await play(1)).comments).toBeUndefined();
  expect(other).not.toContain('animeId=6');
});

test('同名、同下标的不同源/线路、年份、目录原名和播放集分别隔离，不落播放地址', () => {
  const key = episodeScope(video, 1);
  expect(key).not.toContain('bb');
  expect(key).not.toBe(episodeScope(video, 0));
  for (const changes of [
    { source: 'b' },
    { id: 'b' },
    { activeLine: 'b' },
    { year: '2025' },
    { title: '出游第三季' },
  ]) {
    expect(showScope(video)).not.toBe(showScope({ ...video, ...changes }));
    expect(key).not.toBe(episodeScope({ ...video, ...changes }, 1));
  }
  expect(key).not.toBe(
    episodeScope({ ...video, episodes_titles: ['第1期下', '第1期上'] }, 1)
  );
});
test('播放与预加载仅请求核实的分集；无匹配时不请求评论', async () => {
  network();
  const pre = await run(1, { background: true });
  expect(pre.selection.episodeId).toBe(23);
  expect(global.fetch.mock.calls.at(-1)[0]).toBe(
    '/api/danmaku/comment?episodeId=23'
  );
  const written = saveDanmakuToCache.mock.calls[0];
  getDanmakuFromCache.mockImplementation(async (key, i) =>
    key === written[0] && i === written[1]
      ? { comments, metadata: written[3] }
      : null
  );
  global.fetch.mockClear();
  expect((await run()).comments).toEqual(comments);
  expect(
    global.fetch.mock.calls.filter(([url]) => url.includes('/comment?'))
  ).toHaveLength(0);
  expect((await run(2)).comments).toBeUndefined();
  expect(
    global.fetch.mock.calls.filter(([url]) => url.includes('/comment?'))
  ).toHaveLength(0);
});
test('多源由用户选择，预加载不抢选；先前选的源按身份而非搜索下标记忆', async () => {
  const other = { animeTitle: '出游第四季', animeId: 14 };
  network([source, other]);
  expect((await run(1, { background: true })).comments).toBeUndefined();
  expect((await run()).choices).toHaveLength(2);
  expect(saveDanmakuToCache).not.toHaveBeenCalled();
  await run(1, { source });
  network([other, source]);
  expect((await run(0)).selection.animeId).toBe(9);
});
test('手动精确分集优先，自动预载不覆盖；即使同名换源也不套用', async () => {
  network();
  const manual = { ...selection, episodeId: 42, episodeTitle: '指定内容' };
  const result = await run(1, { manual });
  expect(result.selection.episodeId).toBe(42);
  const written = saveDanmakuToCache.mock.calls[0];
  getDanmakuFromCache.mockImplementation(async (key, i) =>
    key === written[0] && i === written[1]
      ? { comments, metadata: written[3] }
      : null
  );
  expect((await run(1, { background: true })).selection.episodeId).toBe(42);
  const changed = await resolveDanmaku(
    { ...video, source: 'b' },
    1,
    new AbortController().signal
  );
  expect(changed.selection.episodeId).toBe(23);
});
test('上游 ID 被回收且片名不符或相同分集 ID 指向其他标题时拒绝套用', async () => {
  network([{ ...source, animeTitle: '出游第三季' }]);
  expect((await run()).comments).toBeUndefined();
  network([source], [...episodes, { ...selection, episodeTitle: '第2期下' }]);
  expect((await run()).comments).toBeUndefined();
  expect(saveDanmakuToCache).not.toHaveBeenCalled();
});

test('TV 忽略不相干的首项，也不抢选年份不符的同名片源', async () => {
  network([{ ...source, animeId: 2, animeTitle: '出游第三季' }, source]);
  expect((await run(1, { tv: true })).selection.episodeId).toBe(23);
  expect((await run(2, { tv: true })).comments).toBeUndefined();
  network([
    { ...source, animeId: 8, animeTitle: '出游第四季(2023)【综艺】from qq' },
    source,
  ]);
  expect((await run(1, { tv: true })).selection.animeId).toBe(9);
  network([
    { ...source, animeId: 8, animeTitle: '出游第四季(2023)【综艺】from qq' },
  ]);
  expect((await run(1, { tv: true })).comments).toBeUndefined();
});

test('手选后目录 ID 被回收，非对应分集不自动请求评论', async () => {
  network();
  await run(1, { manual: selection });
  network([source], [{ ...selection, episodeTitle: '第2期上' }]);
  expect((await run()).comments).toBeUndefined();
  expect(
    global.fetch.mock.calls.some(([url]) => url.includes('/comment?'))
  ).toBe(false);
});

test('XML 上传只在当前集恢复，切线路后不共用', async () => {
  network();
  saveDanmakuToCache.mockResolvedValue(undefined);
  expect((await run(1, { upload: old })).comments).toEqual(old);
  const [key] = saveDanmakuToCache.mock.calls[0];
  getDanmakuFromCache.mockImplementation(async (k) =>
    k === key ? { comments: old } : null
  );
  expect((await run(1)).comments).toEqual(old);
  expect((await run(0)).comments).toEqual(comments);
  expect(
    (
      await resolveDanmaku(
        { ...video, activeLine: 'other' },
        1,
        new AbortController().signal
      )
    ).comments
  ).toEqual(comments);
});

test('命中相同位置但弹幕分集 ID 不同，不能把旧内容当作新选择返回', async () => {
  getDanmakuFromCache.mockResolvedValue({
    metadata: { episodeId: 2, animeId: 1 },
    comments: old,
  });
  expect(await getDanmakuById(3, 'key', 0, {}, { animeId: 1 })).toEqual(
    comments
  );
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('评论已到达，不等待卡住的本地缓存写入；读缓存卡住也会转网络', async () => {
  jest.useFakeTimers();
  try {
    network();
    getDanmakuFromCache.mockImplementationOnce(
      () => new Promise(() => undefined)
    );
    saveDanmakuToCache.mockImplementationOnce(
      () => new Promise(() => undefined)
    );
    const done = jest.fn();
    getDanmakuById(23, 'cache', 1).then(done);
    jest.advanceTimersByTime(1500);
    await new Promise((resolve) =>
      jest.requireActual('timers').setImmediate(resolve)
    );
    expect(done).toHaveBeenCalledWith(comments);
    expect(saveDanmakuToCache).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
    saveDanmakuToCache.mockReset();
  }
});

test('XML 缓存读取超时不抹掉用户选择，不回退到其他源', async () => {
  jest.useFakeTimers();
  try {
    network();
    saveDanmakuToCache.mockResolvedValue(undefined);
    await run(1, { upload: old });
    getDanmakuFromCache.mockImplementationOnce(
      () => new Promise(() => undefined)
    );
    const done = jest.fn();
    run().catch(done);
    jest.advanceTimersByTime(1500);
    await new Promise((resolve) =>
      jest.requireActual('timers').setImmediate(resolve)
    );
    expect(done).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'DanmakuTimeoutError' })
    );
    expect(global.fetch).not.toHaveBeenCalled();
    getDanmakuFromCache.mockResolvedValue({ comments: old });
    expect((await run()).comments).toEqual(old);
  } finally {
    jest.useRealTimers();
  }
});

test('请求超时后迟到的正文不会写入缓存', async () => {
  jest.useFakeTimers();
  try {
    let finish;
    const body = new Promise((resolve) => {
      finish = resolve;
    });
    global.fetch.mockResolvedValue({ ok: true, json: () => body });
    const done = jest.fn();
    getDanmakuById(23, 'cache', 1, { bypassCache: true }).catch(done);
    await Promise.resolve();
    jest.advanceTimersByTime(30000);
    await new Promise((resolve) =>
      jest.requireActual('timers').setImmediate(resolve)
    );
    expect(done).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'DanmakuTimeoutError' })
    );
    finish({ comments });
    await new Promise((resolve) =>
      jest.requireActual('timers').setImmediate(resolve)
    );
    expect(saveDanmakuToCache).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test('网络错误和真正空弹幕分开，失败不缓存', async () => {
  network();
  global.fetch.mockResolvedValueOnce({ ok: false, status: 500 });
  await expect(run()).rejects.toThrow();
  network();
  global.fetch.mockImplementation(async (url) => ({
    ok: !url.includes('/comment?'),
    status: 500,
    json: async () =>
      url.includes('/search?')
        ? { success: true, animes: [source] }
        : { success: true, bangumi: { ...source, episodes } },
  }));
  await expect(run()).rejects.toThrow();
  global.fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ comments: [] }),
  });
  await expect(getDanmakuById(23, 'cache', 1)).resolves.toEqual([]);
  expect(saveDanmakuToCache).not.toHaveBeenCalled();
});

test('请求在评论返回前已过期，即使网络仍然回包也不落缓存', async () => {
  const stop = new AbortController();
  global.fetch.mockImplementation(async () => ({
    ok: true,
    json: async () => {
      stop.abort();
      return { comments };
    },
  }));
  expect(await getDanmakuById(1, 'key', 0, { signal: stop.signal })).toEqual(
    []
  );
  expect(saveDanmakuToCache).not.toHaveBeenCalled();
});

test('sessionCache 同剧切集与预加载免重搜、免重查目录，且命中本地评论缓存时 0 次网络请求', async () => {
  const sessionCache = createDanmakuSessionCache();
  const calls = directory(
    () => [source],
    () => ({ ...source, episodes })
  );

  // 第 1 期上：首次拉取 search + episodes + comment
  const first = await run(0, { sessionCache });
  expect(first.selection?.episodeId).toBe(22);
  expect(calls.splice(0)).toEqual([
    'keyword=出游第四季',
    'animeId=9',
    'episodeId=22',
  ]);

  // 后台预加载第 1 期下：复用 search/episodes 缓存，仅请求第 1 期下评论
  const pre = await run(1, { background: true, sessionCache });
  expect(pre.selection?.episodeId).toBe(23);
  expect(calls.splice(0)).toEqual(['episodeId=23']);

  // 模拟预加载已写入 IndexedDB 评论缓存，随后切到第 1 期下：0 次网络请求
  const written = saveDanmakuToCache.mock.calls.at(-1);
  getDanmakuFromCache.mockImplementation(async (key, i) =>
    key === written[0] && i === written[1]
      ? { comments, metadata: written[3] }
      : null
  );
  const second = await run(1, { sessionCache });
  expect(second.selection?.episodeId).toBe(23);
  expect(second.comments).toEqual(comments);
  expect(calls).toEqual([]);

  // 清空会话缓存后再次切集，恢复重新请求目录
  sessionCache.clear();
  const third = await run(0, { sessionCache });
  expect(third.selection?.episodeId).toBe(22);
  expect(calls).toEqual(['keyword=出游第四季', 'animeId=9', 'episodeId=22']);
});

test('sessionCache 并发 in-flight 去重，且单个调用方 abort 不误中断另一方', async () => {
  const sessionCache = createDanmakuSessionCache();
  const calls = [];
  let finishSearch;
  let finishEpisodes;
  const searchDeferred = new Promise((resolve) => {
    finishSearch = resolve;
  });
  const episodesDeferred = new Promise((resolve) => {
    finishEpisodes = resolve;
  });

  global.fetch = jest.fn(async (url) => {
    const [path, q] = decodeURIComponent(url).split('?');
    calls.push(q);
    if (path.endsWith('/search')) {
      return { ok: true, json: () => searchDeferred };
    }
    if (path.endsWith('/episodes')) {
      return { ok: true, json: () => episodesDeferred };
    }
    return { ok: true, json: async () => ({ comments }) };
  });

  const controllerA = new AbortController();
  const controllerB = new AbortController();
  const reqA = resolveDanmaku(video, 0, controllerA.signal, { sessionCache });
  const reqB = resolveDanmaku(video, 1, controllerB.signal, {
    background: true,
    sessionCache,
  });

  // 两者并发请求同一关键词，只发出一次 /search
  await Promise.resolve();
  expect(calls).toEqual(['keyword=出游第四季']);

  // 取消 A，不影响 B 等待同一底层 /search 与后续 /episodes
  controllerA.abort();
  await expect(reqA).rejects.toThrow('已取消');

  finishSearch({ success: true, animes: [source] });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(calls).toEqual(['keyword=出游第四季', 'animeId=9']);

  finishEpisodes({ success: true, bangumi: { ...source, episodes } });
  const resB = await reqB;
  expect(resB.selection?.episodeId).toBe(23);
  expect(calls).toEqual(['keyword=出游第四季', 'animeId=9', 'episodeId=23']);

  // B 完成后缓存已落盘，后续调用 C 0 次 search/episodes
  const resC = await run(0, { sessionCache });
  expect(resC.selection?.episodeId).toBe(22);
  expect(calls.filter((q) => q.startsWith('keyword='))).toHaveLength(1);
  expect(calls.filter((q) => q.startsWith('animeId='))).toHaveLength(1);
});

test('sessionCache 绝不缓存失败或无效响应，且超过 10 分钟 TTL 自动重查', async () => {
  const sessionCache = createDanmakuSessionCache();
  let searchAttempts = 0;
  let episodesAttempts = 0;

  global.fetch = jest.fn(async (url) => {
    if (url.includes('/search?')) {
      searchAttempts += 1;
      if (searchAttempts === 1) return { ok: false, status: 502 };
      if (searchAttempts === 2) {
        return {
          ok: true,
          json: async () => ({ success: true, animes: null }),
        };
      }
      return { ok: true, json: async () => ({ success: true, animes: [source] }) };
    }
    if (url.includes('/episodes?')) {
      episodesAttempts += 1;
      if (episodesAttempts === 1) return { ok: false, status: 500 };
      if (episodesAttempts === 2) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            bangumi: { ...source, episodes: [] },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({ success: true, bangumi: { ...source, episodes } }),
      };
    }
    return { ok: true, json: async () => ({ comments }) };
  });

  // 搜索失败与无效数组均不缓存
  await expect(run(0, { sessionCache })).rejects.toThrow();
  expect(sessionCache.search.size).toBe(0);
  await expect(run(0, { sessionCache })).rejects.toThrow();
  expect(sessionCache.search.size).toBe(0);

  // 搜索成功后，目录 HTTP 失败不缓存，但搜索已缓存
  await expect(run(0, { sessionCache })).rejects.toThrow();
  expect(searchAttempts).toBe(3);
  expect(sessionCache.search.size).toBe(1);
  expect(sessionCache.episodes.size).toBe(0);

  // 目录返回空 episodes 不缓存
  const emptyCatalog = await run(0, { sessionCache });
  expect(emptyCatalog.selection).toBeUndefined();
  expect(episodesAttempts).toBe(2);
  expect(sessionCache.episodes.size).toBe(0);

  // 下次目录成功并缓存
  const ok = await run(0, { sessionCache });
  expect(ok.selection?.episodeId).toBe(22);
  expect(searchAttempts).toBe(3);
  expect(episodesAttempts).toBe(3);
  expect(sessionCache.episodes.size).toBe(1);

  // 推进时间超过 10 分钟 TTL，再次调用会重查 search 和 episodes
  const nowSpy = jest
    .spyOn(Date, 'now')
    .mockReturnValue(Date.now() + DANMAKU_SESSION_CACHE_TTL_MS + 1000);
  try {
    const refreshed = await run(1, { sessionCache });
    expect(refreshed.selection?.episodeId).toBe(23);
    expect(searchAttempts).toBe(4);
    expect(episodesAttempts).toBe(4);
  } finally {
    nowSpy.mockRestore();
  }
});
