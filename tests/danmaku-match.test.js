/* eslint-env jest */
import {
  matchDanmakuEpisode,
  matchesDanmakuSource,
  seriesEpisodeNames,
} from '@/lib/danmaku/match';

const title = '旅行第四季';
const source = '旅行 第4季(2026)【综艺】from tencent';
const video = (titles, type = '大陆综艺', name = title) => ({
  title: name,
  year: '2026',
  type_name: type,
  source: 'vod',
  id: 'a',
  episodes_titles: titles,
  episodes: titles.map((_, i) => String(i)),
});
const catalog = (titles, animeTitle = source) => ({
  animeTitle,
  episodes: titles.map((episodeTitle, i) => ({
    episodeTitle,
    episodeId: i + 1,
  })),
});
const match = (v, d, i = 0) => matchDanmakuEpisode(v, i, d)?.episodeId ?? null;

test('同季其他片源明示日期与期号时按分段匹配，不按顺序猜集', () => {
  const v = video(['第20261010期', '第20261010期纯享', '第20261010期捣蛋', '第20261011期', '20261017上']);
  const d = catalog(['【qq】第1期下：相聚', '第2期上', '第1期加更', '第1期上：出发']);
  const hints = [
    { date: '20261010', issue: 1, part: '上' }, null, null,
    { date: '20261011', issue: 1, part: '下' }, { date: '20261017', issue: 2, part: '上' },
  ];
  const mapped = (i, list = d, item = v) => matchDanmakuEpisode(item, i, list, undefined, hints)?.episodeId ?? null;
  expect(v.episodes.map((_, i) => mapped(i))).toEqual([4, null, null, 1, 2]);
  expect(match(v, d)).toBeNull();
  expect(mapped(0, catalog(['第1期上', '第1期上']))).toBeNull();
  expect(mapped(0, catalog(['第1期', '第1期下', '第1期上加更']))).toBeNull();
  expect(mapped(0, catalog(['第1期上：出发 2026-10-11期']))).toBeNull();
  expect(mapped(0, catalog(['第2期上：甲 2026-10-10期', '第1期上：乙 2026-10-10期']))).toBeNull();
  expect(mapped(0, d, video(['第20261010期', '第1期上']))).toBeNull();
  expect(mapped(0, d, video(['第20261010期下']))).toBeNull();
  expect(mapped(0, d, video(['第20261011期']))).toBeNull();
  expect(mapped(0, d, video(['第20261010期纯享']))).toBeNull();
  expect(mapped(0, catalog(['第1期上'], '旅行(2026)【综艺】'))).toBeNull();
  expect(mapped(0, catalog(['第1期上：直播回放']))).toBeNull();
  expect(mapped(0, catalog(['第1期上：捣蛋版']))).toBeNull();
  expect(mapped(0, catalog(['第1期上：出发 2026-02-31期']))).toBeNull();
  expect(mapped(0, catalog(['第1期上：出发 2026-10-10期 2026-10-11期']))).toBeNull();
  expect(mapped(0, catalog(['第1期上：出发 2026-10-10期']))).toBe(1);
  // 原来可用的纯日期一对一匹配仍有效；有另一条同日可能分段或同一期时不猜。
  expect(mapped(0, catalog(['第20261010期']))).toBe(1);
  expect(mapped(0, catalog(['第20261010期', '第1期上']))).toBeNull();
  expect(mapped(0, catalog(['第20261010期', '第20261010期下']))).toBeNull();
  expect(mapped(0, catalog(['第20261010期下']))).toBeNull();
  expect(mapped(0, catalog(['第20261010期', '第20261010期纯享']))).toBe(1);
  const halves = ['第1期上：出发 2026-10-10期', '第1期下：返程 2026-10-10期'];
  for (const list of [halves, [...halves].reverse()]) {
    expect(mapped(0, catalog(list))).toBeNull();
    expect(mapped(0, catalog(list), video(['第20261010期上']))).toBe(list.indexOf(halves[0])+1);
  }
  expect(mapped(0, catalog([halves[0], '第2期：返程 2026-10-10期']), video(['第20261010期上']))).toBeNull();
});

test('片名与副标题包裹的期号只匹配正片，不把描述中的版本、其他分段当正片', () => {
  const v = video(['20261211第1期上', '20261212第1期下', '第1期课间游戏']);
  const d = catalog(['第1期上：课间游戏', '【qq】 旅行 第四季 第1期（下） 返程',
    '第1期上：展演版', '第1期上：喜脑王', '【qq】 第1期上：初舞台排位赛！快乐回归～']);
  expect(v.episodes.map((_, i) => match(v, d, i))).toEqual([5, 2, null]);
  for (const version of ['第1期上：课间游戏', '第1期上：展演版', '第1期上：喜脑王', '第1期上 纯享版',
    '第1期上：第2期下', '第1期上：第3集', '第1期上：加更', '别的节目 第1期上：出发']) {
    expect(match(v, catalog([version]))).toBeNull();
  }
});

test('分集名含第1集：剧集、动漫、短剧与按集编号的综艺共用双向唯一校验', () => {
  for (const type of ['电视剧', '国产动漫', '短剧', '大陆综艺']) {
    const v = video(['第1集', '第2集'], type, '星河');
    const d = labels => catalog(labels, `星河(2026)【${type}】from tencent`);
    const target = '【qq】 星河 第01集：新的开始';
    expect(match(v, d(['第11集', '第10集', '第1集预告', target, '第2集']))).toBe(4);
    expect(match(v, d(['第1集', target]))).toBeNull();
    for (const bad of ['第1集 课间游戏', '第1集 展演版', '第1集：喜脑王', '第1集上', '第1期',
      '第1集第2集', '第1集加更', '第1集-2集', '第1集（下）', '第10集', '第1集：第2期']) {
      expect(match(v, d([bad]))).toBeNull();
    }
  }
});

test.each([
  ['第1集', '第10集 S01E01'],
  ['第1集', '第10集 S01 E01'],
  ['第1集', 'S01E01 S01 E10'],
  ['第1集', 'S01E01 一集'],
  ['第1集', 'S01E01 10集'],
  ['第1集', '第1集-二集'],
  ['第1集上', '第1集-上-二集'],
  ['第1集上-出发', '第1集下-返程'],
  ['第1集', '第1集下—返程'],
  ['第1集', '第1集 預告'],
])('分集编号或分段冲突不自动选：%s / %s', (from, to) => {
  const v = video([from], '国产剧', '星河 第一季');
  expect(match(v, catalog([to], '星河 第一季(2026)'))).toBeNull();
});

test('综艺同号集期双标只匹配明示的编号，分段、衍生及重复项不混用', () => {
  const target = '【hanjutv】 第1集：第1期 Open,run!';
  for (const label of ['第01集', '第1期']) {
    const v = video([label]);
    expect(match(v, catalog(['第10集：第10期 继续', target]))).toBe(2);
    expect(match(v, catalog(['第一集：第01期 出发']))).toBe(1);
    expect(match(v, catalog([target, label]))).toBeNull();
    for (const bad of ['第1集：第10期', '第1集：第1期 第2期', '第1集：第1期 第1集',
      '第1集：第1期上', '第1集：第1期（下）', '第1集：第1期 加更', '第1集：第1期 课间游戏',
      '第1集：第1期 预告', '第1集：第1期 S01E02', '第1集：第1期-2', '第1集：第一二期']) {
      expect(match(v, catalog([bad]))).toBeNull();
    }
  }
  expect(match(video(['第1集'], '国产剧', '星河'), catalog([target], '星河'))).toBeNull();
});

test('十期上下、加更、还有加更按期号和版本匹配，不取同号首项', () => {
  const labels = Array.from({ length: 10 }, (_, i) =>
    ['上', '下', '加更', '还有加更'].map((s) => `第${i + 1}期${s}`)
  ).flat();
  const d = catalog(labels.map((t) => `【qq】 ${t}：游记`));
  const v = video([
    '回顾',
    '先导片',
    ...labels.map((t) => t.replace('第1期加更', '加更第1期')),
  ]);
  labels.forEach((_, i) => expect(match(v, d, i + 2)).toBe(i + 1));
  expect(match(video(['第一期（下）']), d)).toBe(2);
  expect(match(video(['20261011第1期下']), d)).toBe(2);
});

test('不按位置也不夹到末项；日期必须能对应，先导片可按唯一上下版本匹配', () => {
  const d = catalog([
    '【qq】先导片上：旅途',
    '【qq】先导片下：出发',
    '第1期上',
    '第1期下',
  ]);
  const v = video([
    ...Array(8).fill('回顾特辑'),
    '第20261001期先导片上',
    '先导片下',
    '第20261010期上',
    ...Array(70).fill('第20261220期特别加更'),
  ]);
  expect(match(v, d, 8)).toBe(1);
  expect(match(v, d, 9)).toBe(2);
  expect(match(v, d, 10)).toBeNull();
  expect(
    v.episodes
      .slice(11)
      .map((_, i) => match(v, d, i + 11))
      .filter(Boolean)
  ).toHaveLength(0);
  expect(
    match(video(['20261011下']), catalog(['【qq】 第1期下：远行 2026-10-11期']))
  ).toBe(1);
  expect(
    match(video(['20261011第1期下']), catalog(['第1期下 2026-10-10期']))
  ).toBeNull();
  expect(
    match(video(['20261011第1期下']), catalog(['第2期下 2026-10-11期']))
  ).toBeNull();
});

test('月日紧接明确期号时可核对完整日期或期号，保留上下和版本，拒绝冲突', () => {
  const directory = catalog([
    '【migu】 1112第5期（下）：下半场',
    '【migu】 1112第5期（上）：上半场',
    '【migu】 1105第4期（上）：出发',
  ]);
  for (const title of ['第20261112期上', '20261112上', '20261112第5期上', '第5期上']) {
    expect(match(video([title, '第20261112期下', '沉浸版第5期上']), directory)).toBe(2);
  }
  expect(match(video(['第20261112期下']), directory)).toBe(1);
  for (const title of ['20261113第5期上', '20261112第4期上', '第20251112期上', '第5期', '第5期上沉浸版']) {
    expect(match(video([title]), directory)).toBeNull();
  }
  for (const label of ['1112上', '1131第5期上', '2026第5期上', '1112第5期上：出发 2026-11-13期']) {
    expect(match(video(['第5期上']), catalog([label]))).toBeNull();
  }
  expect(match(video(['第20261112期上', '第5期上']), directory)).toBeNull();
  expect(match(video(['第20261112期上']), catalog(['1112第5期上', '1112第6期上']))).toBeNull();
  expect(match({ ...video(['第5期上']), year: '' }, catalog(['1112第5期上'], title))).toBeNull();
  expect(match(video(['第5期上']), catalog(['1112第5期上：出发 2026-11-12期']))).toBe(1);
});

test('正片、纯享、花絮、分段不能串；重复或信息不足时拒绝自动匹配', () => {
  for (const [a, b] of [
    ['第1期上', '第1期下'],
    ['第1期', '第1期上'],
    ['第1期上纯享', '第1期上'],
    ['第1期加更', '第1期还有加更'],
    ['第1期纯享·甲', '第1期纯享·乙'],
    ['第1期上', '第1期上·会员专属'],
    ['第一期花絮', '第1期加更'],
    ['第1期(一)', '第1期(二)'],
    ['第1期精简版', '第1期'],
    ['回顾特辑', '第1期上'],
    ['预告', '预告'],
    ['20261010', '第1期'],
    ['先导片上纯享', '先导片上'],
    ['第1期上', '第1期【下】'],
    ['第1期上', '第1期上：纯享版'],
    ['第1期上', '第1期上：沉浸版'],
    ['沉浸版第5期上', '第5期上'],
    ['第20261112期上', '第5期上：沉浸版上 2026-11-12期'],
  ])
    expect(match(video([a]), catalog([b]))).toBeNull();
  expect(match(video(['第1期下']), catalog(['第1期下', '第1期下']))).toBeNull();
  expect(
    match(video(['第1期上纯享', '第1期上纯享']), catalog(['第1期上纯享']))
  ).toBeNull();
  expect(
    match(
      video(['第1期上·甲纯享']),
      catalog(['【qq】 第1期上纯享·乙：旅途', '【qq】 第1期上纯享·甲：远行'])
    )
  ).toBe(2);
});

test('带数字尾缀与明确第 N 季同季时，仍须两期正片锚点和唯一分集', () => {
  const v = video(['20261211第1期上', '20261212第1期下', '20261213第1期课间游戏', '20261218第2期上'], '大陆综艺', '旅行3');
  const labels = ['【qq】 第1期上：出发 2026-12-11期', '【qq】 第1期下：返程 2026-12-12期',
    '【qq】 第2期上：再遇 2026-12-18期'];
  const d = catalog(labels, '旅行 第3季(2026)【综艺】from 360');
  expect(v.episodes.map((_, i) => match(v, d, i))).toEqual([1, 2, null, 3]);
  expect(match(v, catalog(labels.slice(0, 2), d.animeTitle), 0)).toBeNull();
  expect(match(v, catalog([labels[0], labels[0]], d.animeTitle), 0)).toBeNull();
  for (const name of ['旅行 第4季(2026)【综艺】from 360', '旅行 第3季(2025)【综艺】from 360',
    '旅行 第3季(2026)【电影】from 360', '旅行团 第3季(2026)【综艺】from 360']) {
    expect(match(v, catalog(labels, name))).toBeNull();
  }
  expect(match(video(['第1期上', '第2期上'], '电视剧', '旅行3'), catalog(labels, d.animeTitle))).toBeNull();
});

test('只有一个搜索结果也要核对片名、年份和季，平台尾标不是片名', () => {
  const v = video(['第1期下']);
  expect(matchesDanmakuSource(v, 0, { animeTitle: source })).toBe(true);
  for (const animeTitle of [
    '另一个节目 第四季(2026)',
    '旅行第三季',
    '旅行(2026)',
    '旅行第4季加更版',
    '旅行 第4季(2025)',
  ]) {
    expect(matchesDanmakuSource(v, 0, { animeTitle })).toBe(false);
    expect(match(v, catalog(['第1期下'], animeTitle))).toBeNull();
  }
  expect(
    matchesDanmakuSource(v, 0, {
      animeTitle: '旅行第4季',
      startDate: '2025-06-01',
    })
  ).toBe(false);
});

test('年号或主题季只能靠同年多期正片验证，仍须逐集核对分段、日期和版本', () => {
  const v = video(['20260910上', '20260910中', '20260911下', '20260918', '20260925第3期上']);
  const labels = [
    '【imgo】 第1期中：相聚 2026-09-10期',
    '【imgo】 第1期上：出发 2026-09-10期',
    '第1期下：归来 2026-09-11期',
    '第2期：旅行 2026-09-18期',
    '第3期上：再遇 2026-09-25期',
  ];
  for (const name of ['旅行2026(2026)【综艺】from 360', '旅行·南洋拾光季(2026)【综艺】from 360']) {
    const d = catalog(labels, name);
    expect(v.episodes.map((_, i) => match(v, d, i))).toEqual([2, 1, 3, 4, 5]);
    expect(match(v, catalog(labels.slice(0, 3), name))).toBeNull(); // 同一期三段不是三期
    expect(match(v, catalog(labels.filter((_, i) => i !== 0), name), 1)).toBeNull();
    expect(match(v, catalog([...labels, labels[1]], name))).toBeNull();
    expect(match(video(['20260910下', '20260918', '20260925第3期上']), d)).toBeNull();
    expect(match(video(['20260910第2期上', '20260918', '20260925第3期上']), d)).toBeNull();
    expect(match(video(['20260910上', '20260918', '20260925第3期上'], '电视剧'), d)).toBeNull();
    expect(match({ ...v, year: '' }, d)).toBeNull();
    expect(match(video(['第1期上', '第2期', '第3期上']), d)).toBeNull();
    expect(match(video(['20260910上', '20260918加更']), catalog([labels[1], '第2期加更：花 2026-09-18期'], name))).toBeNull();
  }
  for (const name of ['旅行第三季(2026)', '旅行(2025)', '旅行2025(2026)', '旅行·加更季(2026)',
    '旅行·南洋季 独家直拍(2026)', '旅行团·南洋季(2026)', '旅行', '旅行(2026)【电影】']) {
    expect(match(v, catalog(labels, name))).toBeNull();
  }
});

test('搜索分类、年份与返回目录都须相容；冲突日期和重复的简介日期不作证', () => {
  const v = video(['20260910上', '20260918']);
  const name = '旅行(2026)【综艺】';
  const d = catalog(['第1期上：出发 2026-09-10期', '第2期：归来 2026-09-18期'], name);
  expect(match(v, d)).toBe(1);
  expect(matchDanmakuEpisode(v, 0, d, { animeTitle: '旅行(2026)', typeDescription: '电影' })).toBeNull();
  expect(matchDanmakuEpisode(v, 0, d, { animeTitle: name, startDate: '2025-01-01' })).toBeNull();
  expect(match(v, catalog(['第1期上：甲 2026-09-10期', '第2期：乙 2026-09-10期'], name))).toBeNull();
  expect(match(v, catalog(['第1期上：甲 2026-09-10期', '第2期：乙 2026-09-18期 2026-10-09期'], name))).toBeNull();
  expect(match(video(['20260910上', '20260918', '20260918']), d)).toBeNull();
});

test('副标题里的陪看、直拍、沉浸和加更不能当正片，缺中不代选上下', () => {
  for (const version of ['陪看记', '送机篇', '首映篇', '超前营业', '直拍', '沉浸版', '加更', '纯享', '加码']) {
    expect(match(video(['第1期上']), catalog([`第1期上：${version}`]))).toBeNull();
  }
  expect(match(video(['20260910中']), catalog(['第1期上：甲 2026-09-10期', '第1期下：乙 2026-09-10期']))).toBeNull();
});

test('非综艺也兼容重复年份和明确数字季号，不合并续集、数字片名或不同年份', () => {
  const v = video(['第1集'], '动漫', '星河第二季');
  for (const name of ['星河 S02(2026)【动漫】', '星河2季2026(2026)【动漫】']) {
    expect(match(v, catalog(['第1话'], name))).toBe(1);
  }
  const film = video(['正片'], '电影', '归家');
  expect(match(film, catalog(['HD'], '归家2026(2026)【电影】'))).toBe(1);
  for (const name of ['归家2(2026)', '归家2025(2026)', '归家(2025)', '归家导演版(2026)']) {
    expect(match(film, catalog(['正片'], name))).toBeNull();
  }
  expect(match({ ...film, title: '1917', year: '2019' }, catalog(['正片'], '1917(2019)【电影】'))).toBe(1);
});

test('剧集按季、集、小数集与版本双向唯一匹配；分集展示也不按位置补名', () => {
  const series = (ts) => video(ts, '动漫', '星河');
  const v = series(['S01E01', 'S02E01', 'S02E02', 'S02E02.5', 'S02E03']);
  const d = catalog(
    ['S02E01 开始', 'S01E01 序章', '第2季第2集 归来', 'S02E02.5 幕间'],
    '星河'
  );
  expect(v.episodes.map((_, i) => match(v, d, i))).toEqual([2, 1, 3, 4, null]);
  expect(match(v, catalog(['第1话'], '星河'), 1)).toBeNull();
  expect(match(v, catalog(['第1话'], '星河 第二季'), 1)).toBe(1);
  expect(match(v, catalog(['S02E01'], '星河 第一季'), 1)).toBeNull();
  expect(
    match(series(['第02集']), catalog(['【qq】 第2话 正片'], '星河'))
  ).toBe(1);
  expect(
    match(series(['02']), catalog(['第1集', '第2集', '第2话'], '星河'))
  ).toBeNull();
  for (const label of [
    'OVA 2',
    'SP02',
    '第2集预告',
    '第2集上',
    '第2集 纯享版',
    '20261002',
    '1080P',
    '2.5',
    '第2季',
    '花絮2',
    '',
  ]) {
    expect(match(series([label]), catalog(['第2集'], '星河'))).toBeNull();
  }
  expect(
    seriesEpisodeNames(
      series(['第1集', '第2集', '第3集']),
      catalog(['第3话 三', '第1话 一'], '星河')
    )
  ).toEqual(['一', undefined, '三']);
});

test('兼容平台分类、片名加集号，拒绝跨类型与冲突集号', () => {
  const movie = video(['HD'], '动画电影', '归家');
  expect(
    matchesDanmakuSource(movie, 0, {
      animeTitle: '归家(2026)【动画电影】from tencent',
    })
  ).toBe(true);
  expect(
    matchesDanmakuSource(movie, 0, {
      animeTitle: '归家(2026)【电视剧】from 360',
    })
  ).toBe(false);
  const series = video(['第1集'], '国产剧', '星河');
  expect(
    match(
      series,
      catalog(['【qiyi】 星河第1集 新的开始'], '星河(2026)【国产剧】from iqiyi')
    )
  ).toBe(1);
  for (const t of [
    '第1集-第2集',
    '第1集（上）',
    '第1集(一)',
    '第1集先导片',
    '第1集（加长版）',
    'S01E01E02',
    '第1集至第3集',
  ]) {
    expect(match(series, catalog([t], '星河'))).toBeNull();
  }
  expect(match(video(['第1期上']), catalog(['第1期上：纯享版']))).toBeNull();
  expect(
    match(video(['第1期上']), catalog(['第1期上：出发 2026-10-10期']))
  ).toBe(1);
});

test('拒绝不完整数字、分段、冲突季号、重复 ID 和带独立日期的错误版本', () => {
  const series = video(['第1集'], '电视剧', '星河');
  for (const label of [
    '第一二集',
    '第1集·下',
    '第1集下半集',
    '第1集：上篇',
    '第1集上集',
    '第1集 第2话',
    '第1集（番外篇）',
    '第1集【预告】',
  ]) {
    expect(match(series, catalog([label], '星河'))).toBeNull();
  }
  expect(match(video(['第1期上']), catalog(['第一二期上']))).toBeNull();
  expect(match(video(['第1期下']), catalog(['第1期下：精编版']))).toBeNull();
  expect(match(video(['第1期下']), catalog(['第1期下：第2期上']))).toBeNull();
  expect(match(video(['第1期上']), catalog(['第1期上']), -1)).toBeNull();
  const ambiguous = catalog(['第1期上', '第1期下']);
  ambiguous.episodes[1].episodeId = 1;
  expect(match(video(['第1期上']), ambiguous)).toBeNull();
  expect(
    match(
      video(['S02E01'], '动漫', '星河第一季'),
      catalog(['S02E01'], '星河第二季')
    )
  ).toBeNull();
  expect(
    match(
      video(['正片'], '动作片', '归家'),
      catalog(['【qq】 归家'], '归家(2026)【电影】from qq')
    )
  ).toBe(1);
});

test('只有明确的单部电影正片允许无集号；不是任意单条或预告', () => {
  const v = video(['HD'], '电影', '归家');
  expect(
    match(v, catalog(['【qq】 正片'], '归家(2026)【电影】from tencent'))
  ).toBe(1);
  expect(match(v, catalog(['预告片'], '归家'))).toBeNull();
  expect(
    match(video(['HD'], '国产剧', '归家'), catalog(['正片'], '归家'))
  ).toBeNull();
});
