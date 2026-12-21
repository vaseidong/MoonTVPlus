// @author yangxingdong
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lib from '../src/lib/under.ts';

test('chart failover skips other editions, other works, and already tried sources',()=>{
  const a={title:'ABC-012 影片',source:'a',id:'1',episodes:['1']};
  const list=[a,{...a,source:'b',title:'ABC-012 下集'},{...a,source:'c',title:'ABC-0123 影片'},{...a,source:'d',title:'ABC-012 中文字幕'},{...a,source:'e',title:'ABC012 影片',episodes:['2']}];
  assert.equal(lib.chartBackup(list,'ABC-012',a,new Set())?.source,'e');
  assert.equal(lib.chartBackup(list,'ABC-012',a,new Set(['e+1'])),undefined);
  assert.equal(lib.chartBackup(list,'',a,new Set()),undefined);
});
test('code aliases, leading zeroes, precise matches and edition boundaries', () => {
  for (const q of ['abc012', 'ABC_012', 'ＡＢＣ ０１２', 'abc-012'])
    assert.equal(lib.code(q), 'ABC-012');
  assert.deepEqual(lib.queries('abc_012'), ['ABC-012', 'ABC012', 'abc_012']);
  assert.deepEqual(lib.queries('abc-123 example'), ['abc-123 example']);
  assert.equal(lib.code('1080P 4K'), '');
  assert.ok(lib.rank('abc123', 'abc-123') < lib.rank('abc1234', 'abc-123'));
  const item = (title, source) => ({ source, title, id: '1' });
  const grouped = lib.group([
    item('ABC123 测试', 'a'),
    item('abc-123 测试', 'b'),
    item('ABC123 测试', 'a'),
    item('ABC123 测试 上集', 'c'),
    item('ABC123 测试 下集', 'd'),
    item('ABC123 测试 中文字幕', 'e'),
  ]);
  assert.equal(grouped.length, 4);
  assert.equal(grouped[0].length, 2);
});
test('in-progress titles are eligible; finished and hidden titles stay excluded', () => {
  const films = ['单片', '多集', '完播', '不感兴趣'].map((title, i) => ({
    title,
    source: 'a',
    id: String(i),
    category: '',
    index: 1,
    total_episodes: 1,
    play_time: 45,
    total_time: 100,
  }));
  films[1].total_episodes = 2;
  films[1].play_time = 100;
  films[2].play_time = 95;
  const hits = lib.picks(
    films.map((f) => [f]),
    films,
    [],
    [lib.identity(films[3])],
    1,
    0
  );
  assert.deepEqual(hits.map(([f]) => f.id).sort(), ['0', '1']);
});

test('daily picks balance sources, exclude completed titles and rotate', () => {
  const pool = Array.from({ length: 40 }, (_, i) => [
    {
      source: i % 2 ? 'a' : 'b',
      category: 'x',
      title: `ABC-${100 + i}`,
      id: String(i),
      updated: 0,
    },
  ]);
  const args = [
    pool,
    [
      {
        ...pool[0][0],
        index: 1,
        total_episodes: 1,
        play_time: 100,
        total_time: 100,
      },
    ],
    [],
    [],
    20261216,
  ];
  const a = lib.picks(...args, 0),
    b = lib.picks(...args, 1);
  assert.equal(a.length, 12);
  assert.equal(new Set(a.map((x) => x[0].source)).size, 2);
  assert.ok(!a.includes(pool[0]));
  assert.ok(a.every((x) => !b.includes(x)));
  assert.deepEqual(lib.picks(...args, 0), a);
});
test('map CMS time as UTC+8 and only accept supported media', () => {
  const film = lib.toFilm(
    {
      vod_id: 1,
      vod_name: 'test',
      vod_time: '2025-01-01 08:00:00',
      vod_play_url: '正片$https://example.org/1.m3u8',
    },
    { key: 'a', name: 's' }
  );
  assert.equal(film.updated, Date.UTC(2025, 0, 1));
  assert.equal(
    lib.toFilm({ vod_id: 2, vod_name: 'x', vod_play_url: 'xxx' }, {}),
    null
  );
});
