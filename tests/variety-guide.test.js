/* eslint-env jest */
import { matchDanmakuEpisode } from '@/lib/danmaku/match';
import * as guide from '@/lib/variety-guide';
import { stepEpisode } from '@/lib/variety';

const show = (names, source = 'main') => ({
  source, title: '旅行第四季', year: '2026', type_name: '大陆综艺', id: '1', douban_id: 100,
  episodes_titles: names, episodes: names.map(() => 'url'),
});
const video = show(['第20261010期', '第20261010期纯享', '第20261010期捣蛋', '第20261011期',
  '第20261012期', '第20261015期', '第20261017期上', '第20261018期']);
const other = { ...show(['20261017第2期上', '20261015(第1期花絮特辑)', '20261012加更第1期',
  '20261011第一期（下）', '20261010第1期上·捣蛋鱼医生纯享', '20261010第1期上'], 'b'), title: '旅行 第4季' };
const third = show(['第20261012期加更', '第20261015期花絮特辑', '第20261010期上', '第20261011期下'], 'c');
const first = { date: '20261010', issue: 1, part: '上' };

test('同日上段不能单独证明下段；跨日重复收录须有两个站点佐证且不能抢占原条目', () => {
  const pair = ['第20261024期上', '第20261024期下', '第20261024期纯享', '第20261025期'];
  const dated = show(['20261024第3期上', '20261025第3期下'], 'a');
  const peer = show(['20261025下', '20261024上'], 'b');
  const lookup = (names, sources) => guide.varietyGuide(show(names), sources).hints;
  expect(lookup(['第20261024期下'], [show(['20261024第3期上'], 'a')])).toEqual([null]);
  const upper = { date: '20261024', issue: 3, part: '上' };
  const lower = { date: '20261025', issue: 3, part: '下' };
  for (const sources of [[dated, peer], [peer, dated]]) {
    expect(lookup(pair, sources)).toEqual([upper, { ...lower, date: '20261024', aliasOf: 3 }, null, lower]);
  }
  for (const sources of [[dated], [dated, {...peer, year: '2025'}], [dated, show(['20261024上'], 'b')],
    [dated, peer, show(['20261024第4期上'], 'c')], [dated, peer, show(['20261026第3期下'], 'c')]]) {
    expect(lookup(pair, sources)[1]).toBeNull();
  }
  for (const extra of ['第20261024期下','第20261024期中','第20261025期','第3期下']) {
    expect(lookup([...pair,extra], [dated,peer])[1]).toBeNull();
  }
});

test('同日有上下分段且未注明时不猜；同日异期、同一期多日期、重复项和本源冲突均拒绝', () => {
  const witness = labels => show(labels, 'witness');
  const get = (labels, source) => guide.varietyGuide(show(labels), [source]).hints[0];
  const both = witness(['20261010第1期上', '20261010第1期下']);
  expect(get(['第20261010期'], both)).toBe('blocked');
  expect(get(['第20261010期上'], both)).toEqual(first);
  const split = show(['第20261010期上']);
  const foreign = show(['20261010第2期'], 'foreign');
  for (const sources of [[other, foreign], [foreign, other]]) {
    expect(guide.varietyGuide(split, sources).hints[0]).toBe('blocked');
  }
  expect(guide.varietyGuide(split, [other, show(['第20261010期'], 'c')]).hints[0]).toEqual(first);
  for (const label of ['20261010第2期上', '20261011第1期上', '20261010第1期上']) {
    expect(get(['第20261010期'], witness([label, '20261010第1期上']))).toBe('blocked');
  }
  for (const titles of [['第20261010期','第20261010期'], ['第20261010期','20261010上'],
    ['第20261010期','20261010第2期上'], ['第20261010期','20261011第1期上']]) {
    expect(get(titles, other)).toBe('blocked');
  }
});

test('不从异季、异年、其他作品、错误类型、衍生版本或简介取证', () => {
  for (const changes of [{title:'旅行第三季'}, {title:'旅行第四季加更版'}, {year:'2025'},
    {type_name:'国产剧'}, {douban_id:101}, {source:'main'}, {episodes:[]}, {year:''}]) {
    expect(guide.varietyGuide(video, [{...other,...changes}]).hints[0]).toBeNull();
  }
  for (const name of ['20261010第1期还有加更', '20261010第1期上纯享', '第1期上：出发 2026-10-10期',
    '20261010第1期沉浸版', '20261010第1期上捣蛋', '20261010第一二期', '20261010第1-2期', '20261010第1期(二)']) {
    expect(guide.varietyGuide(video, [show([name], 'b')]).hints[0]).toBeNull();
  }
});

test('原名都明确是衍生条目时仅修正共同分类；出现正片证据仍保留正片', () => {
  const v = show(['第20261030期', '20261031第4期上捣蛋', '第20261101期']);
  const a = show(['20261030第4期超前彩蛋', '20261101第4期下纯享'], 'b');
  const b = show(['261030直播回放', '20261101下'], 'c');
  const g = guide.varietyGuide(v, [a, b]);
  expect(g.rows.map(r => r.group)).toEqual(['其他', '其他', '正片']);
  expect(g.hints).toEqual(['blocked', null, null]);
  expect(guide.varietyGuide(v, [b, a])).toEqual(g);
  expect(guide.varietyGuide(v, [a, b, show(['20261030加更'], 'd')]).rows[0].group).toBe('正片');
});

test('同季日期到纯期号端到端匹配；同一站点出现两条可能的正片时不猜', () => {
  const v = show(['第20261010期', '第20261010期纯享', '第20261017期']);
  const catalog = { animeTitle:'旅行 第4季(2026)【综艺】', episodes: ['第2期', '第1期', '第1期纯享'].map((episodeTitle,i)=>({episodeId:i+1,episodeTitle})) };
  const lookup = labels => {
    const { hints } = guide.varietyGuide(v, [show(labels, 'b')]);
    return v.episodes.map((_,i)=>matchDanmakuEpisode(v,i,catalog,undefined,hints)?.episodeId ?? null);
  };
  expect(lookup(['20261017第2期', '20261010第1期'])).toEqual([2, null, 1]);
  expect(lookup(['第1期', '第2期'])).toEqual([null,null,null]);
  expect(lookup(['第20261010期','20261010第1期'])).toEqual([null,null,null]);
});

test('同季片源交叉核对日期，保留原名序号，正片连播避开已核实的加更与花絮', () => {
  expect(guide.varietyGuide(video, []).rows[0].group).toBe('正片');
  const { rows, hints } = guide.varietyGuide(video, [video, other, third]);
  expect(rows.map(r => r.title)).toEqual(video.episodes_titles);
  expect(rows.map(r => r.group)).toEqual(['正片', '其他', '其他', '正片', '加更', '其他', '正片', '正片']);
  expect(hints).toEqual([first, null, null, { date: '20261011', issue: 1, part: '下' },
    'blocked', 'blocked', { date: '20261017', issue: 2, part: '上' }, null]);
  expect(stepEpisode(rows, 0, 1, '全部')).toBe(3);
  expect(stepEpisode(rows, 3, 1, '正片')).toBe(6);
  expect(guide.varietyGuide(video, [third, other])).toEqual({rows,hints});
  expect(guide.varietyGuide(video, [other, other]).rows[4].group).toBe('正片');
  expect(guide.varietyGuide(video, [other, third, show(['20261012上'], 'd')]).rows[4].group).toBe('正片');
});
