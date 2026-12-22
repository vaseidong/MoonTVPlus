/* eslint-env jest */
import { isVariety, varietyEpisode, varietyRows, stepEpisode, matchVariety, varietyProgressKey, sameSeasonTitle } from '@/lib/variety';

test('跨源按真实内容匹配，拒绝冲突和重复项，不因为下标相同就续播', () => {
  const b = show(['第20261001期先导片上','第20261001期先导片下','第20261001期先导片纯享',
    '第20261010期上','第20261010期纯享','第20261010期纯享','第20261011期下', '第20261012期加更'], '现在就出发第4季');
  const a = show(titles);
  expect(matchVariety(a, 2, b)).toBe(3);
  expect(matchVariety(a, 4, b)).toBe(6);
  expect(matchVariety(a, 5, b)).toBe(7);
  expect(matchVariety(a, 3, b)).toBeNull();
  expect(matchVariety(a, 1, b)).toBeNull();
  expect(matchVariety(a, 2, show(['第一期（上）']))).toBe(0);
  expect(matchVariety(a, 2, show(['第2期上','第1期下','第1期上纯享']))).toBeNull();
  expect(matchVariety(a, 2, show(['20261010第2期上','20261011第1期上']))).toBeNull();
  expect(matchVariety(a, 2, show(['第1期上','第1期上']))).toBeNull();
  expect(matchVariety(show(['第1期上','第1期上']), 1, a)).toBeNull();
  expect(matchVariety(a, 2, {...b, year:'2025'})).toBeNull();
  expect(matchVariety(a, 2, {...b, title:'现在就出发第三季'})).toBeNull();
  expect(matchVariety(a, 2, {...b, title:'另一个节目 第四季'})).toBeNull();
  expect(matchVariety(show(['第1集']), 0, show(['第1集']))).toBeNull();
  expect(matchVariety(show(['20261101第1期上·甲纯享']),0,show(['20261101第1期上·乙纯享']))).toBeNull();
  expect(matchVariety(show(['20261101第1期上·甲纯享']),0,show(['20261101第1期上·甲纯享']))).toBe(0);
  expect(matchVariety(show(['20261101第1期加更']),0,show(['20261101第1期还有加更']))).toBeNull();
  expect(matchVariety(show(['第20261010期']),0,show(['20261010第1期上']))).toBeNull();
  expect(matchVariety(show(['第20261010期']),0,show(['20261010']))).toBe(0);
  expect(matchVariety(show(['第20261010期']),0,show(['20261010捣蛋']))).toBeNull();
});

test('同一节目的不同源和不同线路不共用下标缓存；不改电视剧缓存键', () => {
  const a={...show(titles), source:'a',id:'1'};
  expect(varietyProgressKey(a)).not.toBe(varietyProgressKey({...a, source:'b'}));
  expect(varietyProgressKey(a)).not.toBe(varietyProgressKey({...a, activeLine:'x'}));
  expect(varietyProgressKey({...a, type_name:'国产剧'})).toBeNull();
  expect(sameSeasonTitle('现在就出发第四季','现在就出发 第4季')).toBe(true);
  expect(sameSeasonTitle('现在就出发第四季','现在就出发 第3季')).toBe(false);
  expect(sameSeasonTitle('现在就出发第四季','现在就出发 第四季加更版')).toBe(false);
});

test('线路优选和刷新只有在匹配到同一期时才恢复进度', () => {
  const { varietyRecordIndex } = require('@/lib/variety');
  const old = {name: '旧线', ...show(titles)};
  const current = { ...show(['第20261011期下','第20261010期上']), activeLine:'新线', source:'tvbox:test', lines:[old] };
  const record = {title:current.title,year:'2026', index:3, line:'旧线'};
  expect(varietyRecordIndex(current,record)).toBe(1);
  expect(varietyRecordIndex(current,{...record,index:4})).toBeNull();
  expect(varietyRecordIndex(current,{...record,line:'删除的线路',index:1})).toBeNull();
  expect(varietyRecordIndex(current,{...record,line:'新线',index:1})).toBe(0);
  expect(varietyRecordIndex(current,{...record,line:'新线',index:4})).toBeNull();
  expect(varietyRecordIndex(current,{...record,title:'现在就出发第三季'})).toBeNull();
  expect(varietyRecordIndex(show(titles),{...record,line:undefined})).toBe(2);
});

test('带副标题的正片也不把不同版本和不同分段当成同一期', () => {
  for (const [a,b] of [['第1期上·会员专属','第1期上'],['第1期上·甲','第1期上·乙'],['第1期(一)','第1期(二)'],['第1期精简版','第1期'],['第1期（上）','第1期']]) {
    expect(matchVariety(show([a]),0,show([b]))).toBeNull();
  }
  expect(matchVariety(show(['第1期上：森林之旅']),0,show(['第1期(上):森林之旅']))).toBe(0);
  expect(varietyEpisode('第2026-10-10期上')).toMatchObject({date:'20261010', issue:null,part:'上'});
});

const titles = ['20260905回顾特辑', '20261001先导片', '20261010第1期上',
  '20261010第1期上·慢速目击证人纯享', '20261011第1期下', '20261012加更第1期',
  '20261013第1期还有加更', '20261015(第1期花絮特辑)', '20261017第2期上'];
const show = (labels, title = '现在就出发 第四季') => ({ title, type_name: '大陆综艺',
  year: '2026', episodes: labels.map((_, i) => `video-${i}`), episodes_titles: labels });

test('综艺识别不接管电视剧、动漫或普通网盘日期文件名', () => {
  expect(isVariety(show(titles))).toBe(true);
  expect(isVariety({class:'真人秀'})).toBe(true);
  expect(isVariety({episodes_titles:['第1期','第2期（上）']})).toBe(true);
  expect(isVariety({episodes_titles: ['20261101.mp4','20261102.mp4']})).toBe(false);
  expect(isVariety({type_name:'国产动漫',episodes_titles:titles})).toBe(false);
  expect(isVariety({type_name:'国产剧',episodes_titles: ['第01集','第02集','花絮']})).toBe(false);
});

test('第x集形式的综艺片源归入正片，但衍生版本仍按版本分类', () => {
  for (const title of ['第1集', '第01集', '第2集：本期内容']) {
    expect(varietyEpisode(title)).toMatchObject({ kind: '正片', group: '正片' });
  }
  const rows = varietyRows(show(['第01集', '第1集花絮', '第1集加更', '第二集', '第０３集']));
  expect(rows.filter(r => r.group === '正片').map(r => r.index)).toEqual([0, 3, 4]);
  expect(stepEpisode(rows, 0, 1, '全部')).toBe(3);
  expect(stepEpisode(rows, 3, -1, '正片')).toBe(0);
  expect(varietyEpisode('第1集加更')).toMatchObject({ kind: '加更', group: '加更' });
  for (const title of ['第1集纯享版', '第1集课间游戏', '第1集展演版']) {
    expect(varietyEpisode(title).group).toBe('其他');
  }
});

test('课间游戏、展演版和喜脑王不归入正片', () => {
  for (const title of ['20261213第1期课间游戏', '20261213第1期展演版', '第20261213期课间游戏', '20261214第1期喜脑王']) {
    expect(varietyEpisode(title).group).toBe('其他');
  }
});

test('片源原名区分日期、期号、分段和版本，日期不是第 20261010 期', () => {
  expect(titles.map(t => varietyEpisode(t).kind)).toEqual(['回顾','先导','正片','纯享','正片','加更','加更','花絮','正片']);
  expect(varietyEpisode('20261010第1期上')).toMatchObject({date:'20261010',issue:1,part:'上',kind:'正片'});
  expect(varietyEpisode('第20261010期上')).toMatchObject({date:'20261010',issue:null,part:'上',kind:'正片'});
  expect(varietyEpisode('261010 第十一期（中）')).toMatchObject({date:'20261010',issue:11,part:'中'});
  expect(varietyEpisode('2026-10-10 第01期（下）纯享版')).toMatchObject({date:'20261010',issue:1,part:'下',kind:'纯享'});
  for (const title of ['第20261010期', '第２０２６１０１１期', '2026-10-10', '2026年10月10日', '261010']) {
    expect(varietyEpisode(title)).toMatchObject({kind:'正片',group:'正片',issue:null,part:''});
  }
  for (const title of ['第20260231期', '第2026-02-31期', '第20261010期捣蛋', '20261010.mp4', '第20261010期未知剪辑']) {
    expect(varietyEpisode(title).group).toBe('其他');
  }
  for (const title of ['第202602-31期', '2026-0231期', '第2026-13-02期']) {
    expect(varietyEpisode(title)).toMatchObject({ date: null, issue: null, group: '其他' });
  }
  for (const num of ['01', '12', '123']) {
    expect(varietyEpisode(`2026-${num}期`)).toMatchObject({ date: null, issue: Number(num), group: '正片' });
  }
  expect(varietyEpisode('第202610101期')).toMatchObject({ date: null, issue: null, group: '其他' });
  expect(varietyEpisode('20260231回顾').date).toBeNull();
  expect(varietyEpisode('第1期：上海之旅').part).toBe('');
});

test('筛选在整个目录上执行，点击、前后集和屏蔽规则都使用原始下标', () => {
  const rows=varietyRows(show(titles));
  expect(rows.filter(r=>r.group==='正片').map(r=>r.index)).toEqual([2,4,8]);
  expect(rows[3].title).toBe(titles[3]);
  expect(rows[3].group).toBe('其他');
  expect(stepEpisode(rows, 2, 1, '正片')).toBe(4);
  expect(stepEpisode(rows, 8, -1, '正片')).toBe(4);
  expect(stepEpisode(rows, 2, 1, '正片', t=>t.includes('下'))).toBe(8);
  expect(stepEpisode(rows, 8, 1, '正片')).toBe(-1);
  expect(stepEpisode(rows, 0, 1, '加更')).toBe(5);
  expect(stepEpisode(rows, 2, 1, '全部')).toBe(4);
  expect(varietyRows({...show(['']),episodes:['a','b']}).map(r=>r.title)).toEqual(['片源第 1 条','片源第 2 条']);
});

test('陪看、送机、首映与超前营业即使带期号也不混入正片连播', () => {
  const rows = varietyRows(show([
    '第1期上', '七福陪看记第1期', '送机篇第1期', '首映篇第1期',
    '超前营业第1期', '第1期中', '沉浸版第1期下', '第1期下',
  ]));
  expect(rows.filter(r => r.group === '正片').map(r => r.index)).toEqual([0, 5, 7]);
  expect(stepEpisode(rows, 0, 1, '全部')).toBe(5);
  expect(stepEpisode(rows, 7, -1, '正片')).toBe(5);
});

test('全部列表按当前条目所属分类前后切换，不跨过分类首尾', () => {
  const rows = varietyRows(
    show([
      '第1期上',
      '沉浸版第1期上',
      '第1期加更',
      '第1期下',
      '第1期纯享',
      '第2期加更',
      '第2期上',
    ])
  );
  for (const [first, second] of [[0, 3], [1, 4], [2, 5]]) {
    expect(stepEpisode(rows, first, 1, '全部')).toBe(second);
    expect(stepEpisode(rows, second, -1, '全部')).toBe(first);
    expect(stepEpisode(rows, first, -1, '全部')).toBe(-1);
  }
  expect(stepEpisode(rows, 4, 1, '全部')).toBe(-1);
  expect(stepEpisode(rows, 5, 1, '全部')).toBe(-1);
  expect(stepEpisode(rows, 0, 1, '全部', (t) => t.includes('下'))).toBe(6);
});
