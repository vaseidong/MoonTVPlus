/* eslint-env jest */
import { getDanmakuById } from '@/lib/danmaku/api';
import { getDanmakuFromCache, saveDanmakuToCache } from '@/lib/danmaku/cache';
import {
  episodeScope,
  resolveDanmaku,
  showScope,
} from '@/lib/danmaku/playback';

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
